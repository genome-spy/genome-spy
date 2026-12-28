import { mapBlocks, physicalIndex, rowCount } from "../block.js";
import { allocateDictionaryColumn } from "../dictionaryColumn.js";
import { bindField, fieldPath } from "../fields.js";
import {
    cigarOps,
    cigarTypes,
    createCigarWalker,
    measureCigar,
} from "../kernels/cigarUtils.js";
import {
    createFieldGatherer,
    expansionFields,
    fitsUint32Span,
} from "./expandBlock.js";

const generated = new Set([
    "cigarOp",
    "cigarStart",
    "cigarEnd",
    "cigarLength",
    "readStart",
    "readEnd",
    "cigarType",
]);

/** @param {Omit<import("../../../spec/transform.js").FlattenCigarParams, "type">} [spec] @param {import("../fields.js").LocateField} [locate] @returns {import("../operator.js").Operator} */
export function createFlattenCigar(
    { start = "start", cigar = "cigar", copyFields } = {},
    locate = fieldPath
) {
    const startPath = locate(start, "start");
    const cigarPath = locate(cigar, "cigar");
    return {
        name: "flattenCigar",
        ...expansionFields(generated, [startPath, cigarPath], { copyFields }),
        run(table, _values, _sides, projection) {
            const gather = createFieldGatherer(copyFields, projection);
            return mapBlocks(table, (block, facet) => {
                const readPosition = bindField(block, startPath);
                const readCigar = bindField(block, cigarPath);
                const count = rowCount(block);
                let length = 0;
                let compact = true;
                for (let i = 0; i < count; i++) {
                    const row = physicalIndex(block, i);
                    const start = readPosition(row);
                    if (!Number.isFinite(start))
                        throw new Error(
                            `Invalid CIGAR start coordinate: ${start}`
                        );
                    const cigar = measureCigar(readCigar(row));
                    length += cigar.count;
                    compact &&= fitsUint32Span(start, cigar.totalLength);
                }

                const order = new Uint32Array(length);
                const cigarOp = allocateDictionaryColumn(length, cigarOps);
                const cigarType = allocateDictionaryColumn(length, cigarTypes);
                const Storage = compact ? Uint32Array : Float64Array;
                const cigarStart = new Storage(length);
                const cigarEnd = new Storage(length);
                const cigarLength = new Storage(length);
                const readStart = new Storage(length);
                const readEnd = new Storage(length);

                const walk = createCigarWalker({ validated: true });
                let row = 0;
                let out = 0;

                /** @type {import("../kernels/cigarUtils.js").EmitCigarOperation} */
                const emit = (op, start, end, size, from, to, type) => {
                    order[out] = row;
                    cigarOp.codes[out] = cigarOps.indexOf(op);
                    cigarType.codes[out] = cigarTypes.indexOf(type);
                    cigarStart[out] = start;
                    cigarEnd[out] = end;
                    cigarLength[out] = size;
                    readStart[out] = from;
                    readEnd[out] = to;
                    out++;
                };
                for (let i = 0; i < count; i++) {
                    row = physicalIndex(block, i);
                    walk(readCigar(row), readPosition(row), emit);
                }

                const columns = gather(block, facet, order);
                const generated = {
                    cigarOp,
                    cigarStart,
                    cigarEnd,
                    cigarLength,
                    readStart,
                    readEnd,
                    cigarType,
                };
                for (const [field, column] of Object.entries(generated)) {
                    if (length || !Object.hasOwn(columns, field))
                        columns[field] = column;
                }
                return { length, columns, file: block.file };
            });
        },
    };
}

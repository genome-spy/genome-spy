import { mapBlocks, physicalIndex, rowCount } from "../block.js";
import { bindField, fieldPath, markDenseColumn } from "../fields.js";
import {
    countCigarOperations,
    createCigarWalker,
} from "../kernels/cigarUtils.js";
import { createFieldGatherer } from "./expandBlock.js";

/** @param {{start?: string, cigar?: string, copyFields?: string[]}} [spec] @param {import("../fields.js").LocateField} [locate] @returns {import("../graph.js").Operator} */
export function createFlattenCigar(
    { start = "start", cigar = "cigar", copyFields } = {},
    locate = fieldPath
) {
    const startPath = locate(start, "start");
    const cigarPath = locate(cigar, "cigar");
    return {
        name: "flattenCigar",
        run(table) {
            const gather = createFieldGatherer({
                copyFields,
                fixedFileShape: true,
            });
            return mapBlocks(table, (block, facet) => {
                const readPosition = bindField(block, startPath);
                const readCigar = bindField(block, cigarPath);
                const count = rowCount(block);
                let length = 0;
                for (let i = 0; i < count; i++) {
                    const row = physicalIndex(block, i);
                    const start = readPosition(row);
                    if (!Number.isFinite(start))
                        throw new Error(
                            `Invalid CIGAR start coordinate: ${start}`
                        );
                    length += countCigarOperations(readCigar(row));
                }

                const order = new Uint32Array(length);

                // Dense labels keep compound filters on the compiled block loop.
                // The worker can still dictionary-encode them when packing replies.
                /** @type {string[]} */
                const cigarOp = new Array(length);
                /** @type {string[]} */
                const cigarType = new Array(length);
                const cigarStart = new Float64Array(length);
                const cigarEnd = new Float64Array(length);
                const cigarLength = new Float64Array(length);
                const readStart = new Float64Array(length);
                const readEnd = new Float64Array(length);

                const walk = createCigarWalker({ validated: true });
                let row = 0;
                let out = 0;

                /** @type {import("../kernels/cigarUtils.js").EmitCigarOperation} */
                const emit = (op, start, end, size, from, to, type) => {
                    order[out] = row;
                    cigarOp[out] = op;
                    cigarType[out] = type;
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
                markDenseColumn(cigarOp);
                markDenseColumn(cigarType);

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

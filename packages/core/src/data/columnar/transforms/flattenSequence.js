import createIndexer from "../../../utils/indexer.js";
import { mapBlocks, physicalIndex, rowCount } from "../block.js";
import { dictionaryColumn } from "../dictionaryColumn.js";
import { bindField, completeProjection, fieldPath } from "../fields.js";
import { gatherFields } from "../nestedColumns.js";
import { expansionFields, fitsUint32Span } from "./expandBlock.js";

/**
 * @param {Omit<import("../../../spec/transform.js").FlattenSequenceParams, "type">} [spec]
 * @param {import("../fields.js").LocateField} [locate]
 * @returns {import("../operator.js").Operator}
 */
export function createFlattenSequence(
    { field = "sequence", start, as = ["pos", "sequence"] } = {},
    locate = fieldPath
) {
    const path = locate(field, "field");
    const origin = start === undefined ? undefined : locate(start, "start");

    const inputs = origin ? [path, origin] : [path];
    return {
        name: "flattenSequence",
        collectorProjection: expansionFields(new Set(as), inputs),
        run(table, _values, _sides, projection) {
            return mapBlocks(table, (block) => {
                const read = bindField(block, path);
                const readStart = origin && bindField(block, origin);
                const count = rowCount(block);

                // Size the output once, decoding each selected sequence only once.
                /** @type {string[]} */
                const sequences = new Array(count);
                let length = 0;
                for (let i = 0; i < count; i++) {
                    const row = physicalIndex(block, i);
                    sequences[i] = read(row);
                    if (typeof sequences[i] !== "string")
                        throw new Error(
                            `Expected a string in field "${field}".`
                        );
                    length += sequences[i].length;
                }

                const order = new Uint32Array(length);
                /** @type {Uint32Array | Float64Array} */
                let positions = new Uint32Array(length);
                const alphabet = createIndexer();
                /** @type {Uint8Array | Uint16Array} */
                let codes = new Uint8Array(length);

                let index = 0;
                for (let i = 0; i < count; i++) {
                    const row = physicalIndex(block, i);
                    const sequence = sequences[i];
                    const first = readStart ? readStart(row) : 0;
                    if (!Number.isFinite(first))
                        throw new Error(
                            `Invalid sequence start coordinate: ${first}`
                        );

                    if (
                        sequence.length &&
                        positions instanceof Uint32Array &&
                        !fitsUint32Span(first, sequence.length - 1)
                    )
                        positions = new Float64Array(positions);

                    order.fill(row, index, index + sequence.length);
                    for (let j = 0; j < sequence.length; j++) {
                        const code = alphabet(sequence[j]);
                        // Keep one byte per base unless a string needs a wider alphabet.
                        if (code > 255 && codes instanceof Uint8Array)
                            codes = new Uint16Array(codes);
                        positions[index] = first + j;
                        codes[index++] = code;
                    }
                }

                const fields = completeProjection(block, projection);
                const bases = dictionaryColumn(codes, alphabet.domain());
                const columns = {
                    ...gatherFields(block.columns, order, fields),
                    [as[0]]: positions,
                    [as[1]]: bases,
                };
                return { length, file: block.file, columns };
            });
        },
    };
}

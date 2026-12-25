import { mapBlocks, physicalIndex, rowCount } from "../block.js";
import { dictionaryColumn } from "../dictionaryColumn.js";
import { bindField, completeProjection, fieldPath } from "../fields.js";
import { gatherFields } from "../nestedColumns.js";
import { expansionFields } from "./expandBlock.js";

/**
 * @param {{field?: string, start?: string, as?: [string, string]}} [spec]
 * @param {import("../fields.js").LocateField} [locate]
 * @returns {import("../graph.js").Operator}
 */
export function createFlattenSequence(
    { field = "sequence", start, as = ["pos", "sequence"] } = {},
    locate = fieldPath
) {
    const path = locate(field, "field");
    const origin = start === undefined ? undefined : locate(start, "start");

    return {
        name: "flattenSequence",
        collectorProjection: expansionFields(
            new Set(as),
            origin ? [path, origin] : [path]
        ),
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
                    sequences[i] = read(physicalIndex(block, i));
                    if (typeof sequences[i] !== "string")
                        throw new Error(
                            `Expected a string in field "${field}".`
                        );
                    length += sequences[i].length;
                }

                const order = new Uint32Array(length);
                const positions = new Float64Array(length);
                /** @type {Map<string, number>} */
                const alphabet = new Map();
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
                    order.fill(row, index, index + sequence.length);
                    for (let j = 0; j < sequence.length; j++) {
                        const base = sequence.charAt(j);
                        let code = alphabet.get(base);
                        if (code === undefined) {
                            code = alphabet.size;
                            alphabet.set(base, code);
                            // Arbitrary strings can exceed a one-byte alphabet.
                            if (code === 256) codes = new Uint16Array(codes);
                        }
                        positions[index] = first + j;
                        codes[index++] = code;
                    }
                }

                const fields = completeProjection(block, projection);
                return {
                    length,
                    file: block.file,
                    columns: {
                        ...gatherFields(block.columns, order, fields),
                        [as[0]]: positions,
                        [as[1]]: dictionaryColumn(
                            codes,
                            Array.from(alphabet.keys())
                        ),
                    },
                };
            });
        },
    };
}

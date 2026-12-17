import { mapBlocks, physicalIndex, rowCount } from "../block.js";
import {
    bindField,
    fieldPath,
    getDenseFlatColumn,
    getDictionaryColumn,
} from "../fields.js";

/**
 * Preserve fractional and out-of-range positions without widening other columns.
 * @param {Uint32Array | Float64Array} column
 * @param {number} coordinate
 */
function needsWidening(column, coordinate) {
    return coordinate !== coordinate >>> 0 && column instanceof Uint32Array;
}

/**
 * @typedef {{
 *     totalSize: number,
 *     chromosomeOffsets: ReadonlyMap<string | number, number>
 * }} LinearizationAssembly
 */

/**
 * The host supplies the scoped assembly without sharing loader or view state.
 * @param {{chrom: string, pos: string | string[], as: string | string[], offset?: number | number[]}} spec
 * @param {string} [assembly]
 * @param {import("../fields.js").LocateField} [locate]
 * @returns {import("../graph.js").Operator}
 */
export function createLinearizeGenomicCoordinate(
    { chrom, pos, as, offset = 0 },
    assembly = "assembly",
    locate = fieldPath
) {
    const names = [as].flat();
    const positions = [pos].flat().map((name, i) => locate(name, "pos", i));
    const offsets = [offset].flat();
    const chromPath = locate(chrom, "chrom");
    if (
        positions.length !== names.length ||
        (offsets.length !== 1 && offsets.length !== names.length)
    ) {
        throw new Error("Invalid coordinate input, output, or offset arity.");
    }
    const adjustments = positions.map(
        (_, i) => offsets[offsets.length === 1 ? 0 : i]
    );
    return {
        name: "linearizeGenomicCoordinate",
        parameters: [assembly],
        traceDictionaryInput: (field) =>
            names.includes(field) ? undefined : field,
        run(table, values) {
            const { totalSize, chromosomeOffsets } =
                /** @type {LinearizationAssembly} */ (values[assembly]);
            const Storage =
                totalSize <= 0xffffffff ? Uint32Array : Float64Array;

            /** @param {string | number} chromosome */
            function getOffset(chromosome) {
                const offset = chromosomeOffsets.get(chromosome);
                if (offset === undefined)
                    throw new Error(
                        `Unknown chromosome/contig "${chromosome}".`
                    );
                return offset;
            }

            return mapBlocks(table, (block) => {
                const encoded =
                    chromPath.length === 1 &&
                    getDictionaryColumn(block, chromPath[0]);
                // Empty selections must not validate an unused chromosome.
                const singleOffset =
                    encoded &&
                    !encoded.validity &&
                    encoded.dictionary.length === 1 &&
                    rowCount(block)
                        ? getOffset(encoded.dictionary[0])
                        : undefined;
                const output = names.map(() => new Storage(block.length));

                // With a fixed origin, dense positions can be read one column at a time.
                const inputs =
                    singleOffset !== undefined &&
                    !block.selection &&
                    positions.map((path) =>
                        path.length === 1
                            ? getDenseFlatColumn(block, path[0])
                            : undefined
                    );
                if (inputs && inputs.every(Boolean)) {
                    for (let j = 0; j < inputs.length; j++) {
                        const input = inputs[j];
                        const adjustment = adjustments[j];
                        let column = output[j];
                        for (let i = 0; i < block.length; i++) {
                            const coordinate =
                                singleOffset + +input[i] - adjustment;
                            if (needsWidening(column, coordinate))
                                column = new Float64Array(column);
                            column[i] = coordinate;
                        }
                        output[j] = column;
                    }
                } else {
                    const readChromosome = bindField(block, chromPath);
                    const reads = positions.map((path) =>
                        bindField(block, path)
                    );
                    for (let i = 0, count = rowCount(block); i < count; i++) {
                        const row = physicalIndex(block, i);
                        const offset =
                            singleOffset ?? getOffset(readChromosome(row));
                        for (let j = 0; j < reads.length; j++) {
                            const coordinate =
                                offset + +reads[j](row) - adjustments[j];
                            let column = output[j];
                            if (needsWidening(column, coordinate))
                                column = output[j] = new Float64Array(column);
                            column[row] = coordinate;
                        }
                    }
                }
                return {
                    ...block,
                    columns: {
                        ...block.columns,
                        ...Object.fromEntries(
                            names.map((name, i) => [name, output[i]])
                        ),
                    },
                };
            });
        },
    };
}

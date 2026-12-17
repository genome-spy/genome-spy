import { mapBlocks, physicalIndex, rowCount } from "../block.js";
import { bindField, fieldPath, getDictionaryColumn } from "../fields.js";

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
    return {
        name: "linearizeGenomicCoordinate",
        parameters: [assembly],
        traceDictionaryInput: (field) =>
            names.includes(field) ? undefined : field,
        run(table, values) {
            const { totalSize, chromosomeOffsets } =
                /** @type {LinearizationAssembly} */ (values[assembly]);
            const narrow = totalSize <= 0xffffffff;
            const Storage = narrow ? Uint32Array : Float64Array;

            return mapBlocks(table, (block) => {
                const encoded =
                    chromPath.length === 1 &&
                    getDictionaryColumn(block, chromPath[0]);
                const singleChromosome =
                    encoded &&
                    !encoded.validity &&
                    encoded.dictionary.length === 1;
                const readChromosome = bindField(block, chromPath);
                const reads = positions.map((path) => bindField(block, path));
                const output = names.map(() => new Storage(block.length));

                // Resolve the offset on the first selected row so empty
                // selections never validate an unused chromosome.
                let offset;
                for (let i = 0, count = rowCount(block); i < count; i++) {
                    const row = physicalIndex(block, i);
                    if (!singleChromosome || i === 0) {
                        const chromosome = readChromosome(row);
                        offset = chromosomeOffsets.get(chromosome);
                        if (offset === undefined)
                            throw new Error(
                                `Unknown chromosome/contig "${chromosome}".`
                            );
                    }

                    for (let j = 0; j < reads.length; j++) {
                        const coordinate =
                            offset +
                            +reads[j](row) -
                            offsets[offsets.length === 1 ? 0 : j];
                        let column = output[j];
                        // TODO(GenomeSpy v2.0): Consider requiring whole-base positions
                        // within each contig, allowing exclusive ends at its length.
                        // Preserve values that would be truncated or wrapped by Uint32.
                        if (
                            narrow &&
                            coordinate !== coordinate >>> 0 &&
                            column instanceof Uint32Array
                        ) {
                            column = output[j] = new Float64Array(column);
                        }
                        column[row] = coordinate;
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

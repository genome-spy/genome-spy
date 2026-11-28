import { mapBlocks, physicalIndex, rowCount } from "../block.js";
import { bindField, fieldPath } from "../fields.js";

/**
 * The host supplies chromosome offsets from the scoped assembly configuration.
 * @param {{chrom: string, pos: string | string[], as: string | string[], offset?: number | number[]}} spec
 * @param {string} [assembly]
 * @returns {import("../graph.js").Operator}
 */
export function createLinearizeGenomicCoordinate(
    { chrom, pos, as, offset = 0 },
    assembly = "chromosomeOffsets"
) {
    const names = [as].flat();
    const positions = [pos].flat().map(fieldPath);
    const offsets = [offset].flat();
    const chromPath = fieldPath(chrom);
    if (
        positions.length !== names.length ||
        (offsets.length !== 1 && offsets.length !== names.length)
    ) {
        throw new Error("Invalid coordinate input, output, or offset arity.");
    }
    return {
        name: "linearizeGenomicCoordinate",
        parameters: [assembly],
        run(table, values) {
            const offsetsByChromosome =
                /** @type {ReadonlyMap<string | number, number>} */ (
                    values[assembly]
                );
            return mapBlocks(table, (block) => {
                const readChromosome = bindField(block, chromPath);
                const reads = positions.map((path) => bindField(block, path));
                const output = names.map(() => new Float64Array(block.length));
                for (let i = 0, count = rowCount(block); i < count; i++) {
                    const row = physicalIndex(block, i);
                    const chromosome = readChromosome(row);
                    const offset = offsetsByChromosome.get(chromosome);
                    if (offset === undefined)
                        throw new Error(
                            `Unknown chromosome/contig "${chromosome}".`
                        );
                    for (let j = 0; j < reads.length; j++)
                        output[j][row] =
                            offset +
                            +reads[j](row) -
                            offsets[offsets.length === 1 ? 0 : j];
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

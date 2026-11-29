import { mapBlocks, physicalIndex, rowCount } from "../block.js";
import { bindField, fieldPath } from "../fields.js";
import { annotateSpecError } from "../../../utils/specError.js";

/**
 * @typedef {{
 *     totalSize: number,
 *     contigs: ReadonlyMap<string | number, {continuousStart: number, size: number}>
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
    if (!offsets.every(Number.isSafeInteger)) {
        throw new Error("Genomic coordinate offsets must be safe integers.");
    }
    return {
        name: "linearizeGenomicCoordinate",
        parameters: [assembly],
        run(table, values) {
            const { totalSize, contigs } =
                /** @type {LinearizationAssembly} */ (values[assembly]);
            const Storage =
                totalSize <= 0xffffffff ? Uint32Array : Float64Array;
            return mapBlocks(table, (block) => {
                const readChromosome = bindField(block, chromPath);
                const reads = positions.map((path) => bindField(block, path));
                const output = names.map(() => new Storage(block.length));
                for (let i = 0, count = rowCount(block); i < count; i++) {
                    const row = physicalIndex(block, i);
                    const chromosome = readChromosome(row);
                    const contig = contigs.get(chromosome);
                    if (!contig)
                        throw new Error(
                            `Unknown chromosome/contig "${chromosome}".`
                        );
                    for (let j = 0; j < reads.length; j++) {
                        const value = reads[j](row);
                        const base = offsets[offsets.length === 1 ? 0 : j];
                        const position =
                            typeof value === "number" ||
                            (typeof value === "string" && value.trim())
                                ? +value - base
                                : NaN;
                        if (
                            !Number.isSafeInteger(position) ||
                            position < 0 ||
                            position > contig.size
                        ) {
                            throw annotateSpecError(
                                new Error(
                                    `Invalid genomic coordinate "${value}" in field "${positions[j].join(".")}" for contig "${chromosome}". Expected a whole base in [0, ${contig.size}] after applying offset ${base}.`
                                ),
                                positions[j].location
                            );
                        }
                        output[j][row] = contig.continuousStart + position;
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

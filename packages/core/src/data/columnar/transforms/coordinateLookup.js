import { mapBlocks, physicalIndex, rowCount } from "../block.js";
import { bindField, fieldPath } from "../fields.js";
import { createLookup } from "./lookup.js";

/** @typedef {readonly [number, number]} Domain */

/**
 * The host publishes the loaded domain with the side table and supplies the
 * current target domain. The assembly mapping is only needed for chrom/pos.
 * @param {Parameters<typeof createLookup>[0]} spec
 * @param {{side?: string, coverage?: string, target?: string, assembly?: string}} [binding]
 * @returns {import("../graph.js").Operator}
 */
export function createCoordinateLookup(
    spec,
    {
        side = "lookup",
        coverage = "loadedDomain",
        target = "targetDomain",
        assembly = "chromosomeOffsets",
    } = {}
) {
    const lookup = createLookup(spec, { side });
    const paths = [spec.fields ?? spec.key].flat().map(fieldPath);
    if (paths.length < 1 || paths.length > 2)
        throw new Error(
            "Coordinate lookup requires continuous or chrom/pos fields."
        );
    const positions =
        paths.length === 1 ? [coverage, target] : [coverage, target, assembly];
    return {
        name: "coordinateLookup",
        parameters: positions,
        ready(values) {
            const loaded = /** @type {Domain | undefined} */ (values[coverage]);
            const viewport = /** @type {Domain | undefined} */ (values[target]);
            return (
                !!loaded &&
                (!viewport ||
                    (Math.min(...loaded) <= Math.min(...viewport) &&
                        Math.max(...loaded) >= Math.max(...viewport)))
            );
        },
        run(table, values, sides) {
            const domain = /** @type {Domain} */ (values[coverage]);
            const lo = Math.min(...domain);
            const hi = Math.max(...domain);
            const offsets = /** @type {ReadonlyMap<unknown, number>} */ (
                values[assembly]
            );
            const clipped = mapBlocks(table, (block) => {
                const [first, second] = paths.map((path) =>
                    bindField(block, path)
                );
                const count = rowCount(block);
                const selected = new Uint32Array(count);
                let size = 0;
                for (let i = 0; i < count; i++) {
                    const row = physicalIndex(block, i);
                    const coordinate = first(row);
                    let position = +coordinate;
                    if (second) {
                        const offset = offsets.get(coordinate);
                        if (offset === undefined)
                            throw new Error(
                                `Unknown chromosome/contig: ${coordinate}`
                            );
                        position = offset + +second(row);
                    }
                    if (lo <= position && position <= hi)
                        selected[size++] = row;
                }
                return size === count
                    ? block
                    : { ...block, selection: selected.subarray(0, size) };
            });
            return lookup.run(clipped, values, sides);
        },
    };
}

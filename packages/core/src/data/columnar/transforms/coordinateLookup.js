import { toCoordinate } from "../../../utils/coordinate.js";
import { finishFilter, mapBlocks, physicalIndex, rowCount } from "../block.js";
import { coversDomain } from "../domainCoverage.js";
import { bindField, fieldPath } from "../fields.js";
import { createLookup } from "./lookup.js";

/** @typedef {readonly [number, number]} Domain */

/**
 * The host publishes the loaded domain with the side table and supplies the
 * current target domain. The assembly mapping is only needed for chrom/pos.
 * @param {Parameters<typeof createLookup>[0]} spec
 * @param {{side?: string, coverage?: string, coverageSide?: string, target?: string, assembly?: string, genomeSize?: number}} [binding]
 * @param {import("../fields.js").LocateField} [locate]
 * @returns {import("../operator.js").Operator}
 */
export function createCoordinateLookup(
    spec,
    {
        side = "lookup",
        coverage = "loadedDomain",
        coverageSide,
        target = "targetDomain",
        assembly = "chromosomeOffsets",
        genomeSize,
    } = {},
    locate = fieldPath
) {
    const coordinates = spec.fields ?? spec.key;
    const property = spec.fields === undefined ? "key" : "fields";
    const paths = [coordinates]
        .flat()
        .map((field, index) =>
            locate(
                field,
                property,
                Array.isArray(coordinates) ? index : undefined
            )
        );
    if (paths.length < 1 || paths.length > 2)
        throw new Error(
            "Coordinate lookup requires continuous or chrom/pos fields."
        );
    const lookup = createLookup(spec, { side }, locate);
    const positions = [
        ...(coverageSide ? [] : [coverage]),
        target,
        ...(paths.length === 2 ? [assembly] : []),
    ];
    /**
     * @param {import("../operator.js").Values} values
     * @param {Readonly<Record<string, import("../table.js").Table>>} sides
     */
    const loadedDomain = (values, sides) =>
        /** @type {Domain | undefined} */ (
            coverageSide
                ? sides[coverageSide][0]?.metadata?.loadedDomain
                : values[coverage]
        );
    return {
        name: "coordinateLookup",
        parameters: positions,
        readinessParameters: [target],
        ready(values, sides) {
            const loaded = loadedDomain(values, sides);
            const viewport = /** @type {Domain | undefined} */ (values[target]);
            return (
                !!loaded &&
                (!viewport || coversDomain(loaded, viewport, genomeSize))
            );
        },
        run(table, values, sides) {
            const domain = loadedDomain(values, sides);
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
                    let position;
                    if (!second) position = toCoordinate(coordinate);
                    else {
                        const offset = offsets.get(coordinate);
                        if (offset === undefined)
                            throw new Error(
                                `Unknown chromosome/contig: ${coordinate}`
                            );
                        position = offset + toCoordinate(second(row));
                    }
                    if (lo <= position && position <= hi)
                        selected[size++] = row;
                }
                return finishFilter(block, selected, size);
            });
            return lookup.run(clipped, values, sides);
        },
    };
}

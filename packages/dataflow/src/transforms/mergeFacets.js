import { bindBlockRowField, blockRows, selectBlockRuns } from "../blockRows.js";
import { fieldPath } from "../fields.js";
import kWayMerge from "../kernels/kWayMerge.js";

/** @typedef {Readonly<{key: readonly unknown[], members: readonly (readonly unknown[])[]}>} Group */

/**
 * App supplies ordered group definitions. Each original facet is start sorted.
 * @param {{field: string}} spec
 * @param {string} [membership]
 * @returns {import("../graph.js").Operator}
 */
export function createMergeFacets({ field }, membership = "groups") {
    const position = bindBlockRowField(fieldPath(field));
    return {
        name: "mergeFacets",
        parameters: [membership],
        run(table, values) {
            const facets = new Map(
                table.map((facet) => [JSON.stringify(facet.key), facet])
            );
            const groups = /** @type {readonly Group[]} */ (values[membership]);
            return groups.map(({ key, members }) => {
                const runs = members.map((member) =>
                    Array.from(
                        blockRows(
                            facets.get(JSON.stringify(member))?.blocks ?? []
                        )
                    )
                );
                /** @type {import("../blockRows.js").BlockRow[]} */
                const merged = [];
                kWayMerge(runs, (row) => merged.push(row), position);
                return {
                    key,
                    blocks: selectBlockRuns(merged),
                    metadata: { sampleCount: members.length },
                };
            });
        },
    };
}

import { blockRows, selectBlockRuns } from "../blockRows.js";
import { rowCount } from "../block.js";
import ReservoirSlots from "../kernels/reservoirSlots.js";

/** @param {{size?: number}} [spec] @param {() => number} [random] @returns {import("../graph.js").Operator} */
export function createSample({ size = 500 } = {}, random = Math.random) {
    const limit = size || 500;
    if (!Number.isInteger(limit) || limit < 1)
        throw new Error("Sample size must be a positive integer.");
    return {
        name: "sample",
        run(table) {
            return table.map((facet) => {
                const count = facet.blocks.reduce(
                    (sum, block) => sum + rowCount(block),
                    0
                );
                if (count <= limit) return facet;
                const slots = new ReservoirSlots(limit, random);
                /** @type {import("../blockRows.js").BlockRow[]} */
                const reservoir = [];
                for (const row of blockRows(facet.blocks)) {
                    const slot = slots.take();
                    if (slot >= 0) reservoir[slot] = row;
                }
                return { ...facet, blocks: selectBlockRuns(reservoir) };
            });
        },
    };
}

import { blockRows, selectBlockRuns } from "../blockRows.js";
import { rowCount } from "../block.js";
import { bindScalar } from "../expressions/scalar.js";
import ReservoirSlots from "../kernels/reservoirSlots.js";

/**
 * @param {Pick<import("../../../spec/transform.js").SampleParams, "size">} [spec]
 * @param {import("../expressions/scalar.js").ExpressionCompiler} [compile]
 * @param {() => number} [random]
 * @returns {import("../graph.js").Operator}
 */
export function createSample(
    { size = 500 } = {},
    compile,
    random = Math.random
) {
    const sampleSize = bindScalar(size, compile);
    return {
        name: "sample",
        fieldOrigin: () => "input",
        parameters: sampleSize.parameters,
        run(table, values) {
            const limit = sampleSize.read(values);
            if (!Number.isInteger(limit) || limit < 1)
                throw new Error("Sample size must be a positive integer.");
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

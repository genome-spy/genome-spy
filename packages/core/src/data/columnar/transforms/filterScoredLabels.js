import { separateRepeatedRows } from "../block.js";
import { bindBlockRowField, blockRows, selectBlockRuns } from "../blockRows.js";
import { fieldPath } from "../fields.js";
import {
    createScoredLabelSelector,
    getScoredLabelChannel,
} from "../kernels/scoredLabelSelection.js";

/** @typedef {import("../table.js").Block} Block */
/** @typedef {import("../blockRows.js").BlockRow} BlockRow */

/** @param {import("../../../spec/transform.js").FilterScoredLabelsParams} spec @param {string} [geometryInput] @param {import("../fields.js").LocateField} [locate] @returns {import("../operator.js").Operator} */
export function createFilterScoredLabels(
    spec,
    geometryInput = "axisGeometry",
    locate = fieldPath
) {
    getScoredLabelChannel(spec);
    const start = bindBlockRowField(locate(spec.pos, "pos"));
    const end = spec.pos2
        ? bindBlockRowField(locate(spec.pos2, "pos2"))
        : start;
    const score = bindBlockRowField(locate(spec.score, "score"));
    const width = bindBlockRowField(locate(spec.width, "width"));
    const lane = spec.lane
        ? bindBlockRowField(locate(spec.lane, "lane"))
        : () => 0;
    const as = spec.asMidpoint;
    // The published blocks determine the sort order independently of the viewport.
    /** @type {WeakMap<readonly Block[], {order: BlockRow[], maxEnds?: Float64Array}>} */
    const orders = new WeakMap();

    return {
        name: "filterScoredLabels",
        parameters: [geometryInput],
        run(table, values) {
            const geometry =
                /** @type {import("../kernels/scalePosition.js").AxisGeometry} */ (
                    values[geometryInput]
                );
            const select = createScoredLabelSelector(
                spec,
                {
                    getScale: () => geometry.scale,
                    getAxisLength: () => geometry.axisLength,
                },
                { start, end, score, width, lane }
            );
            return table.map((facet) => {
                let index = orders.get(facet.blocks);
                if (!index) {
                    const order = Array.from(
                        blockRows(facet.blocks.map(separateRepeatedRows))
                    );
                    order.sort((left, right) => start(left) - start(right));
                    // Nested intervals can end before earlier rows. Only the
                    // running maximum is safe to bisect in start order.
                    let maxEnds;
                    if (spec.pos2) {
                        maxEnds = new Float64Array(order.length);
                        let max = -Infinity;
                        for (let i = 0; i < order.length; i++) {
                            max = Math.max(max, end(order[i]));
                            maxEnds[i] = max;
                        }
                    }
                    index = { order, maxEnds };
                    orders.set(facet.blocks, index);
                }

                /** @type {BlockRow[]} */
                const selected = [];
                /** @type {Map<Block, {block: Block, column: number[]}> | undefined} */
                const midpoints = as ? new Map() : undefined;
                select(index, (row, midpoint) => {
                    selected.push(row);
                    if (midpoints) {
                        const { block, index } = row;
                        let output = midpoints.get(block);
                        if (!output) {
                            const column = new Array(block.length);
                            output = {
                                block: {
                                    ...block,
                                    columns: { ...block.columns, [as]: column },
                                },
                                column,
                            };
                            midpoints.set(block, output);
                        }
                        output.column[index] = midpoint;
                    }
                });
                const blocks = selectBlockRuns(
                    selected,
                    midpoints && ((block) => midpoints.get(block).block)
                );
                return { ...facet, blocks };
            });
        },
    };
}

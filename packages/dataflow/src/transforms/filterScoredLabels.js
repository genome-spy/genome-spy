import { bindBlockRowField } from "../blockRows.js";
import { fieldPath } from "../fields.js";
import {
    createScoredLabelSelector,
    getScoredLabelChannel,
} from "../kernels/scoredLabelSelection.js";
import { layoutRows } from "./layoutRows.js";

/** @param {import("../../../core/src/spec/transform.js").FilterScoredLabelsParams} spec @param {string} [geometryInput] @returns {import("../graph.js").Operator} */
export function createFilterScoredLabels(spec, geometryInput = "axisGeometry") {
    getScoredLabelChannel(spec);
    const start = bindBlockRowField(fieldPath(spec.pos));
    const end = spec.pos2 ? bindBlockRowField(fieldPath(spec.pos2)) : start;
    const score = bindBlockRowField(fieldPath(spec.score));
    const width = bindBlockRowField(fieldPath(spec.width));
    const lane = spec.lane ? bindBlockRowField(fieldPath(spec.lane)) : () => 0;
    const as = spec.asMidpoint;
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
                const layout = layoutRows(facet.blocks, as ? [as] : []);
                /** @type {import("../blockRows.js").BlockRow[]} */
                const selected = [];
                layout.rows.sort((left, right) => start(left) - start(right));
                select(layout.rows, (row, midpoint) => {
                    selected.push(row);
                    if (as) layout.write(row, 0, midpoint);
                });
                return { ...facet, blocks: layout.select(selected) };
            });
        },
    };
}

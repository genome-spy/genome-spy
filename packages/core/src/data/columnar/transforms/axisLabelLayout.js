import { bindBlockRowField } from "../blockRows.js";
import { fieldPath, getColumn } from "../fields.js";
import {
    layoutAxisLabels,
    validateAxisLabelLayout,
} from "../kernels/axisLabels.js";
import { readCell } from "../nestedColumns.js";
import { layoutRows } from "./layoutRows.js";

/** @param {string} name */
function optional(name) {
    return (
        /** @type {import("../blockRows.js").BlockRow} */ { block, index }
    ) => {
        const column = getColumn(block, name);
        return column && readCell(column, index);
    };
}

/** @param {import("../../../spec/transform.js").AxisLabelLayoutParams} spec @param {string} [geometryInput] @returns {import("../graph.js").Operator} */
export function createAxisLabelLayout(spec, geometryInput = "axisGeometry") {
    validateAxisLabelLayout(spec);
    const labelWidth = bindBlockRowField(fieldPath(spec.labelWidth));
    const chromLabelWidth =
        spec.chromLabelWidth &&
        bindBlockRowField(fieldPath(spec.chromLabelWidth));
    const label = optional("label");
    const explicit = optional("explicit");
    const zoomExtent = optional("zoomExtent");
    const value =
        /** @type {(row: import("../blockRows.js").BlockRow) => import("../../../spec/channel.js").Scalar} */ (
            optional("value")
        );
    const chromLabel =
        /** @type {(row: import("../blockRows.js").BlockRow) => string} */ (
            optional("chromLabel")
        );
    return {
        name: "axisLabelLayout",
        parameters: [geometryInput],
        run(table, values) {
            const geometry =
                /** @type {import("../kernels/scalePosition.js").AxisGeometry} */ (
                    values[geometryInput]
                );
            return table.map((facet) => {
                if (!geometry.axisLength) return { ...facet, blocks: [] };
                const layout = layoutRows(facet.blocks, [
                    spec.labelOffset,
                    spec.labelVisible,
                ]);
                const rows = layoutAxisLabels(
                    spec,
                    geometry.scale,
                    geometry.axisLength,
                    layout.rows,
                    {
                        value,
                        label,
                        explicit,
                        zoomExtent,
                        chromLabel,
                        labelWidth,
                        chromLabelWidth,
                        setOffset: (row, offset) =>
                            layout.write(row, 0, offset),
                        offset: (row) => layout.read(row, 0),
                        setVisible: (row, visible) =>
                            layout.write(row, 1, visible),
                    }
                );
                return { ...facet, blocks: layout.select(rows) };
            });
        },
    };
}

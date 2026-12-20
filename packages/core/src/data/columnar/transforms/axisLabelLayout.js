import { physicalIndex, rowCount, separateRepeatedRows } from "../block.js";
import { bindBlockRowField, orderedOutput } from "../blockRows.js";
import { fieldPath, getColumn } from "../fields.js";
import {
    layoutAxisLabels,
    validateAxisLabelLayout,
} from "../kernels/axisLabels.js";
import { readCell } from "../nestedColumns.js";

/**
 * Read from the original columns even when a layout field replaces an input.
 * @param {readonly import("../block.js").Block[]} blocks
 * @param {import("../../../spec/transform.js").AxisLabelLayoutParams} spec
 */
function* axisRows(blocks, spec) {
    for (const input of blocks) {
        const block = separateRepeatedRows(input);
        const offsets = new Float64Array(block.length);
        /** @type {boolean[]} */
        const visible = new Array(block.length);
        const columns = {
            ...block.columns,
            [spec.labelOffset]: offsets,
            [spec.labelVisible]: visible,
        };
        const output = { ...block, columns };
        for (let i = 0, count = rowCount(block); i < count; i++) {
            yield {
                block,
                index: physicalIndex(block, i),
                output,
                offsets,
                visible,
            };
        }
    }
}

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
                const rows = layoutAxisLabels(
                    spec,
                    geometry.scale,
                    geometry.axisLength,
                    axisRows(facet.blocks, spec),
                    {
                        value,
                        label,
                        explicit,
                        zoomExtent,
                        chromLabel,
                        labelWidth,
                        chromLabelWidth,
                        setOffset(row, offset) {
                            row.offsets[row.index] = offset;
                        },
                        offset: (row) => row.offsets[row.index],
                        setVisible(row, visible) {
                            row.visible[row.index] = visible;
                        },
                    }
                );
                const result = orderedOutput(rows.length);
                for (const row of rows) result.add(row.output, row.index);
                return { ...facet, blocks: result.finish() };
            });
        },
    };
}

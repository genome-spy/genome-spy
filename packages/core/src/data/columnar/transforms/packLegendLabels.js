import { blockRows, bindBlockRowField } from "../blockRows.js";
import { fieldPath } from "../fields.js";
import { layoutLegendLabels } from "../kernels/legendLabelLayout.js";
import { bindScalar } from "../expressions/scalar.js";
import { hasCell, readCell } from "../nestedColumns.js";

/** @param {string | number | undefined} value @param {number} fallback @param {string} property @param {import("../fields.js").LocateField} locate */
function dimension(value, fallback, property, locate) {
    return typeof value === "string"
        ? bindBlockRowField(locate(value, property))
        : () => value ?? fallback;
}

/** @param {import("../../../spec/transform.js").PackLegendLabelsParams} spec @param {import("../expressions/scalar.js").ExpressionCompiler} [compile] @param {import("../fields.js").LocateField} [locate] @returns {import("../graph.js").Operator} */
export function createPackLegendLabels(spec, compile, locate = fieldPath) {
    const width = dimension(spec.labelWidth, 0, "labelWidth", locate);
    const size = dimension(spec.symbolSize, 100, "symbolSize", locate);
    const stroke = dimension(
        spec.symbolStrokeWidth,
        0,
        "symbolStrokeWidth",
        locate
    );
    const extent = bindScalar(spec.yExtent, compile);
    return {
        name: "packLegendLabels",
        parameters: extent.parameters,
        run(table, values) {
            const yExtent = extent.read(values);
            return table.map((facet) => {
                const rows = Array.from(blockRows(facet.blocks));
                const length = rows.length;
                const layout = layoutLegendLabels(
                    spec,
                    length,
                    (i) => width(rows[i]),
                    (i) => size(rows[i]),
                    (i) => stroke(rows[i]),
                    yExtent
                );
                /** @type {Record<string, unknown[]>} */
                const inherited = Object.create(null);
                for (const [i, { block, index }] of rows.entries()) {
                    for (const [name, column] of Object.entries(
                        block.columns
                    )) {
                        if (hasCell(column, index))
                            (inherited[name] ??= new Array(length))[i] =
                                readCell(column, index);
                    }
                }
                return {
                    ...facet,
                    blocks: [{ length, columns: { ...inherited, ...layout } }],
                };
            });
        },
    };
}

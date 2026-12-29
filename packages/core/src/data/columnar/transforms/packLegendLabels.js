import { labelSpan } from "../../../fonts/textMetrics.js";
import { mapFacetColumns } from "../facetColumns.js";
import { fieldPath } from "../fields.js";
import { layoutLegendLabels } from "../kernels/legendLabelLayout.js";
import { bindScalar } from "../expressions/scalar.js";

/** @param {import("../../../spec/transform.js").PackLegendLabelsParams} spec @param {import("../expressions/scalar.js").ExpressionCompiler} [compile] @param {import("../fields.js").LocateField} [locate] @returns {import("../operator.js").Operator} */
export function createPackLegendLabels(spec, compile, locate = fieldPath) {
    /** @param {string | number} value @param {string} property */
    const dimension = (value, property) =>
        typeof value === "string" ? locate(value, property) : value;
    const label =
        spec.label === undefined ? undefined : locate(spec.label, "label");
    const width = dimension(spec.labelWidth ?? 0, "labelWidth");
    const size = dimension(spec.symbolSize ?? 100, "symbolSize");
    const stroke = dimension(spec.symbolStrokeWidth ?? 0, "symbolStrokeWidth");
    const extent = bindScalar(spec.yExtent, compile);
    return {
        name: "packLegendLabels",
        parameters: extent.parameters,
        run(table, values) {
            const yExtent = extent.read(values);
            return mapFacetColumns(table, (count, numeric) => {
                /** @param {number | readonly string[]} value */
                function reader(value) {
                    if (typeof value === "number") return () => value;
                    const values = numeric(value);
                    return (/** @type {number} */ i) => values[i];
                }

                return layoutLegendLabels(
                    spec,
                    count,
                    reader(width),
                    reader(size),
                    reader(stroke),
                    yExtent,
                    label &&
                        numeric(label, 1, (value) =>
                            labelSpan(value, spec.fontSize ?? 10)
                        )
                );
            });
        },
    };
}

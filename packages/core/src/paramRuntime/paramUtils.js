import {
    asSelectionConfig,
    clearPointSelection,
    createIntervalSelection,
    decodeGradientIntervals,
    isIntervalSelectionConfig,
    isPointSelectionConfig,
    isGradientSelectionChannel,
} from "../selection/selection.js";
import { createRulerValue } from "../ruler/rulerValue.js";
import { createCategorySelection } from "../selection/categorySelection.js";

export * from "./exprRef.js";
export { validateParameterName } from "./parameterName.js";

/**
 * @param {import("../spec/parameter.js").Parameter} param
 * @returns {param is import("../spec/parameter.js").VariableParameter}
 */
export function isVariableParameter(param) {
    return (
        ("expr" in param || "bind" in param) &&
        !("select" in param) &&
        !("ruler" in param)
    );
}

/**
 * @param {import("../spec/parameter.js").Parameter} param
 * @returns {param is import("../spec/parameter.js").SelectionParameter}
 */
export function isSelectionParameter(param) {
    return !("expr" in param) && "select" in param;
}

/** @param {import("../spec/parameter.js").Parameter} param */
export function hasPlotSelectionInput(param) {
    return (
        !("bind" in param && param.bind === "legend") ||
        ("select" in param &&
            typeof param.select === "object" &&
            param.select.on !== undefined)
    );
}

/**
 * @param {import("../spec/parameter.js").Parameter} param
 * @returns {param is import("../spec/parameter.js").RulerParameter}
 */
export function isRulerParameter(param) {
    return (
        !("expr" in param || "bind" in param || "select" in param) &&
        "ruler" in param
    );
}

/**
 * Computes the default value for a parameter specification.
 *
 * @param {import("../spec/parameter.js").Parameter} param
 * @param {{ createExpression: (expr: string | import("../spec/parameter.js").ExprRef) => import("./exprRef.js").ExprRefFunction }} [paramRuntime]
 * @param {import("./exprRef.js").ExprRefFunction} [exprFn]
 * @returns {any}
 */
export function getDefaultParamValue(param, paramRuntime, exprFn) {
    if ("select" in param) {
        const select = asSelectionConfig(param.select);
        if (isPointSelectionConfig(select)) {
            if (select.encodings && param.value !== undefined) {
                const component = select.encodings[0];
                const values =
                    /** @type {Record<string, import("../spec/channel.js").Scalar>[]} */ (
                        param.value
                    );
                return createCategorySelection(
                    component,
                    values.map((value) => value[component]),
                    !!select.toggle
                );
            }
            return clearPointSelection(select);
        }
        if (isIntervalSelectionConfig(select)) {
            if (
                select.encodings?.some(isGradientSelectionChannel) &&
                (!("bind" in param) ||
                    param.bind !== "legend" ||
                    select.encodings.length !== 1 ||
                    select.extent !== undefined)
            ) {
                throw new Error(
                    `Numeric interval "${param.name}" requires one legend-bound color, fill, or stroke component without an extent.`
                );
            }
            if (!select.encodings) {
                throw new Error(
                    'Interval selection "' +
                        param.name +
                        '" must have encodings defined!'
                );
            }
            return param.value
                ? {
                      type: "interval",
                      intervals: {
                          ...createIntervalSelection(select.encodings)
                              .intervals,
                          ...decodeGradientIntervals(param.value),
                      },
                  }
                : createIntervalSelection(select.encodings);
        }
        throw new Error(
            'Unknown selection config for parameter "' + param.name + '".'
        );
    }

    if ("ruler" in param) {
        return createRulerValue(param.ruler.encodings, param.value);
    }

    if ("expr" in param) {
        const expr =
            exprFn ??
            paramRuntime?.createExpression(
                /** @type {import("../spec/parameter.js").ExprRef} */ (param)
            );
        if (!expr) {
            throw new Error(
                'Cannot evaluate expression for parameter "' + param.name + '".'
            );
        }
        return expr(null);
    }

    if ("value" in param) {
        return param.value;
    }

    return null;
}

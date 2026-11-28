import {
    createAggregate,
    createAxisLabelLayout,
    createCategoricalCoverage,
    createCollect,
    createCoverage,
    createCross,
    createDendrogram,
    createDisplace1D,
    createFilter,
    createFlatten,
    createFlattenSequence,
    createFormula,
    createIdentifier,
    createJoinAggregate,
    createLookup,
    createMeasureText,
    createPackLegendLabels,
    createPileup,
    createProject,
    createRegexFold,
    createSetIntersection,
    createStack,
    createTruncateText,
    createValues,
    createWindow,
} from "./columnar/index.js";
import { compileExpression } from "../paramRuntime/expressionCompiler.js";
import { requestFont } from "../fonts/textMetrics.js";
import { isSelfLookup } from "./transforms/lookup.js";
import {
    isCategorySelection,
    isIntervalSelection,
    makeSelectionTestExpression,
} from "../selection/selection.js";

/** @typedef {import("../paramRuntime/types.js").ParamRef<unknown>} ParamRef */
/** @typedef {import("./columnar/graph.js").Values} Values */

/**
 * Binds authored options and the Core expression environment to native operators.
 * @param {import("../spec/transform.js").TransformParams} spec
 * @param {import("../view/view.js").default} view
 */
export function bindColumnarOperator(spec, view) {
    /** @type {Map<string, ParamRef>} */
    const refs = new Map();

    /** @type {import("./columnar/expressions/compile.js").ExpressionCompiler} */
    const compile = (text) => {
        const helpers = {};
        const compiled = compileExpression(text, helpers, {
            resolveScaleResolution: (
                /** @type {import("../spec/channel.js").ChannelWithScale} */ channel
            ) => view.getScaleResolution(channel),
        });
        const dependencies = compiled.scaleDependencies.map((ref) => {
            const name = "\0scale" + refs.size;
            refs.set(name, ref);
            return name;
        });
        /** @param {Values} values */
        const globals = (values) => ({ ...helpers, ...values });
        return {
            globals: compiled.globals,
            dependencies,
            createEvaluator: (values) =>
                compiled.createEvaluator(globals(values)),
            createBlockEvaluator:
                compiled.createBlockEvaluator &&
                ((kind) => {
                    const evaluate = compiled.createBlockEvaluator(kind);
                    return (values, length, selection) =>
                        evaluate(globals(values), length, selection);
                }),
        };
    };

    const operator = createOperator(spec, compile, view, refs);
    for (const name of operator.parameters ?? []) {
        if (refs.has(name)) continue;
        const ref = view.paramRuntime.getParamRef(name);
        if (!ref) throw new Error(`Unknown parameter "${name}".`);
        refs.set(name, ref);
    }
    const debounce = "debounce" in spec ? spec.debounce : undefined;
    if (
        debounce !== undefined &&
        (!Number.isFinite(debounce) || debounce < 0)
    ) {
        throw new Error(
            `The debounce for ${spec.type} must be a non-negative finite number.`
        );
    }
    return { operator, refs, debounce };
}

/**
 * @param {import("../spec/transform.js").TransformParams} spec
 * @param {import("./columnar/expressions/compile.js").ExpressionCompiler} compile
 * @param {import("../view/view.js").default} view
 * @param {Map<string, ParamRef>} refs
 */
function createOperator(spec, compile, view, refs) {
    switch (spec.type) {
        case "filter": {
            if ("expr" in spec) return createFilter(spec, compile);
            const selection = view.paramRuntime.findValue(spec.param);
            if (!selection) {
                throw new Error(
                    `Selection parameter "${spec.param}" not found.`
                );
            }
            if (
                !isIntervalSelection(selection) &&
                !isCategorySelection(selection)
            ) {
                throw new Error(
                    "Columnar record selection filters require shared record identities."
                );
            }
            return createFilter(
                { expr: makeSelectionTestExpression(spec, selection) },
                compile
            );
        }
        case "formula":
            return createFormula(spec, compile);
        case "collect":
            return createCollect(spec);
        case "lookup":
            return createLookup(spec, { self: isSelfLookup(spec) });
        case "cross":
            return createCross();
        case "values":
            return createValues(spec);
        case "identifier":
            return createIdentifier();
        case "aggregate":
            return createAggregate(spec);
        case "project":
            return createProject(spec);
        case "flatten":
            return createFlatten(spec);
        case "flattenSequence":
            return createFlattenSequence(spec);
        case "regexFold":
            return createRegexFold(spec);
        case "coverage":
            return createCoverage(spec);
        case "categoricalCoverage":
            return createCategoricalCoverage(spec);
        case "setIntersection":
            return createSetIntersection(spec);
        case "dendrogram":
            return createDendrogram(spec, compile);
        case "displace1d":
            return createDisplace1D(spec, compile);
        case "pileup":
            return createPileup(spec);
        case "measureText":
        case "truncateText": {
            const font = requestFont(view.context.textMetrics, spec);
            const measure = font.measureWidth.bind(font);
            return spec.type === "measureText"
                ? createMeasureText(spec, measure, compile)
                : createTruncateText(spec, measure);
        }
        case "packLegendLabels":
            return createPackLegendLabels(spec, compile);
        case "axisLabelLayout": {
            const input = "\0axisGeometry";
            const resolution = view.getScaleResolution(spec.channel);
            const dimension = spec.channel === "x" ? "width" : "height";
            const readAxisLength = () =>
                view.layoutCoords?.[dimension] ?? resolution.getAxisLength();
            const axisLength = view.paramRuntime.signal(
                "axis length",
                readAxisLength()
            );
            view.registerDisposer(
                view._addBroadcastHandler("layoutComputed", () =>
                    axisLength.set(readAxisLength())
                )
            );
            refs.set(
                input,
                view.paramRuntime.computed(
                    "axis geometry",
                    [resolution.getMappingRef(), axisLength],
                    () => ({
                        scale: resolution.getScale(),
                        axisLength: axisLength.get(),
                    })
                )
            );
            return createAxisLabelLayout(spec, input);
        }
        case "stack":
            return createStack(spec);
        case "window":
            return createWindow(spec);
        case "joinaggregate":
            return createJoinAggregate(spec);
        default:
            throw new Error(
                `Columnar transform "${spec.type}" is not bound yet.`
            );
    }
}

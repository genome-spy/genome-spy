import {
    createAggregate,
    createAlignmentMismatches,
    createAxisLabelLayout,
    createCategoricalCoverage,
    createCollect,
    createCoordinateLookup,
    createCoverage,
    createCross,
    createDendrogram,
    createDisplace1D,
    createDisplace2D,
    createFilter,
    createFilterScoredLabels,
    createFlatten,
    createFlattenCigar,
    createFlattenCompressedExons,
    createFlattenDelimited,
    createFlattenSequence,
    createFormula,
    createIdentifier,
    createJoinAggregate,
    createLinearizeGenomicCoordinate,
    createLookup,
    createMeasureText,
    createPackLegendLabels,
    createPileup,
    createProject,
    createRegexExtract,
    createRegexFold,
    createSample,
    createSetIntersection,
    createStack,
    createTruncateText,
    createValues,
    createWindow,
} from "./columnar/index.js";
import { compileExpression } from "../paramRuntime/expressionCompiler.js";
import { requestFont } from "../fonts/textMetrics.js";
import { getLocusGenome } from "./transforms/linearizeGenomicCoordinate.js";
import SingleAxisLazySource from "./sources/lazy/singleAxisLazySource.js";
import { isSelfLookup } from "./transforms/lookup.js";
import { makeSelectionTestExpression } from "../selection/selection.js";
import { getScoredLabelChannel } from "./columnar/kernels/scoredLabelSelection.js";

/** @typedef {import("../paramRuntime/types.js").ParamRef<unknown>} ParamRef */
/** @typedef {import("./columnar/graph.js").Values} Values */

/**
 * Binds authored options and the Core expression environment to native operators.
 * @param {import("../spec/transform.js").TransformParams} spec
 * @param {import("../view/view.js").default} view
 * @param {import("./sources/dataSource.js").default} [sideSource]
 * @param {Readonly<Record<string, string>>} [facetBindings]
 */
export function bindColumnarOperator(spec, view, sideSource, facetBindings) {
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

    const operator =
        spec.type === "coordinateLookup"
            ? bindCoordinateLookup(spec, view, sideSource, refs)
            : createOperator(spec, compile, view, refs, facetBindings);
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
 * @param {Readonly<Record<string, string>>} facetBindings
 */
function createOperator(spec, compile, view, refs, facetBindings) {
    switch (spec.type) {
        case "filter": {
            if ("expr" in spec)
                return createFilter(spec, compile, facetBindings);
            const selection = view.paramRuntime.findValue(spec.param);
            if (!selection) {
                throw new Error(
                    `Selection parameter "${spec.param}" not found.`
                );
            }
            return createFilter(
                { expr: makeSelectionTestExpression(spec, selection) },
                compile
            );
        }
        case "formula":
            return createFormula(spec, compile, facetBindings);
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
        case "linearizeGenomicCoordinate": {
            const input = "\0assembly";
            refs.set(
                input,
                view.paramRuntime.signal(
                    input,
                    getLocusGenome(view, spec.channel).cumulativeChromPositions
                )
            );
            return createLinearizeGenomicCoordinate(spec, input);
        }
        case "sample":
            return createSample(spec);
        case "aggregate":
            return createAggregate(spec, (property, index) =>
                view.paramRuntime.getSpecLocation(spec, [property, index])
            );
        case "project":
            return createProject(spec);
        case "flatten":
            return createFlatten(spec);
        case "flattenSequence":
            return createFlattenSequence(spec);
        case "flattenCigar":
            return createFlattenCigar(spec);
        case "flattenCompressedExons":
            return createFlattenCompressedExons(spec);
        case "flattenDelimited":
            return createFlattenDelimited(spec);
        case "alignmentMismatches":
            return createAlignmentMismatches(spec);
        case "regexExtract":
            return createRegexExtract(spec);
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
        case "displace2d":
            return bindDisplace2D(spec, compile, view, refs);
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
        case "axisLabelLayout":
        case "filterScoredLabels": {
            const input = "\0axisGeometry";
            const isAxisLabel = spec.type === "axisLabelLayout";
            const channel = isAxisLabel
                ? spec.channel
                : getScoredLabelChannel(spec);
            refs.set(input, bindAxisGeometry(view, channel, isAxisLabel));
            return isAxisLabel
                ? createAxisLabelLayout(spec, input)
                : createFilterScoredLabels(spec, input);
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

/**
 * @param {import("../view/view.js").default} view
 * @param {"x" | "y"} channel
 * @param {boolean} [useViewLength]
 */
function bindAxisGeometry(view, channel, useViewLength = false) {
    const resolution = view.getScaleResolution(channel);
    if (!resolution) throw new Error(`Layout requires a ${channel} scale.`);

    const dimension = channel === "x" ? "width" : "height";
    const readAxisLength = useViewLength
        ? () => view.layoutCoords?.[dimension] ?? resolution.getAxisLength()
        : () => resolution.getAxisLength();
    const axisLength = view.paramRuntime.signal(
        "axis length",
        readAxisLength()
    );
    view.registerDisposer(
        view._addBroadcastHandler("layoutComputed", () =>
            axisLength.set(readAxisLength())
        )
    );
    return view.paramRuntime.computed(
        "axis geometry",
        [resolution.getMappingRef(), axisLength],
        () => ({
            scale: resolution.getScale(),
            axisLength: axisLength.get(),
        })
    );
}

/**
 * @param {import("../spec/transform.js").Displace2DParams} spec
 * @param {import("./columnar/expressions/compile.js").ExpressionCompiler} compile
 * @param {import("../view/view.js").default} view
 * @param {Map<string, ParamRef>} refs
 * @returns {import("./columnar/graph.js").Operator}
 */
function bindDisplace2D(spec, compile, view, refs) {
    const input = "\0displaceViewport";
    const x = bindAxisGeometry(view, "x");
    const y = bindAxisGeometry(view, "y");
    refs.set(
        input,
        view.paramRuntime.computed("displacement viewport", [x, y], () => ({
            xScale: x.get().scale,
            yScale: y.get().scale,
            xAxisLength: x.get().axisLength,
            yAxisLength: y.get().axisLength,
        }))
    );

    const animator = view.context.animator;
    if (animator.transitionsEnabled === false)
        return createDisplace2D(spec, compile, input);

    const frameInput = "\0displaceFrame";
    const frame = view.paramRuntime.signal("displacement frame", 0);
    refs.set(frameInput, frame);
    const operator = createDisplace2D(spec, compile, input, frameInput);
    let requested = false;
    let disposed = false;
    const requestFrame = () => {
        if (operator.needsFrame() && !requested) {
            requested = true;
            animator.requestTransition(advance);
        }
    };
    /** @param {number} timestamp */
    const advance = (timestamp) => {
        if (disposed) return;
        requested = false;
        if (operator.advance(timestamp)) {
            frame.set(frame.get() + 1);
            view.paramRuntime.flushNow();
        }
        requestFrame();
    };
    view.registerDisposer(() => {
        disposed = true;
        animator.cancelTransition(advance);
    });
    return {
        ...operator,
        run(table, values, sides) {
            const result = operator.run(table, values, sides);
            requestFrame();
            return result;
        },
    };
}

/**
 * @param {import("../spec/transform.js").CoordinateLookupParams} spec
 * @param {import("../view/view.js").default} view
 * @param {import("./sources/dataSource.js").default | undefined} source
 * @param {Map<string, ParamRef>} refs
 */
function bindCoordinateLookup(spec, view, source, refs) {
    const channel = spec.channel ?? "x";
    if (!(source instanceof SingleAxisLazySource))
        throw new Error(
            "Coordinate lookup requires a single-axis lazy side data source."
        );
    const resolution = view.getScaleResolution(channel);
    if (source.channel !== channel || source.scaleResolution !== resolution)
        throw new Error(
            "Coordinate lookup data must use the same positional scale and channel."
        );

    const target = "\0targetDomain";
    const assembly = "\0assembly";
    refs.set(target, resolution.getDomainRef());
    if (Array.isArray(spec.fields ?? spec.key)) {
        refs.set(
            assembly,
            view.paramRuntime.signal(
                assembly,
                getLocusGenome(view, channel).cumulativeChromPositions
            )
        );
    }
    return createCoordinateLookup(spec, {
        side: spec.type,
        coverageSide: "coverage",
        target,
        assembly,
    });
}

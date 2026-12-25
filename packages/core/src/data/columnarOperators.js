import { isExprRef } from "../paramRuntime/exprRef.js";
import {
    windowInput,
    offsetsInput,
} from "./columnar/transforms/domainBuffer.js";
import { getResolvedTriangleDirection } from "../view/triangleProjection.js";
import {
    createAggregate,
    createAlignmentMismatches,
    createAxisLabelLayout,
    createBin,
    createCategoricalCoverage,
    createCategoryFilter,
    createCollect,
    createCoordinateLookup,
    createCoverage,
    createCross,
    createDendrogram,
    createDisplace1D,
    createDisplace2D,
    createDomainBuffer,
    createFilter,
    createFilterScoredLabels,
    createFlatten,
    createFlattenCigar,
    createFlattenCompressedExons,
    createFlattenDelimited,
    createFlattenSequence,
    createFold,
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
import { getConfiguredMarkDefaults } from "../config/markConfig.js";
import SingleAxisLazySource from "./sources/lazy/singleAxisLazySource.js";
import { isSelfLookup } from "./transforms/auxiliaryData.js";
import {
    isCategorySelection,
    selectionFilterOptions,
} from "../selection/selection.js";
import { getScoredLabelChannel } from "./columnar/kernels/scoredLabelSelection.js";
import { fieldPath, locatedFieldPath } from "./columnar/fields.js";
import { getSpecLocation } from "../utils/specOrigin.js";

/** @typedef {import("../paramRuntime/types.js").ParamRef<unknown>} ParamRef */
/** @typedef {import("./columnar/operator.js").Values} Values */

/**
 * @param {import("../view/view.js").default} view
 * @param {"x" | "y"} channel
 * @param {import("../scales/scaleResolution.js").default} [resolution]
 */
export function getLocusGenome(
    view,
    channel = "x",
    resolution = view.getScaleResolution(channel)
) {
    if (channel !== "x" && channel !== "y") {
        throw new Error("Invalid channel: " + channel);
    }
    const scale = resolution.getScale();
    const genome = "genome" in scale ? scale.genome() : undefined;
    if (!genome) {
        throw new Error(
            "LinearizeGenomicCoordinate transform requires a locus scale!"
        );
    }
    return genome;
}

/** @param {ReturnType<typeof getLocusGenome>} genome */
export function linearizationAssembly(genome) {
    return {
        totalSize: genome.totalSize,
        chromosomeOffsets: genome.cumulativeChromPositions,
    };
}

/**
 * Binds authored options and the Core expression environment to native operators.
 * @param {import("../spec/transform.js").TransformParams} spec
 * @param {import("../view/view.js").default} view
 * @param {import("./columnar/index.js").IdentifierPool} identifierPool
 * @param {import("./sources/dataSource.js").default} [sideSource]
 * @param {Readonly<Record<string, string>>} [facetBindings]
 */
export function bindColumnarOperator(
    spec,
    view,
    identifierPool,
    sideSource,
    facetBindings
) {
    /** @type {Map<string, ParamRef>} */
    const refs = new Map();

    /** @type {import("./columnar/expressions/compile.js").ExpressionCompiler} */
    const compile = (text, _globals, context) => {
        const helpers = {};
        const compiled = compileExpression(text, helpers, {
            diagnosticSource: context?.diagnosticSource,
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
                ((...args) => {
                    const evaluate = compiled.createBlockEvaluator(...args);
                    return (values, length, selection) =>
                        evaluate(globals(values), length, selection);
                }),
        };
    };

    const locate = locateTransformFields(spec, view.context.getSpecOrigin);
    const operator =
        spec.type === "coordinateLookup"
            ? bindCoordinateLookup(spec, view, sideSource, refs, locate)
            : createOperator(
                  spec,
                  compile,
                  view,
                  identifierPool,
                  refs,
                  facetBindings,
                  locate
              );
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
    return { operator, refs, debounce, locate };
}

/**
 * A worker can report a field after its declaring view detaches. Capture
 * the authored declaration and origin resolver without retaining the view.
 * @param {import("../spec/transform.js").TransformParams} spec
 * @param {import("../view/view.js").default["context"]["getSpecOrigin"]} getOrigin
 * @returns {import("./columnar/fields.js").LocateField}
 */
function locateTransformFields(spec, getOrigin) {
    if (!getOrigin) return fieldPath;
    return (field, property, index, nested) => {
        const declaration = nested ? Reflect.get(spec, nested) : spec;
        const value = Reflect.get(declaration, property);
        /** @type {(string | number)[]} */
        const path = value == null ? [] : [property];
        if (Array.isArray(value) && index !== undefined) path.push(index);
        return locatedFieldPath(
            field,
            getSpecLocation(declaration, getOrigin, path)
        );
    };
}

/**
 * @param {import("../spec/transform.js").TransformParams} spec
 * @param {import("./columnar/expressions/compile.js").ExpressionCompiler} compile
 * @param {import("../view/view.js").default} view
 * @param {import("./columnar/index.js").IdentifierPool} identifierPool
 * @param {Map<string, ParamRef>} refs
 * @param {Readonly<Record<string, string>>} facetBindings
 * @param {import("./columnar/fields.js").LocateField} locate
 * @returns {import("./columnar/operator.js").Operator}
 */
function createOperator(
    spec,
    compile,
    view,
    identifierPool,
    refs,
    facetBindings,
    locate
) {
    switch (spec.type) {
        case "filter": {
            if ("expr" in spec)
                return createFilter(spec, compile, facetBindings);
            const { param } = spec;
            const selection = view.paramRuntime.findValue(param);
            if (!selection)
                throw new Error(`Selection parameter "${param}" not found.`);
            if (isCategorySelection(selection)) {
                const { empty = true, fields = {} } = spec;
                const { component } = selection;
                const field = fields[component];
                if (Object.keys(fields).length !== 1 || !field) {
                    throw new Error(
                        `Category filter fields must map the declared component "${component}".`
                    );
                }
                return createCategoryFilter(
                    param,
                    locatedFieldPath(
                        field,
                        view.paramRuntime.getSpecLocation(spec, [
                            "fields",
                            component,
                        ])
                    ),
                    empty
                );
            }
            return createFilter(
                selectionFilterOptions(spec, selection),
                compile
            );
        }
        case "fold":
            return createFold(spec);
        case "formula":
            return createFormula(spec, compile, facetBindings);
        case "collect":
            return createCollect(spec, locate);
        case "lookup":
            return createLookup(spec, { self: isSelfLookup(spec) }, locate);
        case "cross":
            return createCross();
        case "values":
            return createValues(spec, locate);
        case "identifier":
            return createIdentifier(identifierPool);
        case "domainBuffer":
            bindDomainBuffer(spec, view, refs);
            return createDomainBuffer(spec, locate);
        case "linearizeGenomicCoordinate": {
            const input = "\0assembly";
            refs.set(
                input,
                view.paramRuntime.signal(
                    input,
                    linearizationAssembly(getLocusGenome(view, spec.channel))
                )
            );
            return createLinearizeGenomicCoordinate(spec, input, locate);
        }
        case "sample":
            return createSample(spec, compile);
        case "aggregate":
            return createAggregate(spec, locate);
        case "bin":
            return createBin(spec, compile, locate);
        case "project":
            return createProject(spec, locate);
        case "flatten":
            return createFlatten(spec, locate);
        case "flattenSequence":
            return createFlattenSequence(spec, locate);
        case "flattenCigar":
            return createFlattenCigar(spec, locate);
        case "flattenCompressedExons":
            return createFlattenCompressedExons(spec, locate);
        case "flattenDelimited":
            return createFlattenDelimited(spec, locate);
        case "alignmentMismatches":
            return createAlignmentMismatches(spec, locate);
        case "regexExtract":
            return createRegexExtract(spec, locate);
        case "regexFold":
            return createRegexFold(spec);
        case "coverage":
            return createCoverage(spec, locate);
        case "categoricalCoverage":
            return createCategoricalCoverage(spec, locate);
        case "setIntersection":
            return createSetIntersection(spec, locate);
        case "dendrogram":
            return createDendrogram(spec, compile);
        case "displace1d":
            return createDisplace1D(spec, compile, locate);
        case "displace2d":
            return bindDisplace2D(spec, compile, view, refs, locate);
        case "pileup":
            return createPileup(spec, locate);
        case "measureText":
        case "truncateText": {
            const params =
                spec.type === "measureText"
                    ? resolveMeasureText(spec, view)
                    : spec;
            const font = requestFont(view.context.textMetrics, params);
            const measure = font.measureWidth.bind(font);
            return params.type === "measureText"
                ? createMeasureText(params, measure, compile, locate)
                : createTruncateText(params, measure, locate);
        }
        case "packLegendLabels":
            return createPackLegendLabels(spec, compile, locate);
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
                : createFilterScoredLabels(spec, input, locate);
        }
        case "stack":
            return createStack(spec, locate);
        case "window":
            return createWindow(spec, locate);
        case "joinaggregate":
            return createJoinAggregate(spec, locate);
        default:
            throw new Error(
                `Columnar transform "${spec.type}" is not bound yet.`
            );
    }
}

/**
 * Publish a new graph parameter only when the old window runs short of
 * padding or the zoom level has changed substantially.
 * @param {import("../spec/transform.js").DomainBufferParams} spec
 * @param {import("../view/view.js").default} view
 * @param {Map<string, ParamRef>} refs
 */
function bindDomainBuffer({ channel = "x", chrom, maxSpan }, view, refs) {
    const resolution = view.getScaleResolution(channel);
    if (!resolution || (channel !== "x" && channel !== "y")) {
        throw new Error("domainBuffer requires an x or y scale.");
    }
    const scale = resolution.getScale();
    const { zoom } = scale.props;
    if (scale.type !== "index" && scale.type !== "locus") {
        throw new Error("domainBuffer requires an index or locus scale.");
    }
    if (
        (scale.type === "index" && !resolution.isDomainDefinedExplicitly()) ||
        resolution.domainSources.some(({ domain }) => !Array.isArray(domain)) ||
        (typeof zoom === "object" && zoom.extent === "data")
    ) {
        throw new Error(
            "domainBuffer requires an independent scale domain and zoom extent. Set a fixed domain for index scales."
        );
    }

    const runtime = view.paramRuntime;
    if (chrom !== undefined) {
        if (scale.type !== "locus")
            throw new Error("domainBuffer with chrom requires a locus scale.");
        refs.set(
            offsetsInput,
            runtime.signal(
                offsetsInput,
                getLocusGenome(view, channel).cumulativeChromPositions
            )
        );
    }

    const domain = resolution.getDomainRef();
    const limit = isExprRef(maxSpan)
        ? runtime.createExpression(maxSpan)
        : undefined;
    /** @type {import("./columnar/transforms/domainBuffer.js").BufferWindow | null} */
    let previous = null;

    function updateWindow() {
        const cap = limit ? limit() : maxSpan;
        if (maxSpan !== undefined && (!Number.isFinite(cap) || cap < 0)) {
            throw new Error(
                "domainBuffer maxSpan must be finite and nonnegative."
            );
        }

        const [a, b] = /** @type {number[]} */ (domain.get());
        const lo = Math.min(a, b);
        const hi = Math.max(a, b);
        const span = hi - lo;
        if (
            !Number.isFinite(span) ||
            !span ||
            (maxSpan !== undefined && span > cap)
        ) {
            previous = null;
        } else if (
            !previous ||
            span < previous.span / 2 ||
            span > previous.span * 2 ||
            lo - previous.lo < span / 4 ||
            previous.hi - hi < span / 4
        ) {
            previous = { lo: lo - span, hi: hi + span, span };
        }
        return previous;
    }

    const dependencies = [domain, ...(limit?.dependencies ?? [])];
    refs.set(
        windowInput,
        runtime.computed(windowInput, dependencies, updateWindow)
    );
}

/**
 * Resolve typography in the transform's scope. Keep size expressions intact
 * so the operator can subscribe to their parameters.
 * @param {import("../spec/transform.js").MeasureTextParams} params
 * @param {import("../view/view.js").default} view
 */
function resolveMeasureText({ style, ...spec }, view) {
    const text =
        style === undefined
            ? undefined
            : getConfiguredMarkDefaults(view.getConfigScopes(), "text", style);
    return {
        ...spec,
        font: spec.font ?? text?.font,
        fontStyle: spec.fontStyle ?? text?.fontStyle,
        fontWeight: spec.fontWeight ?? text?.fontWeight,
        fontSize: spec.fontSize ?? text?.size,
    };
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
 * @param {import("./columnar/fields.js").LocateField} locate
 * @returns {import("./columnar/operator.js").Operator}
 */
function bindDisplace2D(spec, compile, view, refs, locate) {
    const input = "\0displaceViewport";
    const x = bindAxisGeometry(view, "x");
    const y = bindAxisGeometry(view, "y");
    const triangle = getResolvedTriangleDirection(view) !== undefined;
    refs.set(
        input,
        view.paramRuntime.computed("displacement viewport", [x, y], () => ({
            xScale: x.get().scale,
            yScale: y.get().scale,
            xAxisLength: x.get().axisLength,
            yAxisLength: y.get().axisLength,
            triangle,
        }))
    );

    const animator = view.context.animator;
    if (animator.transitionsEnabled === false)
        return createDisplace2D(spec, compile, input, undefined, locate);

    const frameInput = "\0displaceFrame";
    const frame = view.paramRuntime.signal("displacement frame", 0);
    refs.set(frameInput, frame);
    const operator = createDisplace2D(spec, compile, input, frameInput, locate);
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
 * @param {import("./columnar/fields.js").LocateField} locate
 */
function bindCoordinateLookup(spec, view, source, refs, locate) {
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
    if ([spec.fields ?? spec.key].flat().length === 2) {
        refs.set(
            assembly,
            view.paramRuntime.signal(
                assembly,
                getLocusGenome(view, channel).cumulativeChromPositions
            )
        );
    }
    return createCoordinateLookup(
        spec,
        {
            side: spec.type,
            coverageSide: "coverage",
            target,
            assembly,
            genomeSize: source.coverageGenomeSize,
        },
        locate
    );
}

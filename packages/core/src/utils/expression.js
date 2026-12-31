import { parseExpression, codegenExpression, functions } from "vega-expression";
import {
    isArray,
    isBoolean,
    isNumber,
    isObject,
    isRegExp,
    isString,
    inrange,
    lerp,
    span,
} from "vega-util";
import { format as d3format } from "d3-format";
import { tickStep } from "d3-array";
import bedColor from "../data/formats/bedColor.js";
import ascending from "./ascending.js";
import smoothstep from "./smoothstep.js";
import clamp from "./clamp.js";
import linearstep from "./linearstep.js";
import { annotateSpecError } from "./specError.js";
import generateBlockExpression, {
    mayBenefitFromReuse,
} from "./blockExpression.js";
import compileDatumAccessor from "./compileDatumAccessor.js";
import formatUnit from "./formatUnit.js";
import { hasGroupingGaps } from "../genome/indexGapMapping.js";
import {
    isSelectionActive,
    selectionValues,
    selectionContains,
    selectionBounds,
} from "../selection/selection.js";

/**
 * Some bits are adapted from https://github.com/vega/vega/blob/main/packages/vega-functions/src/codegen.js
 *
 * @param {unknown} value
 * @returns {any}
 */
function array(value) {
    return isArray(value) || ArrayBuffer.isView(value) ? value : null;
}

/**
 * @param {unknown} value
 * @returns {any}
 */
function sequence(value) {
    return array(value) || (isString(value) ? value : null);
}

/** @param {unknown} value */
function isNonEmpty(value) {
    return expressionFunctions.isValid(value) && value !== "";
}

const expressionFunctions = {
    selectionActive: isSelectionActive,
    selectionValues,
    selectionContains,
    selectionBounds,
    clamp,
    sign: Math.sign,
    tickStep,
    bedColor,
    format(/** @type {number} */ value, /** @type {string} */ format) {
        return d3format(format)(value);
    },
    formatUnit,
    compact(/** @type {unknown} */ seq) {
        return array(seq).filter(isNonEmpty);
    },
    unique(/** @type {unknown} */ seq) {
        const seen = new Set();
        return array(seq).filter((/** @type {unknown} */ value) => {
            if (seen.has(value)) return false;
            seen.add(value);
            return true;
        });
    },
    /**
     * Vega's expression docs list these as basic sequence helpers, but the
     * bundled `vega-expression` version does not currently include them in the
     * codegen whitelist. Implement them here so specs can rely on them.
     */
    join(/** @type {any} */ seq, /** @type {string} */ separator) {
        return array(seq).join(separator);
    },

    indexof(
        /** @type {any} */ seq,
        /** @type {any} */ value,
        /** @type {number | undefined} */ start
    ) {
        return sequence(seq).indexOf(value, start);
    },

    inrange,

    lastindexof(
        /** @type {any} */ seq,
        /** @type {any} */ value,
        /** @type {number | undefined} */ start
    ) {
        return sequence(seq).lastIndexOf(value, start);
    },

    reverse(/** @type {any} */ seq) {
        return isString(seq)
            ? Array.from(seq).reverse().join("")
            : array(seq).slice().reverse();
    },

    slice(
        /** @type {any} */ seq,
        /** @type {number} */ start,
        /** @type {number | undefined} */ end
    ) {
        return sequence(seq).slice(start, end);
    },
    /** @param {Map<any, any> | Set<any>} map @param {any} key */
    mapHasKey(map, key) {
        return map.has(key);
    },
    isArray,
    isBoolean,
    isDefined(/** @type {any} */ _) {
        return _ !== undefined;
    },
    isNumber,
    isObject,
    isRegExp,
    isString,
    isValid(/** @type {any} */ _) {
        return _ != null && _ === _;
    },
    lerp,
    linearstep,
    replace(
        /** @type {string} */ str,
        /** @type {RegExp} */ pattern,
        /** @type {string} */ replace
    ) {
        return String(str).replace(pattern, replace);
    },
    sort(/** @type {Array<any>} */ seq) {
        return array(seq).slice().sort(ascending);
    },
    /**
     * Returns the midpoint of an ordered extent, such as [min, max].
     * The helper uses the first and last elements and does not sort.
     */
    center(/** @type {Array<any>} */ seq) {
        const values = array(seq);
        return (values[0] + values[values.length - 1]) / 2;
    },
    span(/** @type {Array<any>} */ seq) {
        return span(seq);
    },
    smoothstep,
};

// Keep compiler-only helpers out of the expression function list.
const functionContext = {
    ...expressionFunctions,
    validOrUndefined(/** @type {unknown} */ value) {
        return expressionFunctions.isValid(value) ? value : undefined;
    },
};

/**
 * Finds scale helper calls and referenced parameters without binding the
 * expression to a parameter scope or scale resolution.
 *
 * @param {string} expr
 * @param {import("../types/embedApi.js").SpecLocation} [specLocation]
 * @returns {{ usesScaleHelper: boolean, globals: string[] }}
 */
export function analyzeExpression(expr, specLocation) {
    let usesScaleHelper = false;
    try {
        const generate = createExpressionCodegen((visit, _kind, args) => {
            usesScaleHelper = true;
            // Collect globals from the arguments. Vega still needs valid source
            // for the helper call even though analysis discards it.
            args.forEach(visit);
            return "0";
        });
        const { globals } = generate(parseExpression(expr));
        return { usesScaleHelper, globals };
    } catch (error) {
        throw invalidExpression(expr, error, specLocation);
    }
}

/**
 * @param {string} expr
 * @param {Error} cause
 * @param {import("../types/embedApi.js").SpecLocation} [location]
 */
function invalidExpression(expr, cause, location) {
    return annotateSpecError(
        new Error(`Invalid expression: ${expr}, ${cause.message}`, { cause }),
        location
    );
}

/**
 * @param {(visit: (node: any) => string, kind: ScaleHelperKind, args: any[]) => string} scaleCall
 */
function createExpressionCodegen(scaleCall) {
    return codegenExpression({
        allowed: ["datum", "undefined"],
        globalvar: "globalObject",
        fieldvar: "datum",
        functions: (visit) => {
            const fn = /** @type {any} */ (functions(visit));
            for (const name in expressionFunctions) {
                fn[name] = `this.${name}`;
            }

            // Visit every argument for dependencies. Native ?? short-circuits
            // at runtime after invalid values have been mapped to undefined.
            fn.coalesce = (/** @type {any[]} */ args) => {
                if (!args.length) return "undefined";
                const values = args.map(
                    (arg) => `this.validOrUndefined(${visit(arg)})`
                );
                return `(${values.join(" ?? ")})`;
            };

            // A scale helper binds to its resolution at compile time.
            for (const kind of /** @type {const} */ ([
                "scale",
                "scaleLabel",
                "invert",
                "domain",
                "range",
                "bandwidth",
                "bandstep",
                "linearize",
                "zoomLevel",
            ])) {
                fn[kind] = (/** @type {any[]} */ args) =>
                    scaleCall(visit, kind, args);
            }

            fn.unitsPerPixel = (/** @type {any[]} */ args) => {
                const channel = getLiteralString(args[0]);
                if (args.length !== 1 || (channel !== "x" && channel !== "y")) {
                    throw new Error(
                        'Expected unitsPerPixel("x") or unitsPerPixel("y").'
                    );
                }

                const size = channel === "x" ? "width" : "height";
                const expr = `abs(span(domain('${channel}'))) / max(${size}, 1)`;
                return visit(parseExpression(expr));
            };
            return fn;
        },
    });
}

/**
 * @typedef {{formula: unknown[] | Float64Array, filter: Uint32Array}} BlockExpressionOutput
 */

/**
 * @template {keyof BlockExpressionOutput} K
 * @typedef {(globals: Record<string, unknown>, length: number, selection: Uint32Array | undefined) => BlockExpressionOutput[K]} BlockExpressionEvaluator
 */

/**
 * @typedef { object } ExpressionProps
 * @prop { string[] } fields
 * @prop {ReadonlySet<string> | "*"} datumRoots Literal root columns. An empty set needs no row. "*" may read any column.
 * @prop { string[] } globals
 * @prop { string } code
 * @prop {(globalObject: Record<string, any>) => (datum?: import("../data/dataReadout.js").Datum) => any} [createEvaluator] Creates an evaluator over the already compiled expression using an alternate globals object.
 * @prop {<K extends keyof BlockExpressionOutput>(kind: K, loopExpr?: string) => BlockExpressionEvaluator<K>} [createBlockEvaluator] Compiles a Formula or Filter loop. A variant may change column reads while keeping the original globals, scale bindings and diagnostics.
 * @prop { import("../paramRuntime/types.js").ParamRef<any>[] } [scaleDependencies]
 * @prop {Map<ScaleHelperKind, Set<import("../scales/scaleResolution.js").default>>} scaleBindings
 *
 * @typedef { ((datum?: import("../data/dataReadout.js").Datum) => any) & ExpressionProps } ExpressionFunction
 *
 * @typedef {object} ExpressionCompileContext
 * @prop {(channel: string) => import("../scales/scaleResolution.js").default | undefined} [resolveScaleResolution]
 * @prop {import("../types/embedApi.js").SpecLocation} [specLocation]
 * @prop {string} [diagnosticSource] Authored source when compiling a lowered expression.
 *
 * @typedef {"scale" | "scaleLabel" | "invert" | "domain" | "range" | "bandwidth" | "bandstep" | "linearize" | "zoomLevel"} ScaleHelperKind
 */

/**
 * @param {(node: any) => string} codegen
 * @param {ScaleHelperKind} kind
 * @param {any[]} args
 * @param {(channel: string) => string | undefined} bindScale
 * @returns {string}
 */
function buildScaleHelperCall(codegen, kind, args, bindScale) {
    if (kind === "zoomLevel" && args.length === 0) {
        const calls = [];
        for (const channel of ["x", "y"]) {
            const callee = bindScale(channel);
            if (callee) calls.push(callee + "()");
        }
        return `Math.sqrt(${calls.join("*") || "1"})`;
    }

    if (args.length === 0) {
        throw new Error(
            `Scale helper "${kind}" requires a literal channel name.`
        );
    }

    if (
        (kind === "scale" ||
            kind === "scaleLabel" ||
            kind === "invert" ||
            kind === "linearize") &&
        args.length < 2
    ) {
        throw new Error(
            `Scale helper "${kind}" requires a channel name and a value.`
        );
    }

    if (kind === "zoomLevel" && args.length > 1) {
        throw new Error(
            'Scale helper "zoomLevel" accepts zero arguments or one literal channel name.'
        );
    }

    if (kind === "bandstep" && args.length > 2) {
        throw new Error(
            'Scale helper "bandstep" accepts a channel and an optional pixel extent.'
        );
    }

    const channel = getLiteralString(args[0]);
    if (!channel) {
        throw new Error(
            `Scale helper "${kind}" requires a literal channel name.`
        );
    }

    const callee = bindScale(channel);
    if (!callee) {
        throw new Error(
            `Unknown scale channel "${channel}" in expression helper "${kind}".`
        );
    }

    const generatedArgs = args.slice(1).map(codegen).join(",");
    return `${callee}(${generatedArgs})`;
}

/**
 * @param {any} node
 * @returns {string | undefined}
 */
function getLiteralString(node) {
    return node?.type === "Literal" && typeof node.value === "string"
        ? node.value
        : undefined;
}

/**
 * @param {ScaleHelperKind} kind
 * @param {import("../scales/scaleResolution.js").default} resolution
 * @returns {(...args: any[]) => any}
 */
function createScaleHelperFunction(kind, resolution) {
    /** @type {(fn: () => any) => any} */
    const run = (fn) => runWithActiveScaleResolution(resolution, kind, fn);

    if (kind === "domain") {
        // `vega-scale` returns a fresh array here. That is fine for
        // batch-invariant expressions, but callers should avoid using it in a
        // per-datum hot path unless they really need the full extent array.
        return () => run(() => resolution.getDomain());
    }
    if (kind === "range") {
        // Same allocation caveat as `domain()`: the underlying scale getter
        // returns a copied array, so repeated per-row calls will allocate.
        return () => run(() => resolution.getScale().range());
    }
    if (kind === "bandwidth") {
        return () =>
            run(() => {
                const scale = /** @type {{ bandwidth?: () => number }} */ (
                    resolution.getScale()
                );
                if (typeof scale.bandwidth != "function") {
                    throw new Error(
                        `Scale channel "${resolution.channel}" does not support bandwidth().`
                    );
                }
                return scale.bandwidth();
            });
    }
    if (kind === "bandstep") {
        return (extent) =>
            run(() => {
                const scale =
                    /** @type {import("../genome/scaleIndex.js").ScaleIndex & { type: string, props?: import("../spec/scale.js").Scale }} */ (
                        resolution.getScale()
                    );
                if (typeof scale.step !== "function") {
                    throw new Error(
                        `Scale channel "${resolution.channel}" does not support bandstep().`
                    );
                }
                if (
                    extent !== undefined &&
                    (!Number.isFinite(extent) || extent < 0)
                ) {
                    throw new Error(
                        "bandstep() extent must be finite and nonnegative."
                    );
                }
                if (hasGroupingGaps(scale.props) && extent === undefined) {
                    throw new Error(
                        "bandstep() requires a pixel extent for a scale with grouping gaps."
                    );
                }
                // Before arrangement, a zero-sized placement has no pixel displacement.
                if (extent === 0) return 0;
                const step = scale.gapMapping?.(extent)?.step ?? scale.step();
                const range = scale.range();
                return (
                    Math.sign(range[range.length - 1] - range[0]) *
                    Math.abs(step)
                );
            });
    }
    if (kind === "scaleLabel") {
        return (value) => resolution.labels?.get(value) ?? value;
    }
    if (kind === "scale") {
        return (value) => run(() => resolution.getScale()(value));
    }
    if (kind === "invert") {
        return (value) =>
            run(() => /** @type {any} */ (resolution.getScale()).invert(value));
    }
    if (kind === "linearize") {
        return (value) =>
            run(() =>
                value == null
                    ? null
                    : typeof resolution.fromComplex === "function"
                      ? resolution.fromComplex(value)
                      : value
            );
    }
    if (kind === "zoomLevel") {
        return () => run(() => resolution.getZoomLevel());
    }
    throw new Error("Unknown scale helper: " + kind);
}

/** @type {WeakSet<object>} */
const activeScaleHelperResolutions = new WeakSet();

/**
 * @template T
 * @param {import("../scales/scaleResolution.js").default} resolution
 * @param {ScaleHelperKind} kind
 * @param {() => T} fn
 * @returns {T}
 */
function runWithActiveScaleResolution(resolution, kind, fn) {
    if (activeScaleHelperResolutions.has(resolution)) {
        throw new Error(
            `Scale helper cycle detected while evaluating ${kind}("${resolution.channel}").`
        );
    }

    activeScaleHelperResolutions.add(resolution);
    try {
        return fn();
    } finally {
        activeScaleHelperResolutions.delete(resolution);
    }
}

/**
 * @param {ScaleHelperKind} kind
 * @param {import("../scales/scaleResolution.js").default} resolution
 * @returns {import("../paramRuntime/types.js").ParamRef<any>}
 */
function createScaleDependency(kind, resolution) {
    if (kind === "domain") return resolution.getDomainRef();
    if (kind === "linearize" || kind === "scaleLabel")
        return resolution.getConfigurationRef();
    if (kind === "zoomLevel") return resolution.getZoomLevelRef();
    return resolution.getMappingRef();
}

/**
 * Compile the expression with its original helper context. A dense Formula
 * can store its numeric prefix directly and reuse it if a mixed value appears.
 * @template {keyof BlockExpressionOutput} K
 * @param {{code: string, declarations?: string}} expression
 * @param {string} errorPrefix Quoted JavaScript source.
 * @param {K} kind
 * @returns {BlockExpressionEvaluator<K>}
 */
function compileBlockLoop({ code, declarations = "" }, errorPrefix, kind) {
    if (kind !== "formula" && kind !== "filter") {
        throw new Error("Unknown block expression kind: " + kind);
    }
    const body =
        kind === "formula"
            ? `
            if (selection || !length) {
                const output = new Array(length);
                if (selection) {
                    for (const datum of selection) output[datum] = (${code});
                }
                return output;
            }
            let datum = 0;
            let value = (${code});
            const numbers = typeof value === "number"
                ? new Float64Array(length)
                : undefined;
            if (numbers) {
                numbers[0] = value;
                for (datum = 1; datum < length; datum++) {
                    value = (${code});
                    if (typeof value !== "number") break;
                    numbers[datum] = value;
                }
                if (datum === length) return numbers;
            }
            const output = new Array(length);
            if (numbers) {
                for (let i = 0; i < datum; i++) output[i] = numbers[i];
            }
            output[datum++] = value;
            for (; datum < length; datum++) output[datum] = (${code});
            return output;
        `
            : `
            const output = new Uint32Array(selection?.length ?? length);
            let size = 0;
            if (selection) {
                for (const datum of selection) {
                    if ((${code})) output[size++] = datum;
                }
            } else {
                for (let datum = 0; datum < length; datum++) {
                    if ((${code})) output[size++] = datum;
                }
            }
            return size === output.length ? output : output.subarray(0, size);
        `;
    return Function(
        "globalObject",
        "length",
        "selection",
        `"use strict";
        try {
            ${declarations}
            ${body}
        } catch (cause) {
            throw new Error(${errorPrefix} + cause.message, { cause });
        }`
    ).bind(functionContext);
}

/**
 * @param {string} expr
 * @param {Record<string, any>} globalObject
 * @param {ExpressionCompileContext} context
 *
 * @returns {ExpressionFunction}
 */
export default function createFunction(expr, globalObject = {}, context = {}) {
    const source = context.diagnosticSource ?? expr;
    try {
        /** @type {Map<string, string>} */
        const scaleCallees = new Map();
        /** @type {Set<import("../paramRuntime/types.js").ParamRef<any>>} */
        const scaleDependencies = new Set();
        /** @type {ExpressionProps["scaleBindings"]} */
        const scaleBindings = new Map();

        const generate = createExpressionCodegen((visit, kind, args) => {
            // Even a zero-argument zoomLevel() with no axes uses the helper.
            if (!scaleBindings.has(kind)) scaleBindings.set(kind, new Set());

            return buildScaleHelperCall(visit, kind, args, (channel) => {
                const resolution = context.resolveScaleResolution?.(channel);
                if (!resolution) return undefined;

                const key = kind + ":" + channel;
                const cached = scaleCallees.get(key);
                if (cached) return cached;

                scaleDependencies.add(createScaleDependency(kind, resolution));
                scaleBindings.get(kind).add(resolution);
                const codeName = "__scale_helper_" + (scaleCallees.size + 1);
                globalObject[codeName] = createScaleHelperFunction(
                    kind,
                    resolution
                );
                const callee = `globalObject["${codeName}"]`;
                scaleCallees.set(key, callee);
                return callee;
            });
        });

        const parsed = /** @type {ReturnType<typeof parseExpression> & {
            visit: (visitor: (node: import("estree").Node) => void) => void
        }} */ (parseExpression(expr));
        /** @type {Set<string>} */
        const datumFields = new Set();
        // Vega visits parents first. Distinguish references to the whole
        // datum from static member bases and names such as selected.datum.
        const staticIdentifiers = new Set();
        let wholeDatum = false;
        let optimizeBlock = false;
        parsed.visit((node) => {
            if (node.type === "CallExpression")
                optimizeBlock ||= mayBenefitFromReuse(node);
            if (
                node.type === "Identifier" &&
                node.name === "datum" &&
                !staticIdentifiers.has(node)
            )
                wholeDatum = true;
            if (node.type === "Property" && !node.computed)
                staticIdentifiers.add(node.key);
            if (node.type !== "MemberExpression") return;

            const { object, property, computed } = node;
            if (!computed) staticIdentifiers.add(property);
            if (object.type !== "Identifier" || object.name !== "datum") return;
            if (!computed && property.type === "Identifier") {
                datumFields.add(property.name);
            } else if (
                computed &&
                property.type === "Literal" &&
                (typeof property.value === "string" ||
                    typeof property.value === "number")
            ) {
                datumFields.add(String(property.value));
            } else {
                return; // A dynamic key leaves the datum reference opaque.
            }
            staticIdentifiers.add(object);
        });
        const generatedCode = generate(parsed);
        const errorPrefix = JSON.stringify(
            `Error evaluating expression: ${source}, `
        );

        const createEvaluator = compileDatumAccessor(
            `try {
                return (${generatedCode.code});
            } catch (cause) {
                throw new Error(${errorPrefix} + cause.message, { cause });
            }`,
            datumFields,
            context.specLocation,
            functionContext
        );

        const exprFunction = /** @type {ExpressionFunction} */ (
            createEvaluator(globalObject)
        );
        // Reuse the compiled function so consumers can supply optimized global
        // storage without paying another parse/code-generation cost.
        exprFunction.createEvaluator = createEvaluator;
        if (datumFields.size === 0) {
            exprFunction.createBlockEvaluator = (kind, loopExpr = expr) => {
                if (!optimizeBlock && loopExpr === expr)
                    return compileBlockLoop(generatedCode, errorPrefix, kind);

                const createGenerator = () =>
                    createExpressionCodegen((visit, helper, args) =>
                        buildScaleHelperCall(visit, helper, args, (channel) =>
                            scaleCallees.get(helper + ":" + channel)
                        )
                    );
                return compileBlockLoop(
                    generateBlockExpression(loopExpr, createGenerator),
                    errorPrefix,
                    kind
                );
            };
        }
        exprFunction.fields = generatedCode.fields;
        exprFunction.datumRoots = wholeDatum ? "*" : datumFields;
        exprFunction.globals = generatedCode.globals;
        exprFunction.code = generatedCode.code;
        // Reactive bookkeeping lives outside the generated expression body.
        // The expression runtime subscribes to these refs and invalidates the
        // compiled expression when the referenced scale changes.
        exprFunction.scaleBindings = scaleBindings;
        exprFunction.scaleDependencies = Array.from(scaleDependencies);

        return exprFunction;
    } catch (e) {
        throw invalidExpression(source, e, context.specLocation);
    }
}

const eventFilterCg = codegenExpression({
    forbidden: [],
    allowed: ["event"],
    globalvar: "globalObject",
});

/**
 * @param {string} expr
 * @param {import("../types/embedApi.js").SpecLocation} [location]
 * @returns {(event: UIEvent | import("./interactionEvent.js").WheelLikeEvent) => boolean}
 */
export function createEventFilterFunction(expr, location) {
    try {
        const parsed = parseExpression(expr);
        const generatedCode = eventFilterCg(parsed);

        const fn = Function(
            "event",
            "globalObject",
            `"use strict";
            try {
                return !!(${generatedCode.code});
            } catch (e) {
                throw new Error("Error evaluating expression: " + ${JSON.stringify(
                    expr
                )} + ", " + e.message, e);
            }`
        );

        return /** @type {(event: UIEvent | import("./interactionEvent.js").WheelLikeEvent) => boolean} */ (
            /** @type {any} */ (fn)
        );
    } catch (e) {
        throw invalidExpression(expr, e, location);
    }
}

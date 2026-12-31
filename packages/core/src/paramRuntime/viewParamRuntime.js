import { getSpecLocation } from "../utils/specOrigin.js";
import { annotateSpecError } from "../utils/specError.js";
import ParamRuntime from "./paramRuntime.js";
import IntervalSelectionState from "../selection/intervalSelectionState.js";
import FlowOutput from "../data/flowOutput.js";
import { makeLerpSmoother } from "../utils/animator.js";
import {
    getDefaultParamValue,
    hasPlotSelectionInput,
    isSelectionParameter,
    validateParameterName,
} from "./paramUtils.js";
import { isExprRef } from "./exprRef.js";
import {
    asSelectionConfig,
    isGradientSelectionChannel,
} from "../selection/selection.js";

export {
    activateExprRefProps,
    getDefaultParamValue,
    isExprRef,
    isRulerParameter,
    isSelectionParameter,
    isVariableParameter,
    makeConstantExprRef,
    validateParameterName,
    withoutExprRef,
} from "./paramUtils.js";

/**
 * @typedef {object} ViewParamRuntimeDebugState
 * @prop {string} scopeId
 * @prop {boolean} disposed
 * @prop {ViewParamDebugState[]} params
 */

/**
 * @typedef {object} ViewParamDebugState
 * @prop {string} name
 * @prop {"auto" | "base" | "derived" | "selection" | "ruler" | "push"} kind
 * @prop {any} value
 * @prop {boolean} writable
 * @prop {boolean} configured
 * @prop {import("../spec/parameter.js").Parameter | undefined} config
 * @prop {any} [target]
 */

/**
 * A class that manages parameters and expressions.
 * Supports nesting and scoped parameters through a shared runtime graph.
 * The architecture follows signal-graph ideas (explicit dependencies, batched
 * propagation, deterministic scheduling) while keeping GenomeSpy-specific
 * parameter and expression semantics.
 *
 * @typedef {import("./types.js").ExprRefFunction} ExprRefFunction
 */
export default class ViewParamRuntime {
    /**
     * @typedef {import("../spec/parameter.js").Parameter} Parameter
     * @typedef {(value: any) => void} ParameterSetter
     * @typedef {object} TransitionState
     * @prop {number} target
     * @prop {((target: { value: number }) => void) & { stop: () => void, snap: (target: { value: number }) => void }} smoother
     * @prop {() => void} dispose
     *
     * @typedef {object} DebounceState
     * @prop {any} target
     * @prop {ReturnType<typeof setTimeout> | undefined} timeout
     *
     * @typedef {object} SetValueOptions
     * @prop {boolean} [animate=true]
     * @prop {object} [intervalGesture] Internal originating interaction host.
     *
     * @typedef {object} WatchExpressionOptions
     * @prop {boolean} [scopeOwned=true]
     *      Whether the subscription lifecycle is owned by this runtime scope.
     *      When true, the listener is unsubscribed automatically during
     *      `dispose()` via scope disposal. Set to false when another owner
     *      (for example a `View` disposer registry) controls teardown.
     * @prop {(disposer: () => void) => void} [registerDisposer]
     *      Optional external disposer registration hook. When provided, the
     *      unsubscribe callback is passed to this hook in addition to any
     *      scope-owned registration.
     */

    /** @type {ParamRuntime} */
    #runtime;

    /** @type {string} */
    #scopeId;

    /** @type {Map<string, (value: any, options?: SetValueOptions) => void>} */
    #allocatedSetters = new Map();

    /** @type {Map<string, FlowOutput>} */
    #outputs = new Map();

    #outputDeclarationsOpen = true;

    /** @type {Map<string, Set<ViewParamRuntime>>} */
    #pushSources = new Map();

    /** @type {Map<string, import("./types.js").ParamRef<any>>} */
    #localRefs = new Map();

    /** @type {Map<string, Parameter>} */
    #paramConfigs = new Map();

    /** @type {Set<string>} */
    #lazyExpressionNames = new Set();

    /** @type {Map<string, Set<import("../types/interactionApi.d.ts").IntervalSelectionControllerApi>>} */
    #selectionControllers = new Map();

    /** @type {Map<string, IntervalSelectionState>} */
    #intervalStates = new Map();

    /** @type {import("../view/view.js").default | undefined} */
    #selectionSource;

    /** @type {Map<string, Set<{kind: "single" | "multi" | "categories" | "interval", toggle: boolean | undefined, components: string[], source: import("../view/view.js").default | undefined}>>} */
    #selectionDeclarations = new Map();

    /** @type {Map<string, TransitionState>} */
    #transitionStates = new Map();

    /** @type {Map<string, DebounceState>} */
    #debounceStates = new Map();

    /** @type {() => ViewParamRuntime} */
    #parentFinder;

    /** @type {(channel: string) => import("../scales/scaleResolution.js").default | undefined} */
    #scaleResolutionResolver;

    /** @type {import("../utils/animator.js").default | undefined} */
    #animator;

    /**
     * True when transitioned and debounced targets should publish immediately.
     * View-owned runtimes start in this mode because upstream scale/config
     * finalization may correct expression values that were first evaluated
     * against placeholder scale state.
     *
     * Standalone runtimes default to false because they do not have a separate
     * view preparation phase.
     *
     * @type {boolean}
     */
    #settleTemporalUpdatesImmediately;

    /** @type {((fragment: object) => string | undefined) | undefined} */
    #getSpecOrigin;

    #disposed = false;

    /**
     * @param {() => ViewParamRuntime} [parentFinder]
     * @param {(channel: import("../spec/channel.js").ChannelWithScale) => import("../scales/scaleResolution.js").default | undefined} [scaleResolutionResolver]
     *      Optional resolver for scale channels in this runtime's view scope.
     *      N.B. The function must always return the same resolution for the
     *      same channel in the same view hierarchy.
     * @param {import("../utils/animator.js").default} [animator]
     * @param {{ settleTemporalUpdatesImmediately?: boolean, onError?: (error: unknown) => void, getSpecOrigin?: (fragment: object) => string | undefined }} [options]
     */
    constructor(parentFinder, scaleResolutionResolver, animator, options = {}) {
        this.#parentFinder = parentFinder ?? (() => undefined);
        this.#scaleResolutionResolver =
            scaleResolutionResolver ?? (() => undefined);
        this.#animator = animator;
        this.#getSpecOrigin = options.getSpecOrigin;
        this.#settleTemporalUpdatesImmediately =
            options.settleTemporalUpdatesImmediately ?? false;

        const parent = this.#parentFinder();
        if (parent) {
            this.#runtime = parent.#runtime;
            this.#scopeId = this.#runtime.createScope(parent.#scopeId);
        } else {
            this.#runtime = new ParamRuntime({ onError: options.onError });
            this.#scopeId = this.#runtime.createScope();
        }
    }

    /** @param {import("../view/view.js").default} view */
    setSelectionSource(view) {
        this.#selectionSource = view;
    }

    get ownerView() {
        return this.#selectionSource;
    }

    /**
     * Returns the capability of the visible value slot, including compatible
     * selection declarations that push values into that slot from descendants.
     *
     * @param {string} name
     */
    findSelectionCapability(name) {
        const owner = this.findRuntimeForParam(name);
        const declarations = owner && owner.#selectionDeclarations.get(name);
        if (!declarations?.size) {
            return undefined;
        }

        const capabilities = Array.from(declarations, (declaration) => ({
            type: declaration.kind,
            components: declaration.components.map((component) => ({
                component,
                type:
                    declaration.kind === "interval"
                        ? declaration.source?.getScaleResolution(
                              /** @type {import("../spec/parameter.js").IntervalSelectionChannel} */ (
                                  component
                              )
                          )?.type
                        : undefined,
            })),
            location: declaration.source?.name ?? name,
            source: declarations.size === 1 ? declaration.source : undefined,
        }));
        const first = capabilities[0];
        const signature = JSON.stringify(first.components);
        const conflict = capabilities.find(
            ({ components }) => JSON.stringify(components) !== signature
        );
        if (conflict) {
            throw new Error(
                `Conflicting selection declarations for "${name}" in "${first.location}" and "${conflict.location}".`
            );
        }
        return first;
    }

    /** @param {Parameter} param */
    #registerSelectionCapability(param) {
        if (!("select" in param)) {
            return;
        }
        const select = asSelectionConfig(param.select);
        /** @type {"single" | "multi" | "categories" | "interval"} */
        const kind =
            select.type === "interval"
                ? "interval"
                : select.encodings
                  ? "categories"
                  : select.toggle
                    ? "multi"
                    : "single";
        const components = select.encodings
            ? Array.from(new Set(select.encodings)).sort()
            : [];
        const owner =
            param.push === "outer"
                ? this.findRuntimeForParam(param.name)
                : this;
        const declaration = {
            kind,
            toggle: select.type === "point" ? !!select.toggle : undefined,
            components,
            source: this.#selectionSource,
        };
        const declarations =
            owner.#selectionDeclarations.get(param.name) ?? new Set();
        const existing = declarations.values().next().value;
        if (
            existing &&
            (existing.kind !== kind ||
                existing.toggle !== declaration.toggle ||
                JSON.stringify(existing.components) !==
                    JSON.stringify(components))
        ) {
            throw new Error(
                `Conflicting selection declarations for "${param.name}" in "${existing.source?.name ?? param.name}" and "${this.#selectionSource?.name ?? param.name}".`
            );
        }
        declarations.add(declaration);
        owner.#selectionDeclarations.set(param.name, declarations);
        this.#runtime.addScopeDisposer(this.#scopeId, () => {
            declarations.delete(declaration);
        });
    }

    /** @param {object} [source] */
    #expressionOptions(source) {
        return {
            resolveScaleResolution: this.#scaleResolutionResolver,
            specLocation: this.getSpecLocation(source, ["expr"]),
        };
    }

    /**
     * Reserves a producer-owned, read-only parameter in this lexical scope.
     *
     * @param {string} name
     */
    registerOutput(name) {
        this.registerParam({ name });
        return this.#claimOutput(name);
    }

    /**
     * Only the source gets the setter. Its input participates in ordinary
     * parameter propagation before the columnar graph settles.
     * @template T
     * @param {string} name
     * @param {T} value
     * @returns {(value: T) => void}
     */
    registerSourceParam(name, value) {
        const set = this.registerParam({ name, value, persist: false });
        this.#allocatedSetters.delete(name);
        return set;
    }

    /** @param {string} name */
    #claimOutput(name) {
        const existing = this.#outputs.get(name);
        if (existing) return existing;

        if (!this.#outputDeclarationsOpen) {
            throw new Error(
                'Cannot add a transform output to configured ancestor parameter "' +
                    name +
                    '". Create its owner and producer together.'
            );
        }
        const config = this.#paramConfigs.get(name);
        if (
            !config ||
            Object.keys(config).some(
                (key) => key !== "name" && key !== "description"
            ) ||
            this.#pushSources.get(name)?.size
        ) {
            throw new Error(
                'Transform output target "' +
                    name +
                    '" must be a bare parameter with no other writers.'
            );
        }

        const ref =
            /** @type {import("./types.js").WritableParamRef<readonly import("../spec/channel.js").Scalar[]>} */ (
                this.#localRefs.get(name)
            );
        const output = new FlowOutput(ref);
        output.owner = this.#selectionSource;
        this.#allocatedSetters.delete(name);
        this.#outputs.set(name, output);
        this.#paramConfigs.set(name, { ...config, persist: false });
        ref.set(Object.freeze([]));
        this.#runtime.flushNow();
        return output;
    }

    /** Fix output ownership once a composition's descendants have been constructed. */
    finalizeOutputDeclarations() {
        this.#outputDeclarationsOpen = false;
    }

    /** @param {string} name */
    getOutput(name) {
        const output = this.#outputs.get(name);
        if (!output)
            throw new Error('Output parameter "' + name + '" is not declared.');
        return output;
    }

    /** @param {import("../spec/transform.js").TransformOutput} target */
    resolveOutput(target) {
        if (typeof target === "string") return this.getOutput(target);
        if (target.push !== "outer") {
            throw new Error('Transform output pushing requires push: "outer".');
        }
        const ancestor = this.#parentFinder()?.findRuntimeForParam(target.name);
        if (!ancestor) {
            throw new Error(
                'Output parameter "' +
                    target.name +
                    '" not found in outer scope.'
            );
        }
        return ancestor.#claimOutput(target.name);
    }

    get outputs() {
        return this.#outputs.values();
    }

    /** @param {string} name */
    isWritable(name) {
        return this.#allocatedSetters.has(name);
    }

    /**
     * Registers a parameter once per scope. Writable declarations return a setter;
     * derived expressions return a setter that throws. Expressions may bind lazily.
     * @param {Parameter} param
     * @param {{ defer?: boolean }} [options]
     * @returns {ParameterSetter}
     */
    registerParam(param, options = {}) {
        const name = param.name;
        try {
            validateParameterName(name);
        } catch (error) {
            throw annotateSpecError(
                error,
                this.getSpecLocation(param, ["name"])
            );
        }

        if (
            this.#paramConfigs.has(name) ||
            this.#lazyExpressionNames.has(name)
        ) {
            throw annotateSpecError(
                new Error(
                    'Parameter "' + name + '" already registered in this scope.'
                ),
                this.getSpecLocation(param, ["name"])
            );
        }

        validateParameterShape(param);

        if (options.defer) {
            if (!("expr" in param)) {
                throw new Error("Only expression parameters can be deferred.");
            }
            this.#runtime.registerInitializer(this.#scopeId, name, () => {
                this.#registerParamValue(param);
            });
            this.#paramConfigs.set(name, param);
            return () => {
                throw new Error('Cannot set derived parameter "' + name + '".');
            };
        }

        return this.#registerParamValue(param);
    }

    /**
     * Reserves an internal read-only expression parameter and binds it only
     * when name resolution first consumes it.
     *
     * @param {string} name
     * @param {string} expr
     * @param {() => void} [onMaterialize]
     */
    registerLazyExpression(name, expr, onMaterialize) {
        this.#runtime.registerInitializer(this.#scopeId, name, () => {
            onMaterialize?.();
            const ref = this.#runtime.registerDerived(
                this.#scopeId,
                name,
                expr,
                this.#expressionOptions()
            );
            this.#localRefs.set(name, ref);
        });
        this.#lazyExpressionNames.add(name);
    }

    /** Named read-only producer for generated chrome; materialized with its consumers.
     * @template T
     * @param {string} name
     * @param {() => import("./types.js").ParamRef<any>[]} dependencies
     * @param {() => T} evaluate
     */
    registerComputed(name, dependencies, evaluate) {
        this.#runtime.registerInitializer(this.#scopeId, name, () => {
            this.#localRefs.set(
                name,
                this.#runtime.registerComputed(
                    this.#scopeId,
                    name,
                    dependencies(),
                    evaluate
                )
            );
        });
        this.#lazyExpressionNames.add(name);
    }

    /**
     * Registers a read-only expression evaluated in another view's scope.
     * Generated views use this to preserve the declaration scope of styling.
     * Binding is deferred until first use so scale-dependent params are ready.
     * The derived value and subscriptions are disposed with this runtime.
     *
     * @param {string} name
     * @param {string} expr
     * @param {ViewParamRuntime} source
     */
    registerScopedExpression(name, expr, source) {
        if (this.#runtime !== source.#runtime) {
            throw new Error(
                "Scoped expressions must share a parameter runtime."
            );
        }
        if (this.#paramConfigs.has(name)) {
            throw new Error(
                'Parameter "' + name + '" already registered in this scope.'
            );
        }
        this.#runtime.registerInitializer(this.#scopeId, name, () => {
            const ref = this.#runtime.registerDerived(
                this.#scopeId,
                name,
                expr,
                {
                    expressionScope: source.#scopeId,
                    ...source.#expressionOptions(),
                }
            );
            this.#localRefs.set(name, ref);
        });
        this.#paramConfigs.set(name, { name, expr });
    }

    /**
     * @param {Parameter} param
     * @returns {ParameterSetter}
     */
    #registerParamValue(param) {
        const name = param.name;

        /** @type {ParameterSetter} */
        let setter;
        let defaultValue;

        if (param.push == "outer") {
            const outerRuntime = this.findRuntimeForParam(name);
            if (!outerRuntime) {
                throw annotateSpecError(
                    new Error(`Parameter "${name}" not found in outer scope!`),
                    this.getSpecLocation(param, ["name"])
                );
            }

            const outerProps = outerRuntime.paramConfigs.get(name);
            if (!outerProps) {
                throw new Error(
                    `Outer parameter "${name}" exists as a value but has no registered config.`
                );
            }
            if (
                "expr" in outerProps ||
                ("select" in outerProps && !("select" in param)) ||
                "ruler" in outerProps ||
                !outerRuntime.isWritable(name)
            ) {
                throw new Error(
                    `The outer parameter "${name}" must not have expr, select, or ruler properties!`
                );
            }
            setter = (
                /** @type {any} */
                value,
                /** @type {SetValueOptions} */ options = {}
            ) => {
                outerRuntime.setValue(name, value, options);
            };
            this.#allocatedSetters.set(name, setter);
            const sources = outerRuntime.#pushSources.get(name) ?? new Set();
            sources.add(this);
            outerRuntime.#pushSources.set(name, sources);
            this.#runtime.addScopeDisposer(this.#scopeId, () => {
                sources.delete(this);
            });
            if ("ruler" in param) {
                defaultValue = getDefaultParamValue(param, this);
                setter(defaultValue);
            }
        } else if ("value" in param) {
            defaultValue = getDefaultParamValue(param, this);
            if ("transition" in param) {
                setter = this.#registerTransitionedBaseSetter(
                    name,
                    defaultValue,
                    param.transition
                );
            } else {
                setter = this.allocateSetter(name, defaultValue);
            }
        } else if (isExprRef(param)) {
            if ("transition" in param) {
                this.#registerTransitionedExpression(
                    name,
                    param,
                    param.transition
                );
            } else if ("debounce" in param) {
                this.#registerDebouncedExpression(name, param, param.debounce);
            } else {
                const ref = this.#runtime.registerDerived(
                    this.#scopeId,
                    name,
                    param.expr,
                    this.#expressionOptions(param)
                );
                this.#localRefs.set(name, ref);
            }
            setter = () => {
                throw new Error('Cannot set derived parameter "' + name + '".');
            };
        } else {
            defaultValue = getDefaultParamValue(param, this);
            setter = this.allocateSetter(name, defaultValue);
        }

        if ("select" in param) {
            if (param.push === "outer") {
                const current = this.findValue(name);
                // Compatible aliases join existing membership, including initial values.
                if (
                    current &&
                    ["single", "multi", "categories", "interval"].includes(
                        current.type
                    )
                ) {
                    defaultValue = current;
                }
            }
            defaultValue ??= getDefaultParamValue(param, this);
            if (!this.#allocatedSetters.has(name)) {
                const ref = this.#runtime.registerSelection(
                    this.#scopeId,
                    name,
                    defaultValue
                );
                this.#localRefs.set(name, ref);
                this.#allocatedSetters.set(name, (value, options) => {
                    this.#intervalStates
                        .get(name)
                        ?.beforeWrite(
                            /** @type {any} */ (value),
                            options?.intervalGesture
                        );
                    ref.set(value);
                    this.#runtime.flushNow();
                });
                setter = this.#allocatedSetters.get(name);
            }
            // Set initial value so that production rules in shaders can be generated, etc.
            setter(defaultValue);
        }

        this.#paramConfigs.set(name, param);

        this.#registerSelectionCapability(param);
        if (
            "select" in param &&
            asSelectionConfig(param.select).type === "interval"
        ) {
            this.getIntervalSelectionState(name).beforeWrite(
                this.findValue(name)
            );
        }

        return setter;
    }

    /**
     *
     * @param {string} paramName
     * @param {T} initialValue
     * @param {boolean} [passive] If true, the setter will not notify listeners when the value changes.
     * @returns {(value: T) => void}
     * @template T
     */
    allocateSetter(paramName, initialValue, passive = false) {
        validateParameterName(paramName);

        if (this.#allocatedSetters.has(paramName)) {
            throw new Error(
                "Setter already allocated for parameter: " + paramName
            );
        }

        const ref = this.#runtime.registerBase(
            this.#scopeId,
            paramName,
            initialValue,
            {
                notify: !passive,
            }
        );
        this.#localRefs.set(paramName, ref);
        const setter = (
            /** @type {T} */
            value,
            /** @type {SetValueOptions} */ options = {}
        ) => {
            if (this.#outputs.has(paramName)) {
                throw new Error(
                    'Cannot set output parameter "' + paramName + '".'
                );
            }
            this.#intervalStates
                .get(paramName)
                ?.beforeWrite(
                    /** @type {any} */ (value),
                    options?.intervalGesture
                );
            ref.set(value);
            this.#runtime.flushNow();
        };

        this.#allocatedSetters.set(paramName, setter);

        return setter;
    }

    /**
     * Sets a writable parameter value in this runtime scope.
     *
     * Only parameters with locally registered writable setters are supported.
     * This method does not resolve through ancestors.
     *
     * @param {string} paramName
     * @param {any} value
     * @param {SetValueOptions} [options]
     */
    setValue(paramName, value, options) {
        validateParameterName(paramName);
        const setter = this.#allocatedSetters.get(paramName);
        if (!setter) {
            throw new Error(
                "Writable parameter not found in this scope: " + paramName
            );
        }
        setter(value, options);
    }

    /**
     * Get the value of a parameter from this runtime.
     * @param {string} paramName
     */
    getValue(paramName) {
        if (!this.#localRefs.has(paramName) && this.hasLocalParam(paramName)) {
            this.#runtime.resolve(this.#scopeId, paramName);
        }
        return this.#localRefs.get(paramName)?.get();
    }

    /**
     * Returns the graph reference for a parameter resolved from this scope.
     * This is intended for internal graph effects that observe settled values.
     *
     * @param {string} paramName
     * @returns {import("./types.js").ParamRef<any> | undefined}
     */
    getParamRef(paramName) {
        validateParameterName(paramName);
        const runtime = this.findRuntimeForParam(paramName);
        if (!runtime) {
            return;
        }

        if (!runtime.#localRefs.has(paramName)) {
            runtime.#runtime.resolve(runtime.#scopeId, paramName);
        }
        return runtime.#localRefs.get(paramName);
    }

    /**
     * Gets the target value for a local parameter. Transitioned and debounced
     * parameters expose their latest target; other parameters use their current
     * value.
     *
     * @param {string} paramName
     */
    getTargetValue(paramName) {
        validateParameterName(paramName);
        return (
            this.#transitionStates.get(paramName)?.target ??
            this.#debounceStates.get(paramName)?.target ??
            this.getValue(paramName)
        );
    }

    /**
     * Subscribe to changes of a parameter's value. The listener is called only
     * when the stored value changes. For expression parameters, the listener is
     * called when upstream changes re-evaluate to a different value.
     *
     * @param {string} paramName
     * @param {() => void} listener
     * @returns {() => void}
     */
    subscribe(paramName, listener) {
        const ref = this.getParamRef(paramName);
        if (!ref) {
            throw new Error("Parameter not found: " + paramName);
        }

        return ref.subscribe(listener);
    }

    /**
     * Get the value of a parameter from this runtime or its ancestors.
     * @param {string} paramName
     */
    findValue(paramName) {
        const runtime = this.findRuntimeForParam(paramName);
        return runtime?.getValue(paramName);
    }

    /**
     * Gets the target value of a parameter from this runtime or its ancestors.
     *
     * @param {string} paramName
     */
    findTargetValue(paramName) {
        const runtime = this.findRuntimeForParam(paramName);
        return runtime?.getTargetValue(paramName);
    }

    /**
     * Returns configs for all parameters that have been registered using `registerParam`.
     */
    get paramConfigs() {
        return /** @type {ReadonlyMap<string, Parameter>} */ (
            this.#paramConfigs
        );
    }

    /**
     * Returns true if this runtime scope owns a local binding for the parameter.
     *
     * @param {string} paramName
     * @returns {boolean}
     */
    hasLocalParam(paramName) {
        validateParameterName(paramName);
        const config = this.#paramConfigs.get(paramName);
        return (
            this.#localRefs.has(paramName) ||
            this.#lazyExpressionNames.has(paramName) ||
            (config !== undefined &&
                "expr" in config &&
                config.push !== "outer")
        );
    }

    /**
     * Checks declarations without initializing them, including lexical ancestors.
     * @param {string} paramName
     */
    isPendingParam(paramName) {
        const runtime = this.findRuntimeForParam(paramName);
        return runtime !== undefined && !runtime.#localRefs.has(paramName);
    }

    /**
     * Returns true if this runtime scope or any ancestor scope contains a
     * parameter registered through `registerParam`.
     *
     * Auto-allocated setters such as layout width/height are intentionally
     * ignored so that only explicit parameter configs shadow descendant
     * auto-size params.
     *
     * @param {string} paramName
     * @returns {boolean}
     */
    hasConfiguredParamInScopeChain(paramName) {
        validateParameterName(paramName);

        if (this.#paramConfigs.has(paramName)) {
            return true;
        }

        return (
            this.#parentFinder()?.hasConfiguredParamInScopeChain(paramName) ??
            false
        );
    }

    /**
     *
     * @param {string} paramName
     * @returns {ViewParamRuntime}
     */
    findRuntimeForParam(paramName) {
        if (this.hasLocalParam(paramName)) {
            return this;
        } else {
            return this.#parentFinder()?.findRuntimeForParam(paramName);
        }
    }

    /**
     * Finds the nearest authored declaration, including declarations that
     * write to an outer value through `push: "outer"`.
     *
     * @param {string} paramName
     * @returns {{ runtime: ViewParamRuntime, config: Parameter } | undefined}
     */
    findConfiguredParam(paramName) {
        const config = this.#paramConfigs.get(paramName);
        if (config) {
            return { runtime: this, config };
        }

        return this.#parentFinder()?.findConfiguredParam(paramName);
    }

    /** Semantic interval operations follow the value owner, independent of hosts.
     * @param {string} name
     */
    getIntervalSelectionState(name) {
        const owner = this.findRuntimeForParam(name);
        let state = owner.#intervalStates.get(name);
        if (!state) {
            const declaration = owner.#selectionDeclarations
                .get(name)
                ?.values()
                .next().value;
            state = new IntervalSelectionState(
                owner,
                name,
                declaration?.components.find(isGradientSelectionChannel)
            );
            owner.#intervalStates.set(name, state);
        }
        return state;
    }

    /** @param {string} name
     * @param {import("../types/selectionTypes.js").IntervalSelection["intervals"]} intervals
     * @returns {import("../types/embedApi.js").ComplexIntervals}
     */
    getComplexIntervals(name, intervals) {
        const owner = this.findRuntimeForParam(name);
        const source = owner.#selectionDeclarations.get(name)?.values().next()
            .value?.source;
        return Object.fromEntries(
            Object.entries(intervals).map(([component, interval]) => {
                const resolution = source?.getScaleResolution(
                    /** @type {import("../spec/parameter.js").IntervalSelectionChannel} */ (
                        component
                    )
                );
                return [
                    component,
                    interval
                        ? interval.map((value) =>
                              resolution ? resolution.toComplex(value) : value
                          )
                        : null,
                ];
            })
        );
    }

    /**
     * Registers the interaction host that owns a selection declaration.
     * Selection controllers remain the source of geometry and lifecycle state.
     *
     * @param {string} paramName
     * @param {import("../types/interactionApi.d.ts").IntervalSelectionControllerApi} controller
     * @returns {() => void}
     */
    registerSelectionController(paramName, controller) {
        let controllers = this.#selectionControllers.get(paramName);
        if (!controllers) {
            controllers = new Set();
            this.#selectionControllers.set(paramName, controllers);
        }
        controllers.add(controller);

        return () => {
            controllers.delete(controller);
            if (controllers.size === 0) {
                this.#selectionControllers.delete(paramName);
            }
        };
    }

    /**
     * Returns the interaction host for a local selection declaration.
     *
     * @param {string} paramName
     * @returns {import("../types/interactionApi.d.ts").IntervalSelectionControllerApi | undefined}
     */
    getSelectionController(paramName) {
        const controllers = this.#selectionControllers.get(paramName);
        // Unregistering the last controller removes the map entry.
        if (!controllers) {
            return;
        }
        if (controllers.size > 1) {
            throw new Error(
                `Selection "${paramName}" has ambiguous interaction ownership.`
            );
        }
        return controllers.values().next().value;
    }

    /**
     * @returns {ViewParamRuntimeDebugState}
     */
    getDebugState() {
        /** @type {ViewParamDebugState[]} */
        const params = [];

        for (const [name, ref] of this.#localRefs) {
            const config = this.#paramConfigs.get(name);
            params.push({
                name,
                kind: getParamKind(config),
                value: ref.get(),
                writable: this.#allocatedSetters.has(name),
                configured: Boolean(config),
                config: config ? structuredClone(config) : undefined,
                target:
                    this.#transitionStates.get(name)?.target ??
                    this.#debounceStates.get(name)?.target,
            });
        }

        return {
            scopeId: this.#scopeId,
            disposed: this.#disposed,
            params,
        };
    }

    // Setter lifecycle is scope-owned: setters are dropped when the runtime scope
    // is disposed. A standalone deallocation API is intentionally not exposed.

    /**
     * @param {object | undefined} source
     * @param {readonly (string | number)[]} path
     */
    getSpecLocation(source, path) {
        return getSpecLocation(source, this.#getSpecOrigin, path);
    }

    /**
     * Parse expr and return a function that returns the value of the parameter.
     *
     * @param {string | import("../spec/parameter.js").ExprRef} expr Authored declaration or generated expression text.
     */
    createExpression(expr) {
        return this.#runtime.createExpression(
            this.#scopeId,
            typeof expr === "string" ? expr : expr.expr,
            this.#expressionOptions(typeof expr === "string" ? undefined : expr)
        );
    }

    /**
     * Creates an expression and subscribes a listener that is automatically
     * removed according to `options` lifecycle ownership.
     *
     * Lifecycle semantics:
     * 1. `scopeOwned: true` (default): unsubscribe is bound to runtime scope
     *    disposal (`ViewParamRuntime.dispose()`).
     * 2. `scopeOwned: false`: caller must own teardown, typically via
     *    `registerDisposer` or by storing and calling the returned unsubscribe.
     * 3. `registerDisposer` can be used regardless of `scopeOwned` to bind the
     *    same unsubscribe to another lifecycle owner.
     *
     * @param {string | import("../spec/parameter.js").ExprRef} expr
     * @param {() => void} listener
     * @param {WatchExpressionOptions} [options]
     * @returns {ExprRefFunction}
     */
    watchExpression(expr, listener, options = {}) {
        const fn = this.createExpression(expr);
        const dispose = fn.subscribe(listener);

        if (options.scopeOwned ?? true) {
            this.#runtime.addScopeDisposer(this.#scopeId, dispose);
        }
        options.registerDisposer?.(dispose);

        return fn;
    }

    /**
     * Owner-bound internal input, without a public parameter name binding.
     * @template T
     * @param {string} name
     * @param {T} initial
     */
    signal(name, initial) {
        return this.#runtime.signal(this.#scopeId, name, initial);
    }

    /**
     * Create an unnamed, owner-bound derived value with explicit dependencies.
     * Dispose the returned ref when replacing a binding before its owner ends.
     * @template T
     * @param {string} name Diagnostic name, not a parameter declaration.
     * @param {import("./types.js").ParamRef<any>[]} deps
     * @param {() => T} fn
     * @param {{ equals?: (a: T, b: T) => boolean }} [options]
     */
    computed(name, deps, fn, options) {
        return this.#runtime.computed(this.#scopeId, name, deps, fn, options);
    }

    /**
     * Apply an owned configuration before publishing its graph output.
     * @template T
     * @param {string} name
     * @param {import("./types.js").ParamRef<any>[]} deps
     * @param {() => T} fn Evaluate and validate the complete configuration.
     * @param {(value: T) => void} apply Update the resource without notifying observers.
     * @param {{ equals?: (a: T, b: T) => boolean }} [options]
     */
    operation(name, deps, fn, apply, options) {
        return this.#runtime.operation(
            this.#scopeId,
            name,
            deps,
            fn,
            apply,
            options
        );
    }

    /**
     * Observe settled dependencies. Runs on changes, not at registration.
     * @param {import("./types.js").ParamRef<any>[]} deps
     * @param {() => void} fn
     */
    effect(deps, fn) {
        return this.#runtime.effect(this.#scopeId, deps, fn);
    }

    /**
     * Stable shared scheduler for work that outlives an individual view scope.
     * @returns {Pick<ParamRuntime, "requestUpdate" | "cancelUpdate">}
     */
    get updateScheduler() {
        return this.#runtime;
    }

    /**
     * Queue caller-owned streaming publication before graph effects.
     * @param {() => void} update Stable callback identity for coalescing.
     * @param {number} [rank]
     * @param {(error: unknown) => void} [onError]
     * @param {() => Iterable<() => void>} [prerequisites] Pending publication dependencies.
     */
    requestUpdate(update, rank = 0, onError, prerequisites) {
        this.#runtime.requestUpdate(update, rank, onError, prerequisites);
    }

    /** @param {() => void} update */
    cancelUpdate(update) {
        this.#runtime.cancelUpdate(update);
    }

    /**
     * @param {string} name
     * @param {any} defaultValue
     * @param {import("../spec/parameter.js").ParamTransition} transition
     * @returns {(value: any, options?: SetValueOptions) => void}
     */
    #registerTransitionedBaseSetter(name, defaultValue, transition) {
        const state = this.#registerTransitionState(
            name,
            defaultValue,
            transition
        );
        const setter = (
            /** @type {any} */
            value,
            /** @type {SetValueOptions | undefined} */
            options
        ) => {
            this.#setTransitionTarget(name, state, value, options);
        };
        this.#allocatedSetters.set(name, setter);

        return setter;
    }

    /**
     * @param {string} name
     * @param {import("../spec/parameter.js").ExprRef} expr
     * @param {import("../spec/parameter.js").ParamTransition} transition
     */
    #registerTransitionedExpression(name, expr, transition) {
        const expression = this.createExpression(expr);
        const state = this.#registerTransitionState(
            name,
            expression(null),
            transition
        );
        this.#localRefs.get(name).definingExpression = expression;
        const unsubscribe = expression.subscribe(() => {
            this.#setTransitionTarget(name, state, expression(null), {
                animate: !this.#settleTemporalUpdatesImmediately,
            });
        });
        this.#runtime.addScopeDisposer(this.#scopeId, unsubscribe);
    }

    /**
     * @param {string} name
     * @param {import("../spec/parameter.js").ExprRef} expr
     * @param {number} wait
     */
    #registerDebouncedExpression(name, expr, wait) {
        const expression = this.createExpression(expr);
        const initialValue = expression(null);
        const ref = this.#runtime.registerBase(
            this.#scopeId,
            name,
            initialValue
        );
        this.#localRefs.set(name, ref);

        ref.definingExpression = expression;

        /** @type {DebounceState} */
        const state = {
            target: initialValue,
            timeout: undefined,
        };

        const publish = () => {
            state.timeout = undefined;
            ref.set(state.target);
            this.#runtime.flushNow();
        };
        const unsubscribe = expression.subscribe(() => {
            state.target = expression(null);
            clearTimeout(state.timeout);
            state.timeout = undefined;

            if (state.target !== ref.get()) {
                if (this.#settleTemporalUpdatesImmediately) {
                    publish();
                } else {
                    state.timeout = setTimeout(publish, wait);
                }
            }
        });
        const dispose = () => {
            clearTimeout(state.timeout);
            unsubscribe();
            this.#debounceStates.delete(name);
        };

        this.#debounceStates.set(name, state);
        this.#runtime.addScopeDisposer(this.#scopeId, dispose);
    }

    /**
     * @param {string} name
     * @param {any} defaultValue
     * @param {import("../spec/parameter.js").ParamTransition} transition
     * @returns {TransitionState}
     */
    #registerTransitionState(name, defaultValue, transition) {
        const initialValue = validateTransitionValue(name, defaultValue);
        const ref = this.#runtime.registerBase(
            this.#scopeId,
            name,
            initialValue
        );
        this.#localRefs.set(name, ref);

        const animator = this.#animator;
        if (!animator) {
            throw new Error(
                `The parameter "${name}" uses transition but no animator is available.`
            );
        }

        const smoother = makeLerpSmoother(
            animator,
            ({ value }) => {
                ref.set(value);
                this.#runtime.flushNow();
            },
            transition.halfLife ?? 80,
            transition.epsilon ?? 0.01,
            { value: ref.get() }
        );
        const state = {
            target: ref.get(),
            smoother,
            dispose: () => {
                smoother.stop();
                this.#transitionStates.delete(name);
            },
        };

        this.#transitionStates.set(name, state);
        this.#runtime.addScopeDisposer(this.#scopeId, state.dispose);

        return state;
    }

    /**
     * @param {string} name
     * @param {TransitionState} state
     * @param {any} value
     * @param {SetValueOptions} [options]
     */
    #setTransitionTarget(name, state, value, options = {}) {
        const target = validateTransitionValue(name, value);
        state.target = target;
        if (options.animate === false) {
            state.smoother.snap({ value: target });
        } else {
            state.smoother({ value: target });
        }
    }

    /**
     * A convenience method for evaluating an expression.
     *
     * @param {string | import("../spec/parameter.js").ExprRef} expr
     */
    evaluateAndGet(expr) {
        const fn = this.createExpression(expr);
        return fn();
    }

    /**
     * @template T
     * @param {() => T} fn
     * @returns {T}
     */
    runInTransaction(fn) {
        return this.#runtime.runInTransaction(fn);
    }

    /** @param {{ afterTransaction?: boolean }} [options] */
    flushNow(options) {
        this.#runtime.flushNow(options);
    }

    /**
     * Sync barrier only: resolves when DAG propagation/effects have flushed.
     * Must not be broadened to temporal/animation convergence semantics.
     *
     * @param {{ signal?: AbortSignal, timeoutMs?: number }} [options]
     */
    whenPropagated(options) {
        return this.#runtime.whenPropagated(options);
    }

    /**
     * Marks this runtime scope as fully prepared for interactive updates.
     * Later expression changes use their configured temporal publication policy.
     */
    finalizeInitialization() {
        this.#settleTemporalUpdatesImmediately = false;
    }

    dispose() {
        if (this.#disposed) {
            return;
        }

        this.#disposed = true;
        for (const state of this.#intervalStates.values()) state.dispose();
        this.#intervalStates.clear();
        this.#runtime.disposeScope(this.#scopeId);
        this.#allocatedSetters.clear();
        this.#localRefs.clear();
        this.#outputs.clear();
        this.#pushSources.clear();
        this.#paramConfigs.clear();
        this.#lazyExpressionNames.clear();
        this.#selectionControllers.clear();
        this.#transitionStates.clear();
        this.#debounceStates.clear();
    }

    /**
     * Returns whether an authored point-selection declaration is accessible.
     * When inherited declarations are included, nearer declarations shadow names.
     *
     * @param {{ inherited?: boolean, recordsOnly?: boolean, inputOnly?: boolean }} [options]
     * @returns {boolean}
     */
    hasPointSelections({
        inherited = false,
        recordsOnly = false,
        inputOnly = false,
    } = {}) {
        for (
            let runtime = /** @type {ViewParamRuntime} */ (this);
            runtime;
            runtime = inherited ? runtime.#parentFinder() : undefined
        ) {
            for (const param of runtime.#paramConfigs.values()) {
                if (
                    isSelectionParameter(param) &&
                    (!inputOnly || hasPlotSelectionInput(param)) &&
                    (param.select === "point" ||
                        (typeof param.select === "object" &&
                            param.select.type === "point")) &&
                    (!recordsOnly ||
                        typeof param.select === "string" ||
                        !(
                            "encodings" in param.select &&
                            param.select.encodings
                        )) &&
                    (!inherited ||
                        this.findConfiguredParam(param.name).config === param)
                ) {
                    return true;
                }
            }
        }
        return false;
    }
}

/**
 * @param {import("../spec/parameter.js").Parameter | undefined} config
 * @returns {"auto" | "base" | "derived" | "selection" | "ruler" | "push"}
 */
function getParamKind(config) {
    if (!config) {
        return "auto";
    }

    if (config.push === "outer") {
        return "push";
    } else if ("select" in config) {
        return "selection";
    } else if ("ruler" in config) {
        return "ruler";
    } else if ("expr" in config) {
        return "derived";
    } else {
        return "base";
    }
}

/**
 * @param {import("../spec/parameter.js").Parameter} param
 */
function validateParameterShape(param) {
    const name = param.name;

    if ("value" in param && "expr" in param) {
        throw new Error(
            `The parameter "${name}" must not have both value and expr properties!`
        );
    }

    if ("expr" in param && "bind" in param) {
        throw new Error(
            `The parameter "${name}" must not have both expr and bind properties!`
        );
    }

    if ("debounce" in param) {
        if (!("expr" in param) || param.push === "outer") {
            throw new Error(
                `The debounced parameter "${name}" must have an expr property and must not use push.`
            );
        }

        if ("transition" in param) {
            throw new Error(
                `The parameter "${name}" must not use debounce and transition together.`
            );
        }

        if (!Number.isFinite(param.debounce) || param.debounce < 0) {
            throw new Error(
                `The debounce for parameter "${name}" must be a non-negative finite number.`
            );
        }
    }

    if (!("transition" in param)) {
        return;
    }

    if ("select" in param || "ruler" in param || param.push === "outer") {
        throw new Error(
            `The parameter "${name}" must not use transition with select, ruler, or push.`
        );
    }

    if (!("value" in param || "expr" in param)) {
        throw new Error(
            `The transitioned parameter "${name}" must have a value or expr property.`
        );
    }

    const transition =
        /** @type {import("../spec/parameter.js").ParamTransition} */ (
            param.transition
        );
    if (!transition) {
        throw new Error(
            `The parameter "${name}" must have a transition configuration.`
        );
    }

    if (transition.type !== "lerp") {
        throw new Error(
            `Unsupported transition type for parameter "${name}": ${transition.type}`
        );
    }

    if (
        transition.halfLife != null &&
        (!Number.isFinite(transition.halfLife) || transition.halfLife <= 0)
    ) {
        throw new Error(
            `The transition halfLife for parameter "${name}" must be a positive finite number.`
        );
    }

    if (
        transition.epsilon != null &&
        (!Number.isFinite(transition.epsilon) || transition.epsilon < 0)
    ) {
        throw new Error(
            `The transition epsilon for parameter "${name}" must be a non-negative finite number.`
        );
    }
}

/**
 * @param {string} name
 * @param {any} value
 * @returns {number}
 */
function validateTransitionValue(name, value) {
    if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new Error(
            `Transitioned parameter "${name}" must have a finite numeric value.`
        );
    }

    return value;
}

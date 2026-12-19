import { pending, failed } from "./graphResult.js";
import DeferredWork from "./deferredWork.js";
import { planRegion } from "./deferredRegion.js";
import { snapshot } from "./collector.js";

/** @typedef {import("./block.js").Table} Table */
/** @typedef {import("./collector.js").Snapshot} Snapshot */
/** @typedef {symbol} Handle */
/** @typedef {Readonly<Record<string, Handle>>} Bindings */
/** @typedef {Readonly<Record<string, unknown>>} Values */
/** @typedef {{initial: unknown, read: (table: Table) => unknown, equals: (previous: any, next: any) => boolean}} ValueOutput */
/**
 * Parameters listed in readinessParameters are used only by ready().
 * Changing them rechecks readiness. Reuse a result that stays ready when
 * the execution inputs are unchanged.
 * @typedef {{name: string, outputFields?: readonly string[], parameters?: readonly string[], readinessParameters?: readonly string[], output?: ValueOutput, dictionaryKey?: string, dictionaryOutputs?: readonly string[], indexedExpressionFields?: readonly string[], traceDictionaryInput?: (field: string) => string | undefined, ready?: (values: Values, sides: Readonly<Record<string, Table>>) => boolean, run: (input: Table, values: Values, sides: Readonly<Record<string, Table>>) => Table}} Operator
 */
/** @typedef {Readonly<{value: unknown, revision: number}>} PublishedValue */
/** @typedef {{status: "ready", table: Table, revision: number, value?: PublishedValue}} Publication */
/** @typedef {Readonly<{status: "failed", origin: Handle, error: unknown, revision: number}>} Failure */
/** @typedef {Publication | Failure | typeof pending} Result */
/** @typedef {{status: "ready", table: Table} | {status: "failed", error: unknown} | typeof pending} SourceUpdate */
/** @typedef {Readonly<{status: "ready", snapshot: Snapshot}> | Failure | typeof pending} CollectorState */
/** @typedef {Readonly<{publication: PublishedValue} & ({status: "ready"} | Failure | typeof pending)>} ValueState */
/** @typedef {Readonly<{input: Publication, base: Publication, parameters: readonly ParameterValue[], sides: readonly Publication[]}>} DeferredRequest */
/** @typedef {{status:"failed", step:number, error:unknown}} StepFailure */
/** @typedef {{status:"ready", table:Table} | StepFailure} ExportResult */
/** @typedef {ExportResult | {status:"failed", error:unknown} | {status:"batch", results: readonly ExportResult[]}} Outcome */
/** @typedef {{request: DeferredRequest, outcome: Outcome} | {fatal: unknown}} Completion */
/** @typedef {{start?: DeferredRequest, pending: number}} WorkChange */
/** @typedef {Readonly<{progress?: ReadonlyMap<Handle, boolean>, work?: ReadonlyMap<Handle, WorkChange>, collectors: ReadonlyMap<Handle, CollectorState>, values: ReadonlyMap<Handle, ValueState>, replays: ReadonlyMap<Handle, number | null>}>} Settlement */
/** @typedef {{kind: "source", result: Result, exclusive?: Handle}} Source */
/** @typedef {{value: unknown}} ParameterValue */
/** @typedef {{revision: number, parameters: ParameterValue[]}} PendingReplay */
/** @typedef {{kind: "transform", primary: Handle, boundary?: DeferredWork, operator: Operator, parameters: [string, Handle][], sides: [string, Handle][], deferred?: {pending?: PendingReplay}, cache?: {dependencies: unknown[], result: Result}}} Transform */
/** @typedef {{progress?: Set<Handle>, work?: Map<Handle, WorkChange>, results: Map<Handle, Result>, revision: number, replayRequests?: ReadonlyMap<Handle, number>, suspendedEndpoints?: ReadonlySet<Handle>, replays: Map<Handle, number | null>}} Evaluation */

/**
 * Only a successful snapshot may survive while the current input is
 * unsettled. Apply the same rule to nested work and local projections.
 * @param {Result | undefined} result
 */
function displayable(result) {
    return result?.status === "ready" ? result : pending;
}

/**
 * A synchronous graph of owned relations. The host supplies accepted sources,
 * scoped values, and branch lifetimes. Operators are pure over their inputs.
 */
export class Graph {
    /** @type {Map<Handle, Source | Transform>} */
    #relations = new Map();

    /** @type {Map<Handle, {value: unknown}>} */
    #parameters = new Map();

    /** @type {Map<Handle, {result: Result, state: ValueState}>} */
    #outputs = new Map();

    /** @type {Map<Handle, {input: Handle, result: Result, state: CollectorState, progress?: boolean}>} */
    #collectors = new Map();

    #revision = 0;

    // Skip value dependency validation in graphs that never opt in.
    #usesDeferredWork = false;

    /** @param {string} name */
    source(name) {
        const handle = Symbol(name);
        this.#relations.set(handle, { kind: "source", result: pending });
        return handle;
    }

    /** @param {string} name @param {unknown} value */
    parameter(name, value) {
        const handle = Symbol(name);
        this.#parameters.set(handle, { value });
        return handle;
    }

    /**
     * Relations attach to existing inputs, so construction also guarantees an
     * acyclic graph. Parameter names are local to each operator.
     * @param {Handle} primary
     * @param {Operator} operator
     * @param {{parameters?: Bindings, sides?: Bindings, deferReplay?: boolean}} [bindings]
     */
    transform(
        primary,
        operator,
        { parameters = {}, sides = {}, deferReplay = false } = {}
    ) {
        this.#requireInput(primary);
        const boundParameters = (operator.parameters ?? []).map((name) => {
            const input = parameters[name];
            if (!this.#parameters.has(input) && !this.#outputs.has(input)) {
                throw new Error(
                    `Missing parameter binding "${name}" for ${operator.name}.`
                );
            }
            return /** @type {[string, Handle]} */ ([name, input]);
        });
        const boundSides = Object.entries(sides);
        for (const [, input] of boundSides) this.#requireInput(input);

        if (operator.output && this.#usesDeferredWork) {
            this.#checkValueInput(primary);
            for (const [, input] of boundSides) this.#checkValueInput(input);
        }

        const handle = Symbol(operator.name);
        this.#relations.set(handle, {
            kind: "transform",
            primary,
            operator,
            parameters: boundParameters,
            sides: boundSides,
            ...(deferReplay && boundParameters.length ? { deferred: {} } : {}),
        });
        if (operator.output) {
            this.#outputs.set(handle, {
                result: pending,
                state: Object.freeze({
                    status: "pending",
                    publication: Object.freeze({
                        value: operator.output.initial,
                        revision: 0,
                    }),
                }),
            });
        }
        return handle;
    }

    /**
     * Export the leaves (including named tables without readers yet) and
     * intermediate relations that have a consumer outside the region.
     * @param {ReadonlySet<Handle>} members
     */
    regionEndpoints(members) {
        /** @type {Handle | undefined} */
        let first;
        const outputs = new Set(members);
        for (const handle of members) {
            const node = this.#requireRelation(handle);
            if (node.kind !== "transform")
                throw new Error("Expected a transform.");
            if (members.has(node.primary)) outputs.delete(node.primary);
            else if (!first) first = handle;
            else
                throw new Error(
                    "Worker transforms must share one first transform."
                );
        }
        for (const [handle, node] of this.#relations) {
            if (node.kind !== "transform" || members.has(handle)) continue;
            if (members.has(node.primary)) outputs.add(node.primary);
            for (const [, input] of node.sides)
                if (members.has(input)) outputs.add(input);
        }
        for (const { input } of this.#collectors.values()) {
            if (members.has(input)) outputs.add(input);
        }
        if (!first || !outputs.size)
            throw new Error(
                "Worker execution requires a transform with a consumer."
            );
        return { first, last: Array.from(outputs) };
    }

    /**
     * Place a fixed set of exports sharing one input and one invocation.
     * The first export identifies the request, even if only a sibling is read.
     * @param {Handle} first
     * @param {Handle | readonly Handle[]} last
     * @param {{selectedInput?:boolean, exclusiveSource?:boolean}} [options]
     */
    defer(
        first,
        last,
        { selectedInput = false, exclusiveSource = false } = {}
    ) {
        const outputs = typeof last === "symbol" ? [last] : Array.from(last);
        const { members, primary, parameters, sides, steps, exports } =
            planRegion(
                this.#relations,
                this.#collectors,
                first,
                outputs,
                exclusiveSource
            );
        if (parameters.some((p) => !this.#parameters.has(p)))
            throw new Error("Expected an external parameter.");
        let base = primary;
        if (selectedInput) {
            const selection = this.#requireRelation(primary);
            if (selection.kind !== "transform")
                throw new Error("Expected an upstream selection transform.");
            base = selection.primary;
            this.#requireInput(base);
        }
        for (const output of this.#outputs.keys())
            this.#checkValueInput(output, first);

        const output = outputs[0];
        const boundary = new DeferredWork(
            primary,
            base,
            parameters,
            sides,
            outputs,
            steps.map((step) => step.handle)
        );
        this.#usesDeferredWork = true;
        // A private source can publish a worker reference instead of local rows.
        if (exclusiveSource) this.#requireSource(primary).exclusive = output;
        for (const node of members.values()) node.boundary = boundary;
        return {
            output,
            primary,
            steps,
            outputs: exports,
            parameterCount: parameters.length,
            sideCount: sides.length,
        };
    }

    /** @param {Handle} handle */
    #requireInput(handle) {
        const node = this.#requireRelation(handle);
        if (node.kind === "source" && node.exclusive)
            throw Error("Cannot consume a private deferred source.");
        if (
            node.kind === "transform" &&
            node.boundary &&
            !node.boundary.outputs.includes(handle)
        )
            throw new Error("Cannot consume an unexported deferred relation.");
    }

    /**
     * A pending value producer exposes its previous value. Reject this path
     * whether the value or the asynchronous operation was bound first.
     * @param {Handle} input
     * @param {Handle} [candidate]
     */
    #checkValueInput(input, candidate) {
        for (const handle of this.#dependencies(input)) {
            const node = this.#relations.get(handle);
            if (
                handle === candidate ||
                (node.kind === "transform" && node.boundary)
            )
                throw new Error(
                    "Cannot publish values downstream of asynchronous work."
                );
        }
    }

    /** @param {Handle} relation @param {boolean} [pendingOnly] */
    hasDeferredInput(relation, pendingOnly = false) {
        for (const handle of this.#dependencies(relation)) {
            const node = this.#relations.get(handle);
            if (
                node.kind === "transform" &&
                node.boundary &&
                (!pendingOnly || node.boundary.pendingInput)
            )
                return true;
        }
        return false;
    }

    /** @param {Handle} input @param {string} name */
    collect(input, name) {
        this.#requireInput(input);
        const handle = Symbol(name);
        this.#collectors.set(handle, {
            input,
            result: pending,
            state: pending,
        });
        return handle;
    }

    /** @param {Handle} collector */
    read(collector) {
        const endpoint = this.#collectors.get(collector);
        if (!endpoint)
            throw new Error(`Unknown collector ${String(collector)}.`);
        return endpoint.state;
    }

    /** @param {Handle} output @returns {ValueState} */
    readValue(output) {
        const endpoint = this.#outputs.get(output);
        if (!endpoint)
            throw new Error(`Unknown value output ${String(output)}.`);
        return endpoint.state;
    }

    /** @param {Handle} relation */
    *primaryPath(relation) {
        for (;;) {
            yield relation;
            const node = this.#requireRelation(relation);
            if (node.kind === "source") return;
            relation = node.primary;
        }
    }

    /** @param {Handle} relation */
    getOperator(relation) {
        const node = this.#requireRelation(relation);
        return node.kind === "transform" ? node.operator : undefined;
    }

    /** Read the graph's primary edges and latest available tables for debugging. */
    *debugNodes() {
        for (const [handle, node] of this.#relations) {
            const result =
                node.kind === "source"
                    ? node.result
                    : node.boundary
                      ? node.boundary.read(
                            node.boundary.outputs.indexOf(handle)
                        )
                      : node.cache?.result;
            yield {
                handle,
                identity: node,
                kind: node.kind,
                parent: node.kind === "transform" ? node.primary : undefined,
                operator: node.kind === "transform" ? node.operator : undefined,
                outputFields:
                    node.kind === "transform"
                        ? node.operator.outputFields
                        : undefined,
                table: result?.status === "ready" ? result.table : undefined,
            };
        }
        for (const [handle, endpoint] of this.#collectors) {
            yield {
                handle,
                identity: endpoint,
                kind: /** @type {const} */ ("collector"),
                parent: endpoint.input,
                outputFields: /** @type {readonly string[] | undefined} */ (
                    undefined
                ),
                table:
                    endpoint.state.status === "ready"
                        ? endpoint.state.snapshot.facets
                        : undefined,
            };
        }
    }

    /**
     * Source dependencies of a relation. Visit primary inputs before side and
     * value producers so callers can identify the primary source.
     * Scheduling includes the whole worker. Diagnostics trace only the
     * failing transform's own inputs.
     * @param {Handle} relation
     * @param {"scheduling" | "lineage"} [mode]
     */
    *sourceDependencies(relation, mode = "scheduling") {
        for (const handle of this.#dependencies(
            this.#collectors.get(relation)?.input ?? relation,
            mode
        )) {
            if (this.#relations.get(handle).kind === "source") yield handle;
        }
    }

    /** @param {Handle} relation @param {"scheduling" | "lineage"} [mode] */
    *#dependencies(relation, mode = "scheduling") {
        const pending = [relation];
        const seen = new Set();
        while (pending.length) {
            const handle = pending.pop();
            if (seen.has(handle)) continue;
            seen.add(handle);
            if (this.#parameters.has(handle)) continue;
            const node = this.#requireRelation(handle);
            yield handle;
            if (node.kind === "transform") {
                if (node.boundary && mode === "scheduling") {
                    // Every output waits for the entire invocation.
                    pending.push(...node.boundary.sides, node.boundary.primary);
                } else {
                    for (const [, input] of node.sides) pending.push(input);
                    for (const [, input] of node.parameters)
                        pending.push(input);
                    pending.push(node.primary);
                }
            }
        }
    }

    /**
     * Apply accepted source and parameter updates and settle every active
     * collector and value output. A replay request admits a particular pending
     * revision. The result reports new replay revisions and cancellations for
     * the host's timers. Changes are available after the full pass.
     * The host can keep new collectors and value outputs pending while it
     * prepares their resources, without blocking existing endpoints.
     * @param {{completions?: ReadonlyMap<Handle, Completion>, sources?: ReadonlyMap<Handle, SourceUpdate>, parameters?: ReadonlyMap<Handle, unknown>, replayRequests?: ReadonlyMap<Handle, number>, suspendedEndpoints?: ReadonlySet<Handle>}} [updates]
     * @returns {Settlement}
     */
    settle({
        completions,
        sources = new Map(),
        parameters = new Map(),
        replayRequests,
        suspendedEndpoints,
    } = {}) {
        const revision = this.#revision + 1;
        const inputs = Array.from(sources, ([handle, update]) => {
            const source = this.#requireSource(handle);
            /** @type {Result} */
            let result;
            switch (update.status) {
                case "ready":
                    result = { status: "ready", table: update.table, revision };
                    break;
                case "failed":
                    result = failed(handle, update.error, revision);
                    break;
                case "pending":
                    result = pending;
                    break;
                default:
                    throw new Error(
                        `Unknown source status for ${String(handle)}.`
                    );
            }
            return { source, result };
        });
        for (const handle of parameters.keys()) {
            if (!this.#parameters.has(handle)) {
                throw new Error(`Unknown parameter ${String(handle)}.`);
            }
        }

        this.#revision = revision;
        for (const { source, result } of inputs) source.result = result;
        for (const [handle, value] of parameters) {
            const previous = this.#parameters.get(handle);
            if (!Object.is(previous.value, value)) {
                this.#parameters.set(handle, { value });
            }
        }

        /** @type {Map<Handle, Result>} */
        const results = new Map();
        /** @type {Evaluation} */
        const evaluation = {
            results,
            revision,
            replayRequests,
            suspendedEndpoints,
            replays: new Map(),
        };

        // Match replies independently of demand. A suspended collector may
        // not pull this relation until a later pass.
        if (completions) {
            for (const [output, completion] of completions) {
                const node = this.#relations.get(output);
                if (
                    node?.kind !== "transform" ||
                    node.boundary?.output !== output
                )
                    continue;
                const change = node.boundary.complete(completion, revision);
                if (change) (evaluation.work ??= new Map()).set(output, change);
            }
        }

        /** @type {Map<Handle, CollectorState>} */
        const changed = new Map();
        /** @type {Map<Handle, boolean> | undefined} */
        let progress;
        for (const [handle, endpoint] of this.#collectors) {
            if (suspendedEndpoints?.has(handle)) continue;
            const result = this.#evaluate(endpoint.input, evaluation);
            // Returning to the displayed window can change readiness alone.
            if (evaluation.progress || endpoint.progress) {
                const provisional =
                    result.status === "ready" &&
                    !!evaluation.progress?.has(endpoint.input);
                if (provisional !== !!endpoint.progress)
                    (progress ??= new Map()).set(handle, provisional);
            }
            if (result === endpoint.result) continue;

            changed.set(
                handle,
                result.status === "ready"
                    ? Object.freeze({
                          status: "ready",
                          snapshot: snapshot(result.table, result.revision),
                      })
                    : result
            );
        }
        /** @type {Map<Handle, ValueState>} */
        const values = new Map();
        for (const [handle, endpoint] of this.#outputs) {
            if (suspendedEndpoints?.has(handle)) continue;
            const result = this.#evaluate(handle, evaluation);
            if (result === endpoint.result) continue;
            const previous = endpoint.state;
            /** @type {ValueState} */
            const next =
                result.status === "ready"
                    ? { status: "ready", publication: result.value }
                    : { ...result, publication: previous.publication };
            if (
                next.status === "ready" &&
                previous.status === "ready" &&
                next.publication === previous.publication
            )
                continue;
            values.set(handle, Object.freeze(next));
        }
        if (progress) {
            for (const [handle, provisional] of progress)
                this.#collectors.get(handle).progress = provisional;
        }
        for (const [handle, state] of changed) {
            const endpoint = this.#collectors.get(handle);
            endpoint.result = results.get(endpoint.input);
            endpoint.state = state;
        }
        for (const [handle, endpoint] of this.#outputs) {
            if (suspendedEndpoints?.has(handle)) continue;
            endpoint.result = results.get(handle);
            if (values.has(handle)) endpoint.state = values.get(handle);
        }
        return {
            progress,
            collectors: changed,
            values,
            replays: evaluation.replays,
            work: evaluation.work,
        };
    }

    /**
     * Remove a set of host-owned handles together. Any primary or side input
     * still referenced by a surviving branch must be kept alive.
     * @param {Iterable<Handle>} handles
     */
    dispose(handles) {
        const removed = new Set(handles);
        this.assertCanDispose(removed);
        for (const handle of removed) {
            this.#collectors.delete(handle);
            this.#relations.delete(handle);
            this.#parameters.delete(handle);
            this.#outputs.delete(handle);
        }
    }

    /** @param {ReadonlySet<Handle>} removed */
    assertCanDispose(removed) {
        /** @param {Handle} owner @param {Handle} input */
        function check(owner, input) {
            if (removed.has(input)) {
                throw new Error(
                    `Cannot dispose ${String(input)} while ${String(owner)} uses it.`
                );
            }
        }
        for (const [handle, node] of this.#relations) {
            if (removed.has(handle)) continue;
            if (node.kind === "source") {
                if (node.exclusive) check(handle, node.exclusive);
                continue;
            }
            check(handle, node.primary);
            if (node.boundary)
                for (const output of node.boundary.outputs)
                    check(handle, output);
            for (const [, input] of node.sides) check(handle, input);
            for (const [, input] of node.parameters) check(handle, input);
        }
        for (const [handle, endpoint] of this.#collectors) {
            if (!removed.has(handle)) check(handle, endpoint.input);
        }
    }

    /** @param {Handle} handle */
    #requireRelation(handle) {
        const node = this.#relations.get(handle);
        if (!node) throw new Error(`Unknown relation ${String(handle)}.`);
        return node;
    }

    /** @param {Handle} handle */
    #requireSource(handle) {
        const source = this.#requireRelation(handle);
        if (source.kind !== "source")
            throw new Error(`${String(handle)} is not a source.`);
        return source;
    }

    /** @param {Handle} handle @param {Evaluation} evaluation @returns {Result} */
    #evaluate(handle, evaluation) {
        const { results, suspendedEndpoints } = evaluation;
        if (suspendedEndpoints?.has(handle)) return pending;
        if (results.has(handle)) return results.get(handle);
        const node = this.#requireRelation(handle);
        if (node.kind === "transform" && node.boundary) {
            this.#evaluateDeferred(node.boundary, evaluation);
            return results.get(handle);
        }
        const result =
            node.kind === "source"
                ? node.result
                : this.#runTransform(handle, node, evaluation);
        results.set(handle, result);
        return result;
    }

    /** @param {DeferredWork} boundary @param {Evaluation} evaluation */
    #evaluateDeferred(boundary, evaluation) {
        const primary = boundary.stopped
            ? pending
            : this.#evaluate(boundary.primary, evaluation);
        // Keep displaying the last downstream result while the upstream worker
        // is catching up. Speculative input could otherwise publish stale errors.
        const provisional = evaluation.progress?.has(boundary.primary);
        if (!boundary.stopped && !provisional) {
            const change = boundary.advance(
                primary,
                this.#current(boundary.base, evaluation),
                boundary.sides.map((handle) =>
                    this.#current(handle, evaluation)
                ),
                this.#parameters,
                evaluation.revision
            );
            if (change)
                (evaluation.work ??= new Map()).set(boundary.output, change);
        }

        // A single pull settles all exports, including temporarily unobserved ones.
        for (const [index, handle] of boundary.outputs.entries()) {
            const result = boundary.read(index);
            evaluation.results.set(
                handle,
                provisional ? displayable(result) : result
            );
            if (
                (boundary.pendingInput || provisional) &&
                result.status === "ready"
            )
                (evaluation.progress ??= new Set()).add(handle);
        }
    }

    /** @param {Handle} handle @param {Evaluation} evaluation */
    #current(handle, evaluation) {
        const result = this.#evaluate(handle, evaluation);
        return evaluation.progress?.has(handle) && result.status === "ready"
            ? pending
            : result;
    }

    /** @param {Handle} handle @param {Transform} node @param {Evaluation} evaluation @returns {Result} */
    #runTransform(handle, node, evaluation) {
        const { revision, replayRequests, replays } = evaluation;
        let primary = this.#evaluate(node.primary, evaluation);
        const sides = node.sides.map(([, input]) =>
            this.#current(input, evaluation)
        );

        // A unary projection of progress still describes one captured input.
        // Recheck even on cache hits, before combining it with any live input.
        if (
            evaluation.progress?.has(node.primary) &&
            primary.status === "ready"
        ) {
            if (node.parameters.length || sides.length) primary = pending;
            else evaluation.progress.add(handle);
        }
        const inputs = [primary, ...sides];
        const deferred = node.deferred;
        if (!inputs.every((result) => result.status === "ready")) {
            if (deferred?.pending) {
                deferred.pending = undefined;
                replays.set(handle, null);
            }
            node.cache = undefined;
            return (
                inputs.find((result) => result.status === "failed") ?? pending
            );
        }

        const params = node.parameters.map(([, input]) => {
            const parameter = this.#parameters.get(input);
            if (parameter) return parameter;

            const producer = this.#evaluate(input, evaluation);
            return producer.status === "ready"
                ? producer.value
                : this.#outputs.get(input).state.publication;
        });
        const dependencies = [...inputs, ...params];
        const cache = node.cache;
        if (
            cache &&
            dependencies.every((value, i) => value === cache.dependencies[i])
        ) {
            return evaluation.progress?.has(handle)
                ? displayable(cache.result)
                : cache.result;
        }

        // Only a value-triggered replay of an already ready result can wait.
        // Fresh primary or side data consume all current values immediately.
        if (deferred) {
            if (
                cache?.result.status === "ready" &&
                inputs.every((input, i) => input === cache.dependencies[i])
            ) {
                let pendingReplay = deferred.pending;
                if (
                    !pendingReplay ||
                    !params.every(
                        (value, i) => value === pendingReplay.parameters[i]
                    )
                ) {
                    pendingReplay = deferred.pending = {
                        revision,
                        parameters: params,
                    };
                    replays.set(handle, revision);
                }
                if (replayRequests?.get(handle) !== pendingReplay.revision) {
                    return cache.result;
                }
            }
            if (deferred.pending) {
                deferred.pending = undefined;
                replays.set(handle, null);
            }
        }

        const values = Object.fromEntries(
            node.parameters.map(([name], i) => [name, params[i].value])
        );
        const tables = Object.fromEntries(
            node.sides.map(([name], i) => [name, inputs[i + 1].table])
        );
        /** @type {Result} */
        let result;
        const { readinessParameters, output } = node.operator;
        try {
            if (node.operator.ready && !node.operator.ready(values, tables)) {
                result = pending;
            } else if (
                readinessParameters &&
                cache?.result.status === "ready" &&
                dependencies.every(
                    (dependency, i) =>
                        dependency === cache.dependencies[i] ||
                        (i >= inputs.length &&
                            readinessParameters.includes(
                                node.parameters[i - inputs.length][0]
                            ))
                )
            ) {
                result = cache.result;
            } else {
                const table = node.operator.run(
                    inputs[0].table,
                    values,
                    tables
                );
                result = { status: "ready", table, revision };
                if (output) {
                    const previous =
                        this.#outputs.get(handle).state.publication;
                    const value = output.read(table);
                    result.value = output.equals(previous.value, value)
                        ? previous
                        : Object.freeze({ value, revision });
                }
            }
        } catch (error) {
            // A projection may fail for an intermediate input only. Don't
            // replace its last usable snapshot or cache the error as current.
            if (evaluation.progress?.has(handle))
                return displayable(cache?.result);
            result = failed(handle, error, revision);
        }
        node.cache = { dependencies, result };
        return result;
    }
}

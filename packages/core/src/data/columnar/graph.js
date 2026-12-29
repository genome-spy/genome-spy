import { pending, failed, displayable } from "./graphResult.js";
import { snapshot } from "./collector.js";

/** @typedef {import("./table.js").Table} Table */
/** @typedef {import("./collector.js").Snapshot} Snapshot */
/** @typedef {symbol} Handle */
/** @typedef {import("./operator.js").Operator} Operator */
/** @typedef {import("./operator.js").Projection} Projection */
/** @typedef {import("./operator.js").FieldDemand} FieldDemand */
/** @typedef {import("./operator.js").ColumnProjection} ColumnProjection */
/** @typedef {ColumnProjection | "*"} Demand */
/** @typedef {Readonly<Record<string, Handle>>} Bindings */
/** @typedef {Readonly<{value: unknown, revision: number}>} PublishedValue */
/** @typedef {import("./operator.js").SharedIds} SharedIds */
/** @typedef {{status: "ready", table: Table, revision: number, value?: PublishedValue, sharedIds?: SharedIds}} Publication */
/** @typedef {Readonly<{status: "failed", origin: Handle, error: unknown, revision: number}>} Failure */
/** @typedef {Publication | Failure | typeof pending} Result */
/** An accepted input owned by this deferred region. Only its exports are local tables.
 * @typedef {{status:"resident", id:number}} Resident */
/** @typedef {{status: "ready", table: Table} | Resident | {status: "failed", error: unknown} | typeof pending} SourceUpdate */
/** @typedef {Readonly<{status: "ready", snapshot: Snapshot, sharedIds?: SharedIds}> | Failure | typeof pending} CollectorState */
/** @typedef {Readonly<{publication: PublishedValue} & ({status: "ready"} | Failure | typeof pending)>} ValueState */
/** @typedef {import("./deferredWork.js").default} DeferredWork */
/** @typedef {import("./deferredWork.js").Completion} Completion */
/** @typedef {import("./deferredWork.js").WorkChange} WorkChange */
/** @typedef {Readonly<{progress?: ReadonlyMap<Handle, boolean>, work?: ReadonlyMap<Handle, WorkChange>, collectors: ReadonlyMap<Handle, CollectorState>, values: ReadonlyMap<Handle, ValueState>, replays: ReadonlyMap<Handle, number | null>}>} Settlement */
/** @typedef {{kind: "source", result: Result | Resident, boundary?: DeferredWork}} Source */
/** @typedef {{value: unknown}} ParameterValue */
/** @typedef {{revision: number, parameters: ParameterValue[]}} PendingReplay */
/** @typedef {{pending?: PendingReplay}} ReplayState */
/** @typedef {{kind: "transform", primary: Handle, boundary?: DeferredWork, operator: Operator, projection?: Demand, parameters: [string, Handle][], sides: [string, Handle][], deferred?: ReplayState, cache?: {dependencies: unknown[], result: Result}}} Transform */
/** @typedef {{progress?: Set<Handle>, work?: Map<Handle, WorkChange>, results: Map<Handle, Result>, revision: number, replayRequests?: ReadonlyMap<Handle, number>, suspendedEndpoints?: ReadonlySet<Handle>, replays: Map<Handle, number | null>}} Evaluation */

/**
 * A late reader can require a previously optional name. Check both sets
 * before reusing a cached expansion, even when the retained names match.
 * @param {Demand | undefined} previous
 * @param {FieldDemand} required
 * @param {FieldDemand} [retained]
 * @returns {Demand}
 */
function widen(previous, required, retained = required) {
    if (previous === "*" || required === "*" || retained === "*") return "*";
    if (!previous) return { required, retained };
    if (
        required.isSubsetOf(previous.required) &&
        retained.isSubsetOf(previous.retained)
    )
        return previous;
    const combined = previous.required.union(required);
    const allRequired =
        previous.required === previous.retained && required === retained;
    return {
        required: combined,
        retained: allRequired ? combined : previous.retained.union(retained),
    };
}

/**
 * Map both sets through the same rule, once when every field is required.
 * A closed transform can narrow even a wildcard demand.
 * @param {Demand | undefined} previous
 * @param {Demand} demand
 * @param {Projection} rule
 */
function propagate(previous, demand, { inputFields: map, preserveFields }) {
    if (!map || previous === "*") return "*";
    const required = map(demand === "*" ? "*" : demand.required);
    let retained =
        demand !== "*" && demand.retained !== demand.required
            ? map(demand.retained)
            : required;
    if (retained !== "*" && preserveFields)
        retained = retained.union(preserveFields);
    return widen(previous, required, retained);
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

    /** @type {Map<Handle, {input: Handle, fields?: () => FieldDemand, result: Result, state: CollectorState, delays?: ReplayState[], progress?: boolean}>} */
    #collectors = new Map();

    #revision = 0;

    // Skip value dependency validation in graphs that never opt in.
    #usesDeferredWork = false;
    #hasProjections = false;
    #hasDebounce = false;

    /** @type {boolean} */
    #projectCollectors;

    /**
     * An expansion narrowed for current readers must still widen after they detach.
     * @param {{projectCollectors?: boolean}} [options] Allow replay for new readers.
     */
    constructor({ projectCollectors = false } = {}) {
        this.#projectCollectors = projectCollectors;
    }

    /** @param {Operator} operator @returns {Projection} */
    #projectionFor(operator) {
        return this.#projectCollectors && operator.collectorProjection
            ? operator.collectorProjection
            : operator;
    }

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

        this.#hasProjections ||=
            !!this.#projectionFor(operator).generatedFields;
        this.#hasDebounce ||= deferReplay;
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
     * Assign a fixed request identity independently of active readers.
     * @param {import("./deferredRegion.js").Region} region
     * @param {typeof import("./deferredRegion.js").createRegion} createRegion
     */
    defer(region, createRegion) {
        const source =
            region.sourceHandle && this.#requireSource(region.sourceHandle);
        if (source?.boundary)
            throw new Error("Expected an unplaced worker source.");
        const { boundary, ...plan } = createRegion(
            this.#relations,
            this.#collectors,
            region,
            source
        );
        if (boundary.parameters.some((p) => !this.#parameters.has(p)))
            throw new Error("Expected an external parameter.");
        for (const output of this.#outputs.keys())
            this.#checkValueInput(
                output,
                region.sourceHandle ?? boundary.steps[0]
            );

        this.#usesDeferredWork = true;
        if (boundary.source) boundary.source.boundary = boundary;
        for (const handle of boundary.steps)
            this.#relations.get(handle).boundary = boundary;
        return plan;
    }

    /** @param {Handle} handle */
    #requireInput(handle) {
        const node = this.#requireRelation(handle);
        if (node.boundary && !node.boundary.outputs.includes(handle))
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
            if (handle === candidate || node.boundary)
                throw new Error(
                    "Cannot publish values downstream of asynchronous work."
                );
        }
    }

    /**
     * A new collector can reach several worker outputs through a lookup
     * or nested region. Activate all of them before the first settlement.
     * @param {Handle} relation
     */
    attachDeferredInputs(relation) {
        let found = false;
        for (const handle of this.#dependencies(relation, "activation")) {
            const node = this.#relations.get(handle);
            if (node.boundary) {
                node.boundary.activate(handle);
                found = true;
            }
        }
        return found;
    }

    /** @param {Handle} relation */
    hasPendingInput(relation) {
        // A running sibling cannot publish this output until its own
        // missing sources arrive. Do not hold up eager initialization.
        let running = false;
        for (const handle of this.#dependencies(relation, "lineage")) {
            const node = this.#relations.get(handle);
            if (node.kind === "source" && node.result.status === "pending")
                return false;
            if (node.boundary?.pendingInput) running = true;
        }
        return running;
    }

    /** @param {Handle} input @param {string} name @param {() => FieldDemand} [fields] */
    collect(input, name, fields) {
        this.#requireInput(input);
        const handle = Symbol(name);

        // Debounce retains displayable inputs for downstream computation.
        // Only strict readers need to wait, so track delays at the collector.
        /** @type {ReplayState[] | undefined} */
        let delays;
        if (this.#hasDebounce) {
            for (const dependency of this.#dependencies(input, "lineage")) {
                const node = this.#relations.get(dependency);
                if (node.kind === "transform" && node.deferred)
                    (delays ??= []).push(node.deferred);
            }
        }

        this.#collectors.set(handle, {
            delays,
            input,
            fields,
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

    /**
     * Plan for all future readers of the owning view. A closed operator
     * can narrow "*" again, so keep walking past unknown mappings.
     * @param {Handle} relation
     * @returns {import("./operator.js").HeaderProjection | "*"}
     */
    fixedSourceFields(relation) {
        /** @type {Demand} */
        let demand = "*";
        /** @type {readonly RegExp[] | undefined} */
        let matches;
        for (const handle of this.primaryPath(relation)) {
            const operator = this.getOperator(handle);
            if (!operator) break;
            const rule = operator.sourceProjection;
            if (rule === "preserve") {
                demand = propagate(undefined, demand, operator);
            } else {
                // A rename or replacement may change which names match.
                // Ask for all outputs before dropping unresolved patterns.
                demand = propagate(
                    undefined,
                    matches ? "*" : demand,
                    rule ?? operator
                );
                matches = rule?.matches;
            }
        }
        return demand !== "*" && matches ? { ...demand, matches } : demand;
    }

    /**
     * Run after binding new readers, before settlement. Exports reserved
     * outside the active collectors require the entire relation.
     * On removal, refresh only preferences. Existing widths stay valid.
     * @param {{exports?: Iterable<Handle>, hints?: import("./dictionaryHints.js").default, project?: boolean}} [options]
     */
    planFields({ exports = [], hints, project = true } = {}) {
        const planWidth = project && this.#hasProjections;
        if (!planWidth && !hints) return;

        /** @type {Map<Handle, Demand>} */
        const needs = new Map();
        if (planWidth) {
            for (const handle of exports) needs.set(handle, "*");
            for (const { input, fields } of this.#collectors.values())
                needs.set(input, widen(needs.get(input), fields?.() ?? "*"));
        }

        // Relations attach only to existing inputs, so all children contribute
        // before their parent. Cross-boundary inputs and side tables stay wide.
        for (const [handle, node] of Array.from(this.#relations).reverse()) {
            if (node.kind === "source") continue;
            hints?.propagate(handle, node);
            if (!planWidth) continue;

            const { operator, primary, sides } = node;
            for (const [, side] of sides) needs.set(side, "*");
            const demand = needs.get(handle);
            const rule = this.#projectionFor(operator);
            if (
                node.boundary ||
                (sides.length && !rule.inputFields) ||
                operator.output
            ) {
                needs.set(primary, "*");
                continue;
            }
            if (!demand) continue;
            const generated = rule.generatedFields;
            if (generated && node.projection !== "*") {
                const projection = propagate(node.projection, demand, {
                    inputFields: (fields) =>
                        fields === "*" ? "*" : fields.difference(generated),
                });
                // Ordinary settlement propagates the new publication to descendants.
                if (projection !== node.projection) {
                    node.projection = projection;
                    node.cache = undefined;
                }
            }

            needs.set(primary, propagate(needs.get(primary), demand, rule));
        }
    }

    /** Read the graph's primary edges and latest available tables for debugging. */
    *debugNodes() {
        for (const [handle, node] of this.#relations) {
            const result = node.boundary
                ? node.boundary.read(node.boundary.outputs.indexOf(handle))
                : node.kind === "source"
                  ? node.result
                  : node.cache?.result;
            yield {
                handle,
                identity: node,
                kind: node.kind,
                parent: node.kind === "transform" ? node.primary : undefined,
                operator: node.kind === "transform" ? node.operator : undefined,
                table: result?.status === "ready" ? result.table : undefined,
            };
        }
        for (const [handle, endpoint] of this.#collectors) {
            yield {
                handle,
                identity: endpoint,
                kind: /** @type {const} */ ("collector"),
                parent: endpoint.input,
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

    /** @param {Handle} relation @param {"scheduling" | "lineage" | "activation"} [mode] */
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
            if (node.boundary && mode !== "lineage") {
                // A resident input is a scheduling dependency. Only an
                // external consumer activates its raw export.
                pending.push(...node.boundary.sides);
                if (mode !== "activation" || !node.boundary.source)
                    pending.push(node.boundary.primary);
            } else if (node.kind === "transform") {
                for (const [, input] of node.sides) pending.push(input);
                for (const [, input] of node.parameters) pending.push(input);
                pending.push(node.primary);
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
            /** @type {Result | Resident} */
            let result;
            switch (update.status) {
                case "resident":
                    if (!source.boundary)
                        throw Error(
                            "Resident input requires a deferred source."
                        );
                    result = update;
                    break;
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
                if (node?.boundary?.output !== output) continue;
                const change = node.boundary.complete(completion, revision);
                if (change !== undefined)
                    (evaluation.work ??= new Map()).set(output, change);
            }
        }

        /** @type {Map<Handle, CollectorState>} */
        const changed = new Map();
        // A later attachment to the same input can have different loader context.
        // Share the immutable row index only within this settlement.
        /** @type {Map<Publication, CollectorState>} */
        const published = new Map();
        /** @type {Map<Handle, boolean> | undefined} */
        let progress;
        for (const [handle, endpoint] of this.#collectors) {
            if (suspendedEndpoints?.has(handle)) continue;
            const result = this.#evaluate(endpoint.input, evaluation);
            // Readiness can change while the displayed snapshot stays the same.
            if (evaluation.progress || endpoint.progress || endpoint.delays) {
                const provisional =
                    result.status === "ready" &&
                    (evaluation.progress?.has(endpoint.input) ||
                        !!endpoint.delays?.some((delay) => delay.pending));
                if (provisional !== !!endpoint.progress)
                    (progress ??= new Map()).set(handle, provisional);
            }
            if (result === endpoint.result) continue;

            if (result.status !== "ready") {
                changed.set(handle, result);
                continue;
            }
            let state = published.get(result);
            if (!state) {
                state = Object.freeze({
                    status: "ready",
                    snapshot: snapshot(result.table, result.revision),
                    sharedIds: result.sharedIds,
                });
                published.set(result, state);
            }
            changed.set(handle, state);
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
            if (node.boundary)
                for (const output of node.boundary.outputs)
                    check(handle, output);
            if (node.kind === "source") continue;
            check(handle, node.primary);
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
        if (node.boundary) {
            this.#evaluateDeferred(node.boundary, evaluation);
            return results.get(handle);
        }
        const result =
            node.kind === "source"
                ? node.result
                : this.#runTransform(handle, node, evaluation);
        if (result.status === "resident")
            throw Error("Unbound resident input.");
        results.set(handle, result);
        return result;
    }

    /** @param {DeferredWork} boundary @param {Evaluation} evaluation */
    #evaluateDeferred(boundary, evaluation) {
        const primary = boundary.stopped
            ? pending
            : (boundary.source?.result ??
              this.#evaluate(boundary.primary, evaluation));
        // Keep displaying the last downstream result while the upstream worker
        // is catching up. Speculative input could otherwise publish stale errors.
        const provisional = evaluation.progress?.has(boundary.primary);
        if (!boundary.stopped && !provisional) {
            const change = boundary.advance(
                primary,
                boundary.sides.map((handle) =>
                    this.#current(handle, evaluation)
                ),
                this.#parameters,
                evaluation.revision
            );
            if (change !== undefined)
                (evaluation.work ??= new Map()).set(boundary.output, change);
        }

        boundary.publish(evaluation, provisional);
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
            if (
                node.operator.ready &&
                !node.operator.ready(values, tables, inputs[0].table)
            ) {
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
                    tables,
                    node.projection === "*" ? undefined : node.projection
                );
                result = {
                    status: "ready",
                    table,
                    revision,
                    sharedIds:
                        node.operator.sharedIds?.() ?? inputs[0].sharedIds,
                };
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

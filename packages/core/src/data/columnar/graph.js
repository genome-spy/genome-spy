import { snapshot } from "./collector.js";

/** @typedef {import("./block.js").Table} Table */
/** @typedef {import("./collector.js").Snapshot} Snapshot */
/** @typedef {symbol} Handle */
/** @typedef {Readonly<Record<string, Handle>>} Bindings */
/** @typedef {Readonly<Record<string, unknown>>} Values */
/** @typedef {readonly import("./fields.js").FieldPath[] | null} FieldRequirements Null requests the full row. */
/** @typedef {{initial: unknown, read: (table: Table) => unknown, equals: (previous: any, next: any) => boolean}} ValueOutput */
/**
 * Parameters listed in readinessParameters are used only by ready().
 * Changing them rechecks readiness. Reuse a result that stays ready when
 * the execution inputs are unchanged.
 * @typedef {{name: string, projectInput?: (output: FieldRequirements) => FieldRequirements, outputFields?: readonly string[], parameters?: readonly string[], readinessParameters?: readonly string[], output?: ValueOutput, dictionaryKey?: string, dictionaryOutput?: string, indexedExpressionFields?: readonly string[], traceDictionaryInput?: (field: string) => string | undefined, ready?: (values: Values, sides: Readonly<Record<string, Table>>) => boolean, run: (input: Table, values: Values, sides: Readonly<Record<string, Table>>) => Table}} Operator
 */
/** @typedef {Readonly<{value: unknown, revision: number}>} PublishedValue */
/** @typedef {{status: "ready", table: Table, revision: number, value?: PublishedValue}} Publication */
/** @typedef {Readonly<{status: "failed", origin: Handle, error: unknown, revision: number}>} Failure */
/** @typedef {Publication | Failure | typeof pending} Result */
/** @typedef {{status: "ready", table: Table} | {status: "failed", error: unknown} | typeof pending} SourceUpdate */
/** @typedef {Readonly<{status: "ready", snapshot: Snapshot}> | Failure | typeof pending} CollectorState */
/** @typedef {Readonly<{publication: PublishedValue} & ({status: "ready"} | Failure | typeof pending)>} ValueState */
/** @typedef {Readonly<{collectors: ReadonlyMap<Handle, CollectorState>, values: ReadonlyMap<Handle, ValueState>, replays: ReadonlyMap<Handle, number | null>}>} Settlement */
/** @typedef {{kind: "source", result: Result}} Source */
/** @typedef {{value: unknown}} ParameterValue */
/** @typedef {{revision: number, parameters: ParameterValue[]}} PendingReplay */
/** @typedef {{kind: "transform", primary: Handle, operator: Operator, parameters: [string, Handle][], sides: [string, Handle][], deferred?: {pending?: PendingReplay}, cache?: {dependencies: unknown[], result: Result}}} Transform */
/** @typedef {{results: Map<Handle, Result>, revision: number, replayRequests?: ReadonlyMap<Handle, number>, suspendedEndpoints?: ReadonlySet<Handle>, replays: Map<Handle, number | null>}} Evaluation */

const pending = Object.freeze(/** @type {const} */ ({ status: "pending" }));

/** @param {Handle} origin @param {unknown} error @param {number} revision @returns {Failure} */
function failed(origin, error, revision) {
    return Object.freeze({ status: "failed", origin, error, revision });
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

    /** @type {Map<Handle, {input: Handle, result: Result, state: CollectorState}>} */
    #collectors = new Map();

    #revision = 0;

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
        this.#requireRelation(primary);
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
        for (const [, input] of boundSides) this.#requireRelation(input);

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

    /** @param {Handle} input @param {string} name */
    collect(input, name) {
        this.#requireRelation(input);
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
                node.kind === "source" ? node.result : node.cache?.result;
            yield {
                handle,
                identity: node,
                kind: node.kind,
                parent: node.kind === "transform" ? node.primary : undefined,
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
     * @param {Handle} relation
     */
    *sourceDependencies(relation) {
        const pending = [this.#collectors.get(relation)?.input ?? relation];
        const seen = new Set();
        while (pending.length) {
            const handle = pending.pop();
            if (seen.has(handle)) continue;
            seen.add(handle);
            if (this.#parameters.has(handle)) continue;
            const node = this.#requireRelation(handle);
            if (node.kind === "source") {
                yield handle;
            } else {
                for (const [, input] of node.sides) pending.push(input);
                for (const [, input] of node.parameters) pending.push(input);
                pending.push(node.primary);
            }
        }
    }

    /**
     * Resolve source field requirements for every active endpoint. A fixed
     * input projection bounds what an operator can observe on its primary
     * input. A column exclusion passes through requirements for surviving fields.
     * Other operators and auxiliary inputs can observe the entire row.
     * @returns {Map<Handle, FieldRequirements>}
     */
    sourceFieldRequirements() {
        /** @type {Map<Handle, FieldRequirements>} */
        const required = new Map();
        for (const { input } of this.#collectors.values()) {
            required.set(input, null);
        }
        for (const handle of this.#outputs.keys()) {
            required.set(handle, null);
        }

        /** @type {Map<Handle, FieldRequirements>} */
        const sources = new Map();
        // Relations attach only to existing inputs, so children come first.
        for (const [handle, node] of Array.from(this.#relations).reverse()) {
            const fields = required.get(handle);
            if (fields === undefined) continue;
            if (node.kind === "source") {
                sources.set(handle, fields);
                continue;
            }

            const previous = required.get(node.primary);
            const projection = node.operator.projectInput?.(fields) ?? null;
            if (projection === null) {
                required.set(node.primary, null);
            } else if (previous !== null) {
                required.set(
                    node.primary,
                    previous ? [...previous, ...projection] : projection
                );
            }
            for (const [, input] of node.sides) required.set(input, null);
            for (const [, input] of node.parameters) required.set(input, null);
        }
        return sources;
    }

    /**
     * Apply accepted source and parameter updates and settle every active
     * collector and value output. A replay request admits a particular pending
     * revision. The result reports new replay revisions and cancellations for
     * the host's timers. Changes are available after the full pass.
     * The host can keep new collectors and value outputs pending while it
     * prepares their resources, without blocking existing endpoints.
     * @param {{sources?: ReadonlyMap<Handle, SourceUpdate>, parameters?: ReadonlyMap<Handle, unknown>, replayRequests?: ReadonlyMap<Handle, number>, suspendedEndpoints?: ReadonlySet<Handle>}} [updates]
     * @returns {Settlement}
     */
    settle({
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
        /** @type {Map<Handle, CollectorState>} */
        const changed = new Map();
        for (const [handle, endpoint] of this.#collectors) {
            if (suspendedEndpoints?.has(handle)) continue;
            const result = this.#evaluate(endpoint.input, evaluation);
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
        return { collectors: changed, values, replays: evaluation.replays };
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
            if (node.kind === "source" || removed.has(handle)) continue;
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
        const result =
            node.kind === "source"
                ? node.result
                : this.#runTransform(handle, node, evaluation);
        results.set(handle, result);
        return result;
    }

    /** @param {Handle} handle @param {Transform} node @param {Evaluation} evaluation @returns {Result} */
    #runTransform(handle, node, evaluation) {
        const { revision, replayRequests, replays } = evaluation;
        const primary = this.#evaluate(node.primary, evaluation);
        const sides = node.sides.map(([, input]) =>
            this.#evaluate(input, evaluation)
        );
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
            return cache.result;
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
            result = failed(handle, error, revision);
        }
        node.cache = { dependencies, result };
        return result;
    }
}

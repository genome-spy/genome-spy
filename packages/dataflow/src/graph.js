import { snapshot } from "./collector.js";

/** @typedef {import("./block.js").Table} Table */
/** @typedef {import("./collector.js").Snapshot} Snapshot */
/** @typedef {symbol} Handle */
/** @typedef {Readonly<Record<string, Handle>>} Bindings */
/** @typedef {Readonly<Record<string, unknown>>} Values */
/** @typedef {{name: string, parameters?: readonly string[], run: (input: Table, values: Values, sides: Readonly<Record<string, Table>>) => Table}} Operator */
/** @typedef {{status: "ready", table: Table, revision: number}} Publication */
/** @typedef {Readonly<{status: "failed", origin: Handle, error: unknown, revision: number}>} Failure */
/** @typedef {Publication | Failure | typeof pending} Result */
/** @typedef {{status: "ready", table: Table} | {status: "failed", error: unknown} | typeof pending} SourceUpdate */
/** @typedef {Readonly<{status: "ready", snapshot: Snapshot}> | Failure | typeof pending} CollectorState */
/** @typedef {{kind: "source", result: Result}} Source */
/** @typedef {{kind: "transform", primary: Handle, operator: Operator, parameters: [string, Handle][], sides: [string, Handle][], cache?: {dependencies: unknown[], result: Result}}} Transform */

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
     * @param {{parameters?: Bindings, sides?: Bindings}} [bindings]
     */
    transform(primary, operator, { parameters = {}, sides = {} } = {}) {
        this.#requireRelation(primary);
        const boundParameters = (operator.parameters ?? []).map((name) => {
            const input = parameters[name];
            if (!this.#parameters.has(input)) {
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
        });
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

    /**
     * Apply accepted source and parameter updates and settle every active
     * collector. The returned changes are available after the full pass.
     * @param {{sources?: ReadonlyMap<Handle, SourceUpdate>, parameters?: ReadonlyMap<Handle, unknown>}} [updates]
     * @returns {ReadonlyMap<Handle, CollectorState>}
     */
    settle({ sources = new Map(), parameters = new Map() } = {}) {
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
        /** @type {Map<Handle, CollectorState>} */
        const changed = new Map();
        for (const [handle, endpoint] of this.#collectors) {
            const result = this.#evaluate(endpoint.input, results, revision);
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
        for (const [handle, state] of changed) {
            const endpoint = this.#collectors.get(handle);
            endpoint.result = results.get(endpoint.input);
            endpoint.state = state;
        }
        return changed;
    }

    /**
     * Remove a set of host-owned handles together. Any primary or side input
     * still referenced by a surviving branch must be kept alive.
     * @param {Iterable<Handle>} handles
     */
    dispose(handles) {
        const removed = new Set(handles);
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
        for (const handle of removed) {
            this.#collectors.delete(handle);
            this.#relations.delete(handle);
            this.#parameters.delete(handle);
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

    /** @param {Handle} handle @param {Map<Handle, Result>} results @param {number} revision @returns {Result} */
    #evaluate(handle, results, revision) {
        if (results.has(handle)) return results.get(handle);
        const node = this.#requireRelation(handle);
        const result =
            node.kind === "source"
                ? node.result
                : this.#runTransform(handle, node, results, revision);
        results.set(handle, result);
        return result;
    }

    /** @param {Handle} handle @param {Transform} node @param {Map<Handle, Result>} results @param {number} revision @returns {Result} */
    #runTransform(handle, node, results, revision) {
        const primary = this.#evaluate(node.primary, results, revision);
        const sides = node.sides.map(([, input]) =>
            this.#evaluate(input, results, revision)
        );
        const inputs = [primary, ...sides];
        if (!inputs.every((result) => result.status === "ready")) {
            node.cache = undefined;
            return (
                inputs.find((result) => result.status === "failed") ?? pending
            );
        }

        const params = node.parameters.map(([, input]) =>
            this.#parameters.get(input)
        );
        const dependencies = [...inputs, ...params];
        const cache = node.cache;
        if (
            cache &&
            dependencies.every((value, i) => value === cache.dependencies[i])
        ) {
            return cache.result;
        }

        const values = Object.fromEntries(
            node.parameters.map(([name], i) => [name, params[i].value])
        );
        const tables = Object.fromEntries(
            node.sides.map(([name], i) => [name, inputs[i + 1].table])
        );
        /** @type {Result} */
        let result;
        try {
            const table = node.operator.run(inputs[0].table, values, tables);
            result = { status: "ready", table, revision };
        } catch (error) {
            result = failed(handle, error, revision);
        }
        node.cache = { dependencies, result };
        return result;
    }
}

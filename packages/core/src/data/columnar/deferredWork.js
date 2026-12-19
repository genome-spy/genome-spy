import { failed, pending } from "./graphResult.js";

/** @typedef {import("./graph.js").DeferredRequest} Request */
/** @typedef {import("./graph.js").Result} Result */
/** @typedef {import("./graph.js").WorkChange} WorkChange */

/**
 * One invocation can run while newer demand replaces the waiting request.
 * Keep its last compatible batch available to all consumers between replies.
 */
export default class DeferredWork {
    /** @type {Request | undefined} */
    #active;

    /** @type {Request | undefined} */
    #latest;

    /** @type {import("./graph.js").Outcome | undefined} */
    #reply;

    /** @type {import("./graph.js").Publication[] | import("./graph.js").Failure | typeof pending} */
    #result = pending;

    stopped = false;

    /**
     * @param {symbol} primary
     * @param {symbol} base Backing data for a selection, otherwise the primary input.
     * @param {symbol[]} parameters
     * @param {symbol[]} sides
     * @param {readonly symbol[]} outputs
     */
    constructor(primary, base, parameters, sides, outputs) {
        this.primary = primary;
        this.base = base;
        this.parameters = parameters;
        this.sides = sides;
        this.outputs = outputs;
        this.output = outputs[0];
    }

    get pendingInput() {
        return !!(this.#active && this.#latest);
    }

    get provisional() {
        return !!this.#active && Array.isArray(this.#result);
    }

    /** @param {number} index */
    read(index) {
        return Array.isArray(this.#result) ? this.#result[index] : this.#result;
    }

    /**
     * Hold replies until a consumer pulls the inputs, even across suspension.
     * A transport failure ends the region independently of demand.
     * @param {import("./graph.js").Completion} completion
     * @param {number} revision
     * @returns {WorkChange | undefined}
     */
    complete(completion, revision) {
        if (this.stopped) return;
        if ("fatal" in completion) {
            this.stopped = true;
            this.#active = this.#latest = this.#reply = undefined;
            this.#result = failed(this.output, completion.fatal, revision);
            return { pending: 0 };
        }
        if (this.#active === completion.request)
            this.#reply = completion.outcome;
    }

    /**
     * @param {Result} input
     * @param {Result} base
     * @param {Result[]} sides
     * @param {ReadonlyMap<symbol, import("./graph.js").ParameterValue>} parameters
     * @param {number} revision
     * @returns {WorkChange | undefined}
     */
    advance(input, base, sides, parameters, revision) {
        const latest = this.#latest;
        if (
            input.status !== "ready" ||
            base.status !== "ready" ||
            !sides.every((side) => side.status === "ready")
        ) {
            this.#latest = undefined;
            this.#result =
                [input, base, ...sides].find(
                    (item) => item.status === "failed"
                ) ?? pending;
        } else if (
            latest?.input !== input ||
            latest.base !== base ||
            sides.some((side, i) => side !== latest.sides[i]) ||
            this.parameters.some(
                (handle, i) => parameters.get(handle) !== latest.parameters[i]
            )
        ) {
            this.#latest = {
                input,
                base,
                sides,
                parameters: this.parameters.map((handle) =>
                    parameters.get(handle)
                ),
            };
            if (!Array.isArray(this.#result)) this.#result = pending;
        }

        const next = this.#latest;
        if (!this.#reply && latest === next) return;
        const active = this.#active;
        if (this.#reply) {
            this.#accept(active, this.#reply, revision);
            this.#active = this.#reply = undefined;
        }

        const start = !this.#active && next !== active ? next : undefined;
        if (start) this.#active = start;
        const waiting = next && next !== this.#active;
        return { start, pending: this.#active ? (waiting ? 2 : 1) : 0 };
    }

    /**
     * Parameter and selection changes allow progress. Replacement data
     * invalidates a reply. Only the current request can publish a failure.
     * @param {Request} request
     * @param {import("./graph.js").Outcome} reply
     * @param {number} revision
     */
    #accept(request, reply, revision) {
        const next = this.#latest;
        if (
            request.base !== next?.base ||
            request.sides.some((side, i) => side !== next.sides[i])
        )
            return;
        if (reply.status !== "failed") {
            const tables =
                reply.status === "batch" ? reply.tables : [reply.table];
            if (tables.length === this.outputs.length) {
                this.#result = tables.map((table) => ({
                    status: "ready",
                    table,
                    revision,
                }));
                return;
            }
        }
        if (request === next)
            this.#result = failed(
                this.output,
                reply.status === "failed"
                    ? reply.error
                    : new Error("Incomplete deferred result."),
                revision
            );
    }
}

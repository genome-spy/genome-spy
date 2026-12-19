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

    /** @type {(Result & {workerRevision?:number})[]} */
    #results;

    /** Immutable request order. Undefined selects every output in recipe order.
     * @type {readonly number[] | undefined} */
    #outputIndices;

    stopped = false;

    /** @param {ReturnType<typeof import("./deferredRegion.js").planRegion>} plan */
    constructor(plan) {
        this.primary = plan.primary;
        this.base = plan.selectionBase ?? plan.primary;
        this.parameters = plan.parameters;
        this.sides = plan.sides;
        this.outputs = plan.outputs;
        // The first eligible slot identifies the region even while inactive.
        this.output = plan.outputs[0];
        this.steps = plan.steps.map((step) => step.handle);
        this.#results = this.outputs.map(() => pending);
        this.#outputIndices = plan.outputIndices;
    }

    /** Append once. Running jobs keep their original result mapping.
     * @param {symbol} handle */
    activate(handle) {
        if (!this.#outputIndices) return;
        const index = this.outputs.indexOf(handle);
        if (index < 0)
            throw new Error("Cannot activate an unexported relation.");
        if (!this.#outputIndices.includes(index))
            this.#outputIndices = [...this.#outputIndices, index];
    }

    get pendingInput() {
        return !!(this.#active && this.#latest);
    }

    /** @param {number} index */
    read(index) {
        return this.#results[index];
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
            this.#results.fill(failed(this.output, completion.fatal, revision));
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
            this.#results.fill(
                [input, base, ...sides].find(
                    (item) => item.status === "failed"
                ) ?? pending
            );
        } else if (
            latest?.input !== input ||
            latest.base !== base ||
            latest.outputIndices !== this.#outputIndices ||
            sides.some((side, i) => side !== latest.sides[i]) ||
            this.parameters.some(
                (handle, i) => parameters.get(handle) !== latest.parameters[i]
            )
        ) {
            this.#latest = {
                input,
                base,
                sides,
                outputIndices: this.#outputIndices,
                parameters: this.parameters.map((handle) =>
                    parameters.get(handle)
                ),
            };
            // Only successful results can remain visible during a retry.
            for (const [i, result] of this.#results.entries())
                if (result.status === "failed") this.#results[i] = pending;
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

        // The next demand can predate this reply. Acknowledge only what
        // survived acceptance, in fixed output order, at actual dispatch.
        return {
            start,
            accepted: start
                ? this.#results.map((result) => result.workerRevision)
                : undefined,
            pending: this.#active ? (waiting ? 2 : 1) : 0,
        };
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
        if (reply.status === "failed" && !("step" in reply)) {
            if (request === next)
                this.#results.fill(failed(this.output, reply.error, revision));
            return;
        }

        const results = reply.status === "batch" ? reply.results : [reply];
        if (
            results.length !==
                (request.outputIndices?.length ?? this.outputs.length) ||
            results.some((result, i) => {
                if (result.status === "unchanged") {
                    const previous =
                        this.#results[request.outputIndices?.[i] ?? i];
                    return (
                        previous.workerRevision === undefined ||
                        previous.workerRevision !== result.workerRevision
                    );
                }
                return (
                    result.status === "failed" && !this.steps[result.step - 1]
                );
            })
        ) {
            if (request === next)
                this.#results.fill(
                    failed(
                        this.output,
                        new Error("Invalid deferred result."),
                        revision
                    )
                );
            return;
        }

        for (const [i, result] of results.entries()) {
            const index = request.outputIndices?.[i] ?? i;
            // An older request may still advance its successful outputs.
            if (result.status === "ready")
                this.#results[index] = { ...result, revision };
            else if (result.status === "failed" && request === next)
                this.#results[index] = failed(
                    this.steps[result.step - 1],
                    result.error,
                    revision
                );
        }
    }
}

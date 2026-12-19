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

    /** @type {readonly number[]} */
    #outputIndices = [];

    stopped = false;

    /**
     * @param {ReturnType<typeof import("./deferredRegion.js").planRegion>} plan
     * @param {import("./graph.js").Source} [source] Direct input when this region owns the source.
     */
    constructor(plan, source) {
        this.primary = plan.primary;
        this.source = source;
        this.parameters = plan.parameters;
        this.sides = plan.sides;
        this.outputs = plan.outputs;
        // The first eligible slot identifies the region even while inactive.
        this.output = plan.outputs[0];
        this.steps = plan.steps.map((step) => step.handle);
        this.#results = this.outputs.map(() => pending);
    }

    /** Append once. Running jobs keep their original result mapping.
     * @param {symbol} handle */
    activate(handle) {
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
            return null;
        }
        if (this.#active === completion.request)
            this.#reply = completion.outcome;
    }

    /**
     * @param {Result | import("./graph.js").Resident} input
     * @param {Result[]} sides
     * @param {ReadonlyMap<symbol, import("./graph.js").ParameterValue>} parameters
     * @param {number} revision
     * @returns {WorkChange | undefined}
     */
    advance(input, sides, parameters, revision) {
        const latest = this.#latest;
        if (input.status !== "ready" && input.status !== "resident") {
            this.#latest = undefined;
            this.#results.fill(input);
        } else if (
            latest?.input !== input ||
            latest.outputIndices !== this.#outputIndices ||
            sides.some((side, i) => side !== latest.sides[i]) ||
            this.parameters.some(
                (handle, i) => parameters.get(handle) !== latest.parameters[i]
            )
        ) {
            this.#latest = {
                input,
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
        const active = this.#active;
        if (this.#reply) {
            this.#accept(active, this.#reply, revision);
            this.#active = this.#reply = undefined;
        } else if (active || latest === next) {
            // A running job needs no message when the waiting input changes.
            return;
        }

        if (!next || next === active) return null;
        this.#active = next;
        // Queued demand can predate acceptance of the preceding reply.
        return {
            start: next,
            accepted: this.#results.map((result) => result.workerRevision),
        };
    }

    /**
     * Parameter changes allow progress. Replacement data
     * invalidates a reply. Only the current request can publish a failure.
     * @param {Request} request
     * @param {import("./graph.js").Outcome} reply
     * @param {number} revision
     */
    #accept(request, reply, revision) {
        const next = this.#latest;
        if (
            request.input !== next?.input ||
            request.sides.some((side, i) => side !== next.sides[i])
        )
            return;
        if (reply.status === "failed" && !("step" in reply)) {
            if (request === next)
                this.#results.fill(failed(this.output, reply.error, revision));
            return;
        }

        const { outputIndices } = request;
        const results = reply.status === "batch" ? reply.results : [reply];
        if (
            results.length !== outputIndices.length ||
            results.some((result, i) => {
                if (result.status === "failed")
                    return !this.steps[result.step - 1];
                if (result.status === "side")
                    return request.sides[result.side]?.status !== "failed";
                if (result.status !== "unchanged") return false;
                const previous = this.#results[outputIndices[i]];
                return (
                    previous.workerRevision === undefined ||
                    previous.workerRevision !== result.workerRevision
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
            const index = outputIndices[i];
            // An older request may still advance its successful outputs.
            if (result.status === "ready")
                this.#results[index] = { ...result, revision };
            else if (request !== next) continue;
            else if (result.status === "pending")
                this.#results[index] = pending;
            else if (result.status === "side")
                this.#results[index] = request.sides[result.side];
            else if (result.status === "failed")
                this.#results[index] = failed(
                    this.steps[result.step - 1],
                    result.error,
                    revision
                );
        }
    }
}

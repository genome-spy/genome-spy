import { displayable, failed, pending } from "./graphResult.js";

/** @typedef {import("./graph.js").Result} Result */
/** @typedef {import("./graph.js").Publication} Publication */
/** @typedef {import("./graph.js").Resident} Resident */
/** @typedef {import("./graph.js").ParameterValue} ParameterValue */
/** @typedef {import("./table.js").Table} Table */
/** @typedef {Readonly<{input: Publication | Resident, outputIndices:readonly number[], parameters: readonly ParameterValue[], sides: readonly Result[]}>} Request */
/** @typedef {{status:"failed", step:number, error:unknown}} StepFailure */
/** @typedef {{status:"ready", table:Table, workerRevision?:number} | {status:"unchanged", workerRevision:number} | StepFailure | {status:"side", side:number} | typeof pending} ExportResult */
/** @typedef {readonly ExportResult[] | {error:unknown}} Outcome */
/** @typedef {{request: Request, outcome: Outcome} | {fatal: unknown}} Completion */
/** @typedef {readonly (number | undefined)[]} AcceptedRevisions */
/** @typedef {{start: Request, accepted: AcceptedRevisions}} Dispatch */
/** An entry dispatches a job or marks the region idle. Queued demand stays internal.
 * @typedef {Dispatch | null} WorkChange */

/**
 * One invocation can run while newer demand replaces the waiting request.
 * Keep its last compatible batch available to all consumers between replies.
 */
export default class DeferredWork {
    /** @type {Request | undefined} */
    #active;

    /** @type {Request | undefined} */
    #latest;

    /** @type {Outcome | undefined} */
    #reply;

    /** @type {(Result & {workerRevision?:number})[]} */
    #results;

    /** @type {readonly number[]} */
    #outputIndices = [];

    stopped = false;

    /**
     * @param {{primary:symbol, source?:import("./graph.js").Source, parameters:symbol[], sides:symbol[], outputs:symbol[], steps:symbol[]}} plan
     */
    constructor(plan) {
        this.primary = plan.primary;
        this.source = plan.source;
        this.parameters = plan.parameters;
        this.sides = plan.sides;
        this.outputs = plan.outputs;
        // The first eligible slot identifies the region even while inactive.
        this.output = plan.outputs[0];
        this.steps = plan.steps;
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
     * @param {import("./graph.js").Evaluation} evaluation
     * @param {boolean} provisional
     */
    publish(evaluation, provisional) {
        // A single pull settles all exports, including temporarily unobserved ones.
        for (const [index, handle] of this.outputs.entries()) {
            const result = this.#results[index];
            evaluation.results.set(
                handle,
                provisional ? displayable(result) : result
            );
            if ((this.pendingInput || provisional) && result.status === "ready")
                (evaluation.progress ??= new Set()).add(handle);
        }
    }

    /**
     * Hold replies until a consumer pulls the inputs, even across suspension.
     * A transport failure ends the region independently of demand.
     * @param {Completion} completion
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
     * @param {Result | Resident} input
     * @param {Result[]} sides
     * @param {ReadonlyMap<symbol, ParameterValue>} parameters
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
            // Retaining old IDs would let a new selection highlight a different
            // record in this worker's previous result.
            for (const [i, result] of this.#results.entries())
                if (
                    result.status === "failed" ||
                    (result.status === "ready" && result.sharedIds?.expired)
                )
                    this.#results[i] = pending;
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
     * @param {Outcome} reply
     * @param {number} revision
     */
    #accept(request, reply, revision) {
        const next = this.#latest;
        if (
            request.input !== next?.input ||
            request.sides.some((side, i) => side !== next.sides[i])
        )
            return;
        if ("error" in reply) {
            if (request === next)
                this.#results.fill(failed(this.output, reply.error, revision));
            return;
        }

        const { outputIndices } = request;
        if (
            reply.length !== outputIndices.length ||
            reply.some((result, i) => {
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

        for (const [i, result] of reply.entries()) {
            const index = outputIndices[i];
            // An older request may still advance its successful outputs.
            if (result.status === "ready")
                this.#results[index] = {
                    ...result,
                    revision,
                    sharedIds:
                        request.input.status === "ready"
                            ? request.input.sharedIds
                            : undefined,
                };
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

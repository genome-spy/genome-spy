/** @typedef {import("../src/data/columnar/graph.js").Completion} Completion */

/**
 * Paired spans share one brush and input lifetime. Holding both replies
 * also keeps the next sampling point aligned during a continuous interaction.
 * @param {symbol[]} outputs
 * @param {(batch:ReadonlyMap<symbol,Completion>)=>void} publish
 */
export function pairReplies(outputs, publish) {
    /** @type {Map<symbol,Exclude<Completion,{fatal:unknown}>>} */
    let waiting = new Map();
    let stopped = false;

    /** @param {unknown} fatal */
    function stop(fatal) {
        stopped = true;
        waiting.clear();
        publish(new Map(outputs.map((handle) => [handle, { fatal }])));
    }

    /** @param {symbol} output @param {Completion} reply */
    function finish(output, reply) {
        if (stopped) return;
        if ("fatal" in reply) return stop(reply.fatal);
        waiting.set(output, reply);
        if (waiting.size < outputs.length) return;

        // Each transform has its own parameter handle. The scoped value on
        // the host is shared, unlike the cloned values inside the workers.
        const brush = reply.request.parameters[0].value;
        for (const item of waiting.values()) {
            if (item.request.parameters[0].value !== brush)
                return stop(
                    new Error(
                        "Cannot publish results for different brushes together."
                    )
                );
        }

        // If either computation failed, reject the pair. The graph can still
        // ignore a superseded failure and request the latest brush.
        const failed = waiting
            .values()
            .find((item) => item.outcome.status === "failed");
        const batch = waiting;
        waiting = new Map();
        if (failed?.outcome.status === "failed") {
            // A step number belongs only to its own recipe.
            const { error } = failed.outcome;
            for (const [handle, { request, outcome }] of batch)
                if (outcome.status !== "failed")
                    batch.set(handle, {
                        request,
                        outcome: { status: "failed", error },
                    });
        }
        publish(batch);
    }

    /** A removed peer cannot complete its half. Release surviving work once
     * the binding has finished disposing the subtree.
     * @param {symbol} removed
     */
    function remove(removed) {
        stopped = true;
        waiting.delete(removed);
        if (waiting.size) {
            const batch = waiting;
            waiting = new Map();
            globalThis.queueMicrotask(() => publish(batch));
        }
    }
    return { finish, remove };
}

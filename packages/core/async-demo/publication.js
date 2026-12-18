/** @typedef {import("../src/data/columnar/graph.js").Completion} Completion */

/**
 * Fixed sibling spans share one brush and input lifetime. Holding both replies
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
    return (output, reply) => {
        if (stopped) return;
        if ("fatal" in reply) return stop(reply.fatal);
        waiting.set(output, reply);
        if (waiting.size < outputs.length) return;

        // Each transform has its own parameter handle. The scoped value on
        // the host is shared, unlike the cloned values inside the workers.
        const brush = reply.request.parameter.value;
        for (const item of waiting.values()) {
            if (item.request.parameter.value !== brush)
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
        if (failed) {
            for (const [handle, { request }] of batch)
                batch.set(handle, { request, outcome: failed.outcome });
        }
        publish(batch);
    };
}

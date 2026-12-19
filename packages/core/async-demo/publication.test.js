import { expect, test, vi } from "vitest";
import { pairReplies } from "./publication.js";

/** @param {object} brush @returns {import("../src/data/columnar/graph.js").DeferredRequest} */
function request(brush) {
    /** @type {import("../src/data/columnar/graph.js").Publication} */
    const base = { status: "ready", table: [], revision: 1 };
    return { base, input: base, parameters: [{ value: brush }], sides: [] };
}

test("a failed computation rejects both members and the next pair can still advance", () => {
    const [x, y] = [Symbol(), Symbol()];
    const publish = vi.fn();
    const { finish } = pairReplies([x, y], publish);
    const brush = {};
    const failed = /** @type {const} */ ({
        status: "failed",
        step: 2,
        error: new Error("depth failed"),
    });
    const ready =
        /** @type {import("../src/data/columnar/graph.js").Outcome} */ ({
            status: "ready",
            table: [],
        });
    finish(y, { request: request(brush), outcome: failed });
    expect(publish).not.toHaveBeenCalled();
    finish(x, { request: request(brush), outcome: ready });
    const next = {};
    finish(x, { request: request(next), outcome: ready });
    finish(y, { request: request(next), outcome: ready });
    expect(
        publish.mock.calls.map(([batch]) => [
            batch.get(x).outcome,
            batch.get(y).outcome,
        ])
    ).toEqual([
        [{ status: "failed", error: failed.error }, failed],
        [ready, ready],
    ]);
});

test("distinct brush identities stop the pair even when the bounds are equal", () => {
    const x = Symbol(),
        y = Symbol();
    const publish = vi.fn();
    const { finish } = pairReplies([x, y], publish);
    for (const output of [x, y])
        finish(output, {
            request: request({ x: [1, 2] }),
            outcome: { status: "ready", table: [] },
        });
    finish(x, { fatal: new Error("late error") });
    expect(publish).toHaveBeenCalledTimes(1);
    const [batch] = publish.mock.calls[0];
    expect(batch.get(x).fatal).toBeInstanceOf(Error);
    expect(batch.get(y).fatal).toBe(batch.get(x).fatal);
});

test("removing a slow member releases its waiting peer after teardown and retires late replies", async () => {
    const x = Symbol(),
        y = Symbol();
    const publish = vi.fn();
    const { finish, remove } = pairReplies([x, y], publish);
    const brush = {};
    finish(x, {
        request: request(brush),
        outcome: { status: "ready", table: [] },
    });
    remove(y);
    expect(publish).not.toHaveBeenCalled();
    await Promise.resolve();
    finish(y, { fatal: new Error("retired") });
    expect(publish).toHaveBeenCalledTimes(1);
    expect(Array.from(publish.mock.calls[0][0].keys())).toEqual([x]);
});

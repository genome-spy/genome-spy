import { expect, test } from "vitest";
import { BLOCK_SIZE } from "../columnar/kernels/identifierAllocator.js";
import { createTableProcessor } from "./tableRunner.js";

/** @param {number} length @returns {import("../columnar/block.js").Table} */
function rows(length) {
    return [{ key: null, blocks: [{ length, columns: {} }] }];
}

test("batch ID requests, isolate exhaustion and resume only waiting outputs", () => {
    const compute = createTableProcessor();
    /** @param {import("./tableRunner.js").TableMessage} message */
    function send(message) {
        const { transfer, ...reply } = compute(structuredClone(message));
        return structuredClone("outcome" in reply ? reply.outcome : reply, {
            transfer,
        });
    }

    /** @type {import("./tableRunner.js").TableInput} */
    const job = {
        parameterUpdates: new Map(),
        sides: [],
        accepted: [],
        outputIndices: [0, 1],
    };
    // Two producers and a third reader that will subscribe later.
    const request = send({
        ...job,
        table: rows(BLOCK_SIZE + 1),
        recipe: {
            parameterCount: 3,
            sideCount: 0,
            outputs: [1, 2, 3],
            steps: [0, 1, 2].map((blocks) => ({
                parent: 0,
                parameters: { blocks },
                sides: {},
                operation: { type: "identifier", preserveExisting: false },
            })),
        },
    });
    expect(request).toEqual({ blockRequests: [2, 2] });
    const first = send({ grants: [1, undefined] });
    expect(first).toMatchObject([
        { status: "ready" },
        { status: "failed", step: 2, error: expect.any(RangeError) },
    ]);

    // A smaller replacement fits in the remaining space.
    expect(send({ ...job, table: rows(1) })).toEqual({ blockRequests: [1] });
    const next = send({ grants: [3] });
    if (!Array.isArray(next)) throw Error("Expected completed tables");
    const accepted = next.map((result) => {
        if (result.status !== "ready") throw Error("Expected a ready table");
        return result.workerRevision;
    });
    expect(send({ ...job, accepted, outputIndices: [0, 1, 2] })).toEqual({
        blockRequests: [1],
    });
    expect(send({ grants: [4] })).toMatchObject([
        { status: "unchanged" },
        { status: "unchanged" },
        { status: "ready" },
    ]);
});

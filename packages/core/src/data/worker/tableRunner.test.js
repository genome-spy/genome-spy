import { expect, test, vi } from "vitest";
import { BLOCK_SIZE } from "../columnar/kernels/identifierAllocator.js";
import { createTableProcessor } from "./tableRunner.js";

/** @param {number} length @returns {import("../columnar/table.js").Table} */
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

test.each(["summary only", "reserved", "encoded", "late encoded"])(
    "expansion planning with %s outputs",
    (mode) => {
        const expose = mode !== "summary only";
        // Put the active summary second in the recipe to distinguish slots from subscription order.
        const read = vi.fn(() => "GT");
        const seq = Object.defineProperty([""], 0, { get: read });
        // FlattenSequence needs collector opt-in to omit seq while only the
        // named summary is active. FlattenCigar can omit it under either policy.
        const late = mode === "late encoded";
        const columns = { start: [1], cigar: ["1M1I"], sequence: ["AC"], seq };
        /** @param {string} field @returns {import("./region.js").OutputRequest} */
        const request = (field, named = false) => ({
            domains: [],
            projection: { named, fields: new Set([field]) },
        });
        const bindings = { parameters: {}, sides: {} };
        const compute = createTableProcessor();
        /** @type {Omit<import("./tableRunner.js").TableInput, "outputIndices">} */
        const job = { parameterUpdates: new Map(), sides: [], accepted: [] };
        const initial = compute({
            ...job,
            outputIndices: [expose ? 1 : 0],
            table: [{ key: null, blocks: [{ length: 1, columns }] }],
            recipe: {
                parameterCount: 0,
                sideCount: 0,
                outputs: expose ? [1, 2] : [2],
                requests: late
                    ? [request("seq"), request("count", true)]
                    : mode === "encoded"
                      ? [{ domains: [] }, request("count")]
                      : undefined,
                steps: [
                    {
                        parent: 0,
                        ...bindings,
                        operation: {
                            type: late ? "flattenSequence" : "flattenCigar",
                        },
                    },
                    {
                        parent: 1,
                        ...bindings,
                        operation: { type: "aggregate" },
                    },
                ],
            },
        });
        expect(initial).toMatchObject({
            outcome: [{ table: [{ blocks: [{ columns: { count: [2] } }] }] }],
        });
        if (mode === "reserved") expect(read).toHaveBeenCalled();
        else expect(read).not.toHaveBeenCalled();
        if (!expose) return;
        expect(compute({ ...job, outputIndices: [1, 0] })).toMatchObject({
            outcome: [
                expect.anything(),
                { table: [{ blocks: [{ columns: { seq: ["GT", "GT"] } }] }] },
            ],
        });
    }
);

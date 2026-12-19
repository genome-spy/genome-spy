import { expect, test } from "vitest";
import { packRows } from "./fromRows.js";
import { Graph } from "./graph.js";
import { createValues } from "./transforms/values.js";

/** @param {number} value @returns {Extract<import("./graph.js").SourceUpdate, { status: "ready" }>} */
function input(value) {
    return {
        status: "ready",
        table: [{ key: null, blocks: [packRows([{ value }])] }],
    };
}

test("finds unique sources through side relations and produced values", () => {
    const graph = new Graph();
    const rows = graph.source("rows");
    const lookup = graph.source("lookup");
    const settings = graph.source("settings");
    const host = graph.parameter("host", 0);
    const value = graph.transform(settings, createValues({ field: "value" }));
    const output = graph.transform(
        rows,
        {
            name: "consumer",
            parameters: ["value", "host"],
            run: (table) => table,
        },
        {
            sides: { lookup, shared: rows },
            parameters: { value, host },
        }
    );
    const sources = [...graph.sourceDependencies(output)];
    expect(sources).toHaveLength(3);
    expect(sources).toEqual(expect.arrayContaining([rows, lookup, settings]));
});

test("settles a successful sibling when a child fails, and invalidates both on shared failure", () => {
    const graph = new Graph();
    const source = graph.source("source");
    const shared = graph.parameter("fail", false);
    const child = graph.parameter("fail", false);
    const error = new Error("Failed computation");
    /** @type {import("./graph.js").Operator} */
    const operator = {
        name: "mayFail",
        parameters: ["fail"],
        run(table, { fail }) {
            if (fail) throw error;
            return table;
        },
    };
    const common = graph.transform(source, operator, {
        parameters: { fail: shared },
    });
    const branch = graph.transform(common, operator, {
        parameters: { fail: child },
    });
    // Register the failing child first so execution order cannot mask the test.
    const right = graph.collect(branch, "right");
    const left = graph.collect(common, "left");
    expect(graph.read(left).status).toBe("pending");

    const initial = graph
        .settle({ sources: new Map([[source, input(1)]]) })
        .collectors.get(right);
    const { collectors: failed } = graph.settle({
        sources: new Map([[source, input(2)]]),
        parameters: new Map([[child, true]]),
    });
    expect(failed.get(right)).toMatchObject({
        status: "failed",
        origin: branch,
        error,
    });
    const successful = failed.get(left);
    expect(successful.status).toBe("ready");
    if (successful.status !== "ready" || initial.status !== "ready")
        throw new Error("Expected two snapshots.");
    expect(successful.snapshot.readRow(0)).toEqual({ value: 2 });
    expect(initial.snapshot.readRow(0)).toEqual({ value: 1 });
    expect(graph.read(left)).toBe(successful);

    graph.settle({ parameters: new Map([[shared, true]]) });
    expect(graph.read(left)).toMatchObject({
        status: "failed",
        origin: common,
    });
    expect(graph.read(right)).toBe(graph.read(left));

    const { collectors: recovered } = graph.settle({
        parameters: new Map([
            [shared, false],
            [child, false],
        ]),
    });
    expect(recovered.get(right)).toMatchObject({
        status: "ready",
        snapshot: { rowCount: 1 },
    });
    expect(recovered.get(left)).toMatchObject({
        status: "ready",
        snapshot: { rowCount: 1 },
    });
    expect(
        graph.settle({ parameters: new Map([[child, false]]) }).collectors.size
    ).toBe(0);
});

test("replays a derived side relation and disposes a branch with shared input", () => {
    const graph = new Graph();
    const primary = graph.source("primary");
    const foreign = graph.source("foreign");
    const derived = graph.transform(foreign, {
        name: "derive",
        run: (table) => table,
    });
    const relation = graph.transform(
        primary,
        {
            name: "readSide",
            run(_table, _values, { lookup }) {
                return lookup;
            },
        },
        { sides: { lookup: derived } }
    );
    const dependent = graph.collect(relation, "dependent");
    const independent = graph.collect(primary, "independent");
    expect(() => graph.defer({ members: new Set([relation]) })).toThrow(
        /direct sources/
    );
    expect(() => graph.dispose([derived])).toThrow(/while.*uses it/i);

    graph.settle({ sources: new Map([[primary, input(1)]]) });
    expect(graph.read(dependent).status).toBe("pending");
    const { collectors: changes } = graph.settle({
        sources: new Map([[foreign, input(4)]]),
    });
    expect([...changes.keys()]).toEqual([dependent]);
    const next = graph
        .settle({ sources: new Map([[foreign, input(6)]]) })
        .collectors.get(dependent);
    if (next.status !== "ready")
        throw new Error("Expected the replacement side input.");
    expect(next.snapshot.readRow(0)).toEqual({ value: 6 });

    const error = new Error("File failed to load");
    graph.settle({
        sources: new Map([[foreign, { status: "failed", error }]]),
    });
    expect(graph.read(dependent)).toMatchObject({
        status: "failed",
        origin: foreign,
        error,
    });
    graph.settle({ sources: new Map([[foreign, { status: "pending" }]]) });
    expect(graph.read(dependent).status).toBe("pending");
    graph.settle({
        sources: new Map([[foreign, { status: "ready", table: [] }]]),
    });
    expect(graph.read(dependent)).toMatchObject({
        status: "ready",
        snapshot: { rowCount: 0 },
    });

    graph.dispose([dependent, relation, derived, foreign]);
    expect(() => graph.read(dependent)).toThrow(/unknown collector/i);
    const attached = graph.collect(primary, "attached");
    expect([...graph.settle().collectors.keys()]).toEqual([attached]);
    const { collectors: replacement } = graph.settle({
        sources: new Map([[primary, input(7)]]),
    });
    expect([...replacement.keys()]).toEqual([independent, attached]);
});

/**
 * @param {symbol} output
 * @param {import("./graph.js").DeferredRequest} request
 * @param {import("./graph.js").Outcome} outcome
 * @returns {Map<symbol, import("./graph.js").Completion>}
 */
function reply(output, request, outcome) {
    return new Map([[output, { request, outcome }]]);
}

// Keep both host edges so this also exercises a local child and an independent sibling.
function deferredBranch() {
    const graph = new Graph();
    const source = graph.source("rows");
    const brush = graph.parameter("brush", 1);
    const remote = {
        name: "remote",
        run() {
            throw new Error("Unexpected host evaluation");
        },
    };
    const first = graph.transform(
        source,
        { ...remote, parameters: ["brush"] },
        { parameters: { brush } }
    );
    const last = graph.transform(first, remote);
    graph.defer({ first, last });
    const sibling = graph.collect(source, "sibling");
    const local = graph.transform(last, {
        name: "local",
        run: (table) => table,
    });
    const result = graph.collect(local, "result");

    const { work } = graph.settle({
        sources: new Map([[source, input(1)]]),
    });
    function value() {
        const state = graph.read(result);
        if (state.status !== "ready")
            throw new Error("Expected a visible result");
        return state.snapshot.readRow(0).value;
    }
    return {
        graph,
        source,
        brush,
        first,
        output: last,
        local,
        result,
        sibling,
        request: work.get(last).start,
        value,
    };
}

test("continuous brush changes publish progress and run only the latest waiting position", () => {
    const { graph, output, brush, result, sibling, request, value } =
        deferredBranch();
    expect(graph.read(sibling).status).toBe("ready");
    expect(graph.read(result).status).toBe("pending");
    const move = (/** @type {number} */ x) =>
        graph.settle({ parameters: new Map([[brush, x]]) });
    expect(move(2).work.get(output)).toEqual({ pending: 2 });
    expect(move(3).work.get(output)).toEqual({ pending: 2 });

    // Include a gesture in the same pass as the first completion.
    const next = graph
        .settle({
            parameters: new Map([[brush, 4]]),
            completions: reply(output, request, input(10)),
        })
        .work.get(output).start;
    expect(next.parameters[0].value).toBe(4);
    expect(value()).toBe(10);
    const displayed = graph.read(result);
    move(5);
    expect(graph.read(result)).toBe(displayed);

    const last = graph
        .settle({
            completions: reply(output, next, input(40)),
        })
        .work.get(output).start;
    expect(last.parameters[0].value).toBe(5);
    expect(value()).toBe(40);
    const done = graph.settle({
        completions: reply(output, last, input(50)),
    });
    expect(done.work.get(output)).toEqual({ pending: 0 });
    expect(value()).toBe(50);

    // A duplicate late message cannot move the count backwards.
    graph.settle({ completions: reply(output, next, input(40)) });
    expect(value()).toBe(50);
    const other = graph.parameter("unrelated", 0);
    expect(
        graph.settle({ parameters: new Map([[other, 1]]) }).work
    ).toBeUndefined();
    expect(move(6).work.get(output).start.parameters[0].value).toBe(6);
    expect(value()).toBe(50);
});

test("a live parameter waits for its delayed counterpart through a cached projection", () => {
    const { graph, local, output, brush, request, value } = deferredBranch();
    const sums = /** @type {number[]} */ ([]);
    const add = graph.transform(
        local,
        {
            name: "add",
            parameters: ["brush"],
            run(table, params) {
                sums.push(
                    Number(table[0].blocks[0].columns.value[0]) +
                        Number(params.brush)
                );
                return table;
            },
        },
        { parameters: { brush } }
    );
    const sum = graph.collect(add, "sum");
    graph.settle({ completions: reply(output, request, input(1)) });
    const next = graph
        .settle({ parameters: new Map([[brush, 2]]) })
        .work.get(output).start;
    expect(graph.read(sum).status).toBe("pending");
    expect(value()).toBe(1);
    graph.settle({ parameters: new Map([[brush, 3]]) });
    const last = graph
        .settle({ completions: reply(output, next, input(2)) })
        .work.get(output).start;
    expect(value()).toBe(2);
    expect(graph.read(sum).status).toBe("pending");
    graph.settle({ completions: reply(output, last, input(3)) });
    expect(sums).toEqual([2, 6]);
});

test("rejects value publication over delayed data in either binding order", () => {
    const { graph, local } = deferredBranch();
    const values = createValues({ field: "value" });
    expect(() => graph.transform(local, values)).toThrow(/publish values/);

    const data = graph.source("data");
    const side = graph.transform(data, { name: "side", run: (t) => t });
    const join = graph.transform(
        data,
        { name: "join", run: (t) => t },
        { sides: { side } }
    );
    graph.transform(join, values);
    expect(() => graph.defer({ members: new Set([side]) })).toThrow(
        /publish values/
    );
});

test("a local filter can advance the display only for the same backing data", () => {
    const graph = new Graph();
    const source = graph.source("rows");
    const brush = graph.parameter("brush", true);
    const filter = graph.transform(
        source,
        {
            name: "filter",
            parameters: ["brush"],
            run: (table, { brush }) =>
                brush
                    ? table
                    : [
                          {
                              key: null,
                              blocks: [
                                  {
                                      ...table[0].blocks[0],
                                      selection: new Uint32Array(0),
                                  },
                              ],
                          },
                      ],
        },
        { parameters: { brush } }
    );
    const count = graph.transform(filter, {
        name: "aggregate",
        run() {
            throw new Error("Unexpected host evaluation");
        },
    });
    graph.defer({ first: count, last: count, selectedInput: true });
    const result = graph.collect(count, "count");
    const rows = new Map([[source, input(1)]]);
    const request = graph.settle({ sources: rows }).work.get(count).start;
    const next = graph
        .settle({
            parameters: new Map([[brush, false]]),
            completions: reply(count, request, input(1)),
        })
        .work.get(count).start;
    const displayed = graph.read(result);
    expect(displayed.status).toBe("ready");
    expect(next.base).toBe(request.base);
    expect(next.input.table[0].blocks[0].selection).toHaveLength(0);

    // Re-publishing identical rows must still invalidate the selection in flight.
    const replacement = graph
        .settle({
            sources: rows,
            completions: reply(count, next, input(0)),
        })
        .work.get(count).start;
    expect(graph.read(result)).toBe(displayed);
    graph.settle({ completions: reply(count, replacement, input(0)) });
    const settled = graph.read(result);
    expect(
        settled.status === "ready" && settled.snapshot.readRow(0).value
    ).toBe(0);
});

test("a retained count is visible but cannot join with replacement rows", () => {
    const { graph, output, source, local, request, value } = deferredBranch();
    const join = graph.transform(
        source,
        { name: "join", run: (table) => table },
        { sides: { count: local } }
    );
    const joined = graph.collect(join, "joined");
    graph.settle({ completions: reply(output, request, input(10)) });
    expect(graph.read(joined).status).toBe("ready");

    const replacement = graph
        .settle({ sources: new Map([[source, input(2)]]) })
        .work.get(output).start;
    expect(value()).toBe(10);
    expect(graph.read(joined).status).toBe("pending");
    graph.settle({ completions: reply(output, replacement, input(30)) });
    expect(value()).toBe(30);
    expect(graph.read(joined).status).toBe("ready");
});

test("a superseded failure leaves the display intact and a current failure can recover to empty", () => {
    const { graph, output, brush, result, request, value } = deferredBranch();
    graph.settle({ completions: reply(output, request, input(10)) });
    const old = graph
        .settle({ parameters: new Map([[brush, 2]]) })
        .work.get(output).start;
    const error = new Error("worker failure");
    const outcome = /** @type {const} */ ({ status: "failed", error });
    const current = graph
        .settle({
            parameters: new Map([[brush, 3]]),
            completions: reply(output, old, outcome),
        })
        .work.get(output).start;
    expect(value()).toBe(10);
    graph.settle({ completions: reply(output, current, outcome) });
    expect(graph.read(result)).toMatchObject({
        status: "failed",
        origin: output,
        error,
    });
    const retry = graph
        .settle({ parameters: new Map([[brush, 4]]) })
        .work.get(output).start;
    graph.settle({
        completions: reply(output, retry, { status: "ready", table: [] }),
    });
    expect(graph.read(result)).toMatchObject({
        status: "ready",
        snapshot: { rowCount: 0 },
    });
});

test("disposal retires a pending branch and preserves the shared input", () => {
    const { graph, output, first, local, result, sibling, request } =
        deferredBranch();
    graph.dispose([first, output, local, result]);
    expect(
        graph.settle({
            completions: reply(output, request, input(4)),
        }).collectors.size
    ).toBe(0);
    expect(graph.read(sibling).status).toBe("ready");
});

test("a reply received during suspension is consumed when demand resumes", () => {
    const { graph, output, result, request, value, brush } = deferredBranch();
    const suspendedEndpoints = new Set([result]);
    graph.settle({
        suspendedEndpoints,
        completions: reply(output, request, input(10)),
    });
    const changed = graph.settle({
        suspendedEndpoints,
        parameters: new Map([[brush, 2]]),
    });
    expect(changed.work).toBeUndefined();
    const resumed = graph.settle();
    expect(value()).toBe(10);
    expect(resumed.work.get(output).start.parameters[0].value).toBe(2);
});

test("a stopped runner fails its branch without stranding the queue or blocking siblings", () => {
    const { graph, output, result, request, brush, source, sibling } =
        deferredBranch();
    graph.settle({ parameters: new Map([[brush, 2]]) });
    const fatal = new Error("worker stopped");
    expect(
        graph
            .settle({ completions: new Map([[output, { fatal }]]) })
            .work.get(output)
    ).toEqual({
        pending: 0,
    });
    const after = graph.settle({
        sources: new Map([[source, input(3)]]),
        completions: reply(output, request, input(10)),
    });
    expect(after.work).toBeUndefined();
    expect(after.collectors.get(sibling).status).toBe("ready");
    expect(graph.read(result)).toMatchObject({
        status: "failed",
        error: fatal,
    });
});

test("a private deferred source cannot leak to existing or newly attached consumers", () => {
    const graph = new Graph();
    const source = graph.source("window");
    const other = graph.source("other");
    /** @type {import("./graph.js").Operator} */
    const op = { name: "identity", run: (table) => table };
    const output = graph.transform(source, op);
    const lookup = () =>
        graph.transform(other, op, { sides: { lookup: source } });
    const existing = lookup();
    const place = () =>
        graph.defer({ first: output, last: output, exclusiveSource: true });
    expect(place).toThrow(/private deferred source/);
    graph.dispose([existing]);
    place();
    expect(lookup).toThrow(/private deferred source/);
    expect(() => graph.collect(source, "raw")).toThrow(
        /private deferred source/
    );
    const collector = graph.collect(output, "public");
    expect(() => graph.dispose([collector, output])).toThrow(
        /while .*window.* uses/
    );
    graph.dispose([collector, output, source]);
});

test("a deferred batch captures scoped parameters and rejects obsolete lookup results", () => {
    const graph = new Graph();
    const source = graph.source("rows");
    const lookup = graph.source("lookup");
    const left = graph.parameter("limit", 1);
    const right = graph.parameter("limit", 2);
    const remote = {
        name: "remote",
        run() {
            throw new Error("Host execution");
        },
    };
    const shared = graph.transform(source, remote);
    const filter = { ...remote, parameters: ["limit"] };
    const a = graph.transform(shared, filter, { parameters: { limit: left } });
    const b = graph.transform(shared, filter, {
        parameters: { limit: right },
        sides: { lookup },
    });
    graph.defer({ first: shared, last: [a, b] });
    // Only the other export reads the lookup, but the batch needs both inputs.
    const result = graph.collect(a, "left");
    expect([...graph.sourceDependencies(result)]).toEqual([source, lookup]);
    expect(
        graph.settle({ sources: new Map([[source, input(1)]]) }).work?.size ?? 0
    ).toBe(0);
    const old = graph
        .settle({ sources: new Map([[lookup, input(2)]]) })
        .work.get(a).start;
    /** @type {import("./graph.js").Outcome} */
    const batch = { status: "batch", results: [input(1), input(2)] };
    const next = graph
        .settle({
            sources: new Map([[lookup, input(3)]]),
            parameters: new Map([[right, 4]]),
            completions: reply(a, old, batch),
        })
        .work.get(a).start;

    expect(graph.read(result).status).toBe("pending");
    expect(old.parameters.map((p) => p.value)).toEqual([1, 2]);
    expect(next.parameters.map((p) => p.value)).toEqual([1, 4]);
    expect(next.sides[0].table).toEqual(input(3).table);
    graph.settle({ completions: reply(a, next, batch) });
    expect(graph.read(result).status).toBe("ready");
});

// The first export identifies the worker even when only the other one is read.
test("a shared request keeps both exports current across suspension, replacement and failure", () => {
    const graph = new Graph();
    const source = graph.source("rows");
    const brush = graph.parameter("brush", 1);
    const remote = {
        name: "remote",
        run() {
            throw new Error("Host execution");
        },
    };
    const shared = graph.transform(
        source,
        { ...remote, parameters: ["brush"] },
        { parameters: { brush } }
    );
    const a = graph.transform(shared, remote);
    const b = graph.transform(shared, remote);
    graph.defer({ first: shared, last: [a, b] });
    const right = graph.collect(b, "right");
    const first = graph.settle({ sources: new Map([[source, input(0)]]) }).work;
    expect([...first.keys()]).toEqual([a]);
    /** @param {number} n @returns {import("./graph.js").Outcome} */
    const pair = (n) => ({
        status: "batch",
        results: [input(n), input(n * 2)],
    });
    graph.settle({ completions: reply(a, first.get(a).start, pair(1)) });
    const left = graph.collect(a, "left");
    expect(graph.settle().work).toBeUndefined();
    /** @param {symbol} h */
    function read(h) {
        const state = graph.read(h);
        if (state.status !== "ready") throw new Error("Missing export");
        return state.snapshot;
    }
    expect(read(left).revision).toBe(read(right).revision);
    const suspendedEndpoints = new Set([left]);
    const next = graph
        .settle({ parameters: new Map([[brush, 2]]), suspendedEndpoints })
        .work.get(a).start;
    graph.settle({ completions: reply(a, next, pair(2)), suspendedEndpoints });
    expect(read(right).readRow(0).value).toBe(4);
    expect(graph.settle().work).toBeUndefined();
    expect(read(left).readRow(0).value).toBe(2);

    const superseded = graph
        .settle({ parameters: new Map([[brush, 3]]) })
        .work.get(a).start;
    // A partial reply is a failure. Only a current failure can clear the pair.
    const old = graph
        .settle({
            parameters: new Map([[brush, 5]]),
            completions: reply(a, superseded, input(3)),
        })
        .work.get(a).start;
    expect([read(left).readRow(0).value, read(right).readRow(0).value]).toEqual(
        [2, 4]
    );

    const fresh = graph
        .settle({
            sources: new Map([[source, input(9)]]),
            completions: reply(a, old, pair(5)),
        })
        .work.get(a).start;
    expect([read(left).readRow(0).value, read(right).readRow(0).value]).toEqual(
        [2, 4]
    );
    graph.settle({ completions: reply(a, fresh, input(9)) });
    for (const handle of [left, right])
        expect(graph.read(handle)).toMatchObject({
            status: "failed",
            origin: a,
        });
    const retry = graph
        .settle({ parameters: new Map([[brush, 4]]) })
        .work.get(a).start;
    graph.settle({ completions: reply(a, retry, pair(4)) });
    expect(read(left).revision).toBe(read(right).revision);
    graph.settle({
        completions: new Map([[a, { fatal: new Error("closed") }]]),
    });
    for (const handle of [left, right])
        expect(graph.read(handle)).toMatchObject({
            status: "failed",
            origin: a,
        });
    graph.dispose([shared, a, b, left, right]);
    expect(
        graph.settle({ completions: reply(a, retry, pair(4)) }).collectors.size
    ).toBe(0);
});

test("rejects unexported branches and overlapping ownership before changing the graph", () => {
    const graph = new Graph();
    const source = graph.source("source");
    const operator = {
        name: "identity",
        run: (/** @type {import("./block.js").Table} */ t) => t,
    };
    const first = graph.transform(source, operator);
    const a = graph.transform(first, operator);
    const b = graph.transform(first, operator);
    expect(() => graph.defer({ first, last: a })).toThrow(/unexported/);
    expect(() => graph.defer({ members: new Set([a, b]) })).toThrow(
        /one first/
    );
    graph.defer({ members: new Set([first, a, b]) });
    expect(() => graph.defer({ members: new Set([first]) })).toThrow(
        /unplaced/
    );
    expect(() => graph.collect(first, "tap")).toThrow(/unexported/);
    expect(() =>
        graph.transform(source, operator, { sides: { lookup: first } })
    ).toThrow(/unexported/);
    expect(() => graph.dispose([b])).toThrow(/Cannot dispose/);
    const next = graph.transform(source, operator);
    const end = graph.transform(next, operator);
    graph.defer({ members: new Set([next]) });
    expect(() => graph.defer({ first: next, last: end })).toThrow(/unplaced/);
});

test.each([true, false])(
    "selection storage must remain accessible across placements (upstream first: %s)",
    (upstreamFirst) => {
        const graph = new Graph();
        const op = {
            name: "identity",
            run: (/** @type {import("./block.js").Table} */ t) => t,
        };
        const bin = graph.transform(graph.source("rows"), op);
        const filter = graph.transform(bin, op);
        const count = graph.transform(filter, op);
        const upstream = () => graph.defer({ first: bin, last: filter });
        const downstream = () =>
            graph.defer({ first: count, last: count, selectedInput: true });
        if (upstreamFirst) {
            upstream();
            expect(downstream).toThrow(/unexported/);
        } else {
            downstream();
            expect(upstream).toThrow(/unexported/);
        }
    }
);

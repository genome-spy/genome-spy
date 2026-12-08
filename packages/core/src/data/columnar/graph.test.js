import { expect, test } from "vitest";
import { packRows } from "./fromRows.js";
import { Graph } from "./graph.js";
import { createProject } from "./transforms/project.js";
import { createValues } from "./transforms/values.js";

/** @param {number} value @returns {import("./graph.js").SourceUpdate} */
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

test("unions projections on a shared source and honors an unprojected consumer", () => {
    const graph = new Graph();
    const rows = graph.source("rows");
    const first = graph.transform(
        rows,
        createProject({
            fields: ["left", "samples.sample.GT"],
            as: ["x", "gt"],
        })
    );
    const second = graph.transform(rows, createProject({ fields: ["right"] }));
    graph.collect(first, "one");
    graph.collect(second, "two");

    expect(graph.sourceFieldRequirements().get(rows)).toEqual(
        expect.arrayContaining([
            ["left"],
            ["samples", "sample", "GT"],
            ["right"],
        ])
    );
    const fullRow = graph.collect(rows, "full row");
    expect(graph.sourceFieldRequirements().get(rows)).toBeNull();
    graph.dispose(new Set([fullRow]));
    expect(graph.sourceFieldRequirements().get(rows)).toHaveLength(3);
});

test("retains fields in side inputs and unattached value outputs", () => {
    const graph = new Graph();
    const rows = graph.source("rows");
    const side = graph.source("side");
    const values = graph.source("values");
    const project = graph.transform(rows, createProject({ fields: [] }));
    const selected = graph.transform(
        project,
        { name: "opaque", run: (table) => table },
        { sides: { side } }
    );
    graph.collect(selected, "output");
    graph.transform(values, createValues({ field: "value" }));

    expect(graph.sourceFieldRequirements()).toEqual(
        new Map([
            [rows, []],
            [side, null],
            [values, null],
        ])
    );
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

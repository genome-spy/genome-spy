import { afterEach, expect, onTestFinished, test, vi } from "vitest";
import { formats } from "vega-loader";
import { createDataflowDebugSnapshot } from "../../debug/dataflowDebugSnapshot.js";
import { createHeadlessEngine } from "../../genomeSpy/headlessBootstrap.js";
import { workerFixture } from "../columnar/tests/sourceFixtures.js";
import { parquetFixture } from "../formats/parquet.test.fixture.js";

afterEach(() => vi.unstubAllGlobals());

/** @param {import("../../spec/root.js").RootSpec} spec */
async function launch(spec) {
    const worker = workerFixture();
    const reportError = vi.fn();
    const { view } = await createHeadlessEngine(spec, {
        contextOptions: { dataflowWorkerFactory: worker.factory, reportError },
    });
    onTestFinished(() => view.disposeSubtree());
    return {
        ...worker,
        reportError,
        view,
        rows: () => Array.from(view.getDataReadout().getData()),
    };
}

test("generates and reduces a large reactive sequence in one worker", async () => {
    const { view, rows, sent } = await launch({
        execution: "worker",
        params: [{ name: "end", value: 500000 }],
        data: {
            sequence: { start: 0, stop: { expr: "end" }, step: 0.5, as: "x" },
        },
        transform: [{ type: "aggregate" }],
        mark: "point",
    });
    expect(rows()).toMatchObject([{ count: 1000000 }]);
    view.paramRuntime.setValue("end", 2);
    await vi.waitFor(() => expect(rows()).toMatchObject([{ count: 4 }]));
    expect(sent.some((m) => m.table)).toBe(false);
});

test.each(["sequence", "url"])(
    "waits for the replacement when the first %s load is superseded",
    async (kind) => {
        vi.stubGlobal(
            "fetch",
            vi
                .fn()
                .mockResolvedValueOnce(new Response("x\n1"))
                .mockResolvedValueOnce(new Response("x\n1\n2"))
        );
        /** @type {import("../../view/view.js").default} */
        let root;
        let replaced = false;
        const worker = workerFixture((reply, deliver) => {
            // Change the input while the first reply is still in transit.
            if ("resident" in reply && !replaced) {
                replaced = true;
                queueMicrotask(() => root.paramRuntime.setValue("n", 2));
            }
            setTimeout(deliver, 0);
        });
        const { view } = await createHeadlessEngine(
            {
                execution: "worker",
                params: [{ name: "n", value: 1 }],
                data:
                    kind === "sequence"
                        ? { sequence: { start: 0, stop: { expr: "n" } } }
                        : { url: { expr: "n + '.csv'" } },
                transform: [{ type: "aggregate" }],
                mark: "point",
            },
            {
                onViewHierarchyCreated: (view) => (root = view),
                contextOptions: { dataflowWorkerFactory: worker.factory },
            }
        );
        onTestFinished(() => view.disposeSubtree());
        expect(Array.from(view.getDataReadout().getData())).toMatchObject([
            { count: 2 },
        ]);
    }
);

test("keeps explicitly placed URL sources separate from each other and local siblings", async () => {
    const fetch = vi.fn(async () => new Response("x\n42"));
    vi.stubGlobal("fetch", fetch);
    const data = { url: "same.csv" };
    const { factory, sent, view } = await launch({
        layer: [
            { data, mark: "point" },
            { data, mark: "point" },
            { data, execution: "worker", mark: "point" },
            { data, execution: "worker", mark: "point" },
        ],
    });
    expect(factory).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(sent.filter((m) => m.type === "load")).toHaveLength(2);
    for (const child of view.getDescendants().filter((v) => v.spec.data)) {
        expect(Array.from(child.getDataReadout().getData())).toMatchObject([
            { x: 42 },
        ]);
    }
});

test("uses the current URL's registered reader before worker transforms", async () => {
    vi.stubGlobal("fetch", async () => new Response("x\n42"));
    const original = formats("tsv");
    formats("tsv", () => [{ x: 7 }]);
    onTestFinished(() => {
        formats("tsv", original);
    });
    const { view, rows, sent } = await launch({
        execution: "worker",
        params: [{ name: "path", value: "test.tsv" }],
        data: { url: { expr: "path" } },
        transform: [{ type: "filter", expr: "datum.x > 0" }],
        mark: "point",
    });
    expect(rows()).toMatchObject([{ x: 7 }]);
    expect(sent.some((m) => m.type === "load")).toBe(false);
    view.paramRuntime.setValue("path", "test.csv");
    await vi.waitFor(() => expect(rows()).toMatchObject([{ x: 42 }]));
    expect(sent.some((m) => m.residentId !== undefined)).toBe(true);
});

test("projects Parquet and resolves relative range requests on the host", async () => {
    const fetch = vi.fn(async () => new Response(parquetFixture.slice()));
    vi.stubGlobal("fetch", fetch);
    const { rows, sent, replies } = await launch({
        execution: "worker",
        data: { url: "values.parquet" },
        transform: [{ type: "project", fields: ["value"] }],
        mark: "point",
    });
    expect(rows()).toMatchObject([{ value: 10 }, { value: 20 }]);
    expect(
        replies.filter((m) => m.activity?.phase === "processing")
    ).toHaveLength(1);
    expect(fetch).toHaveBeenCalledWith(
        "https://site.test/charts/values.parquet",
        expect.objectContaining({ headers: { Range: "bytes=0-0" } })
    );
    expect(sent.some((m) => m.table)).toBe(false);
});

test("keeps the Parquet schema and original URL in worker source snapshots", async () => {
    vi.stubGlobal("fetch", async () => new Response(parquetFixture.slice()));
    const { view } = await launch({
        execution: "worker",
        data: { url: "values.parquet" },
        mark: "point",
    });
    let id = 0;
    const { nodes, sourceIds } = createDataflowDebugSnapshot(
        view.context.dataFlow,
        {
            rootView: view,
            getDebugId: () => String(++id),
        }
    );
    expect(nodes.find((node) => node.id === sourceIds[0]).fields).toMatchObject(
        {
            complete: true,
            files: [{ url: "values.parquet", declared: ["sample", "value"] }],
        }
    );
});

test("reports invalid worker sequences without waiting for a table", async () => {
    const { reportError } = await launch({
        execution: "worker",
        data: { sequence: { start: 0, stop: 3, step: 0 } },
        mark: "point",
    });
    expect(reportError).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
            message: expect.stringMatching(/positive step/),
        })
    );
});

test("keeps a custom reader's source-only result local", async () => {
    vi.stubGlobal("fetch", async () => new Response(""));
    const original = formats("csv");
    formats("csv", () => [{ x: 42 }]);
    onTestFinished(() => {
        formats("csv", original);
    });
    const { factory, rows } = await launch({
        execution: "worker",
        data: { url: "custom.csv" },
        mark: "point",
    });
    expect(rows()).toMatchObject([{ x: 42 }]);
    expect(factory).not.toHaveBeenCalled();
});

test("reports a worker download error only through its URL source", async () => {
    vi.stubGlobal("fetch", async () => new Response(null, { status: 404 }));
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    onTestFinished(() => logged.mockRestore());
    const { view, reportError } = await launch({
        execution: "worker",
        data: { url: "missing.csv" },
        mark: "point",
    });
    expect(
        view.context.dataFlow.loadingStatusRegistry.getSource(
            view.getDataSource()
        )
    ).toMatchObject({ status: "error", errorPhase: "request" });
    expect(logged).toHaveBeenCalledOnce();
    expect(reportError).not.toHaveBeenCalled();
});

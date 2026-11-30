import { expect, onTestFinished, test, vi } from "vitest";
import { createHeadlessEngine } from "../genomeSpy/headlessBootstrap.js";

test("publishes a chained filter and formula once per parameter transaction", async () => {
    const { view } = await createHeadlessEngine({
        params: [
            { name: "lower", value: 0 },
            { name: "factor", value: 1 },
        ],
        data: { values: [{ x: 1 }, { x: 2 }, { x: 3 }] },
        transform: [
            { type: "filter", expr: "datum.x >= lower" },
            { type: "formula", expr: "datum.x * factor", as: "y" },
        ],
        mark: "point",
    });
    onTestFinished(() => view.disposeSubtree());
    const readout = view.getDataReadout();
    const rows = vi.fn(() => Array.from(readout.getData(), ({ y }) => y));
    readout.observe(rows);

    view.paramRuntime.runInTransaction(() => {
        view.paramRuntime.setValue("factor", 10);
        view.paramRuntime.setValue("lower", 2);
    });
    await view.paramRuntime.whenPropagated();
    expect(rows.mock.results.map(({ value }) => value)).toEqual([[20, 30]]);
});

test("uses the latest formula parameter when a replacement URL finishes loading", async () => {
    const requested = Promise.withResolvers();
    const replacement = Promise.withResolvers();
    onTestFinished(() => {
        replacement.resolve(new Response("x\n3\n"));
        vi.unstubAllGlobals();
    });
    vi.stubGlobal(
        "fetch",
        vi.fn((url) => {
            if (url === "original.csv")
                return Promise.resolve(new Response("x\n1\n"));
            expect(url).toBe("replacement.csv");
            requested.resolve(undefined);
            return replacement.promise;
        })
    );

    const { view } = await createHeadlessEngine({
        params: [
            { name: "sourceUrl", value: "original.csv" },
            { name: "factor", value: 1 },
        ],
        data: {
            url: { expr: "sourceUrl" },
            format: { type: "csv", parse: { x: "number" } },
        },
        transform: [{ type: "formula", expr: "datum.x * factor", as: "y" }],
        mark: "point",
    });
    onTestFinished(() => view.disposeSubtree());
    const readout = view.getDataReadout();
    const values = () => Array.from(readout.getData(), ({ y }) => y);
    expect(values()).toEqual([1]);

    view.paramRuntime.setValue("sourceUrl", "replacement.csv");
    await requested.promise;
    view.paramRuntime.setValue("factor", 5);
    await view.paramRuntime.whenPropagated();
    expect(readout.isPublicationReady()).toBe(false);
    replacement.resolve(new Response("x\n3\n"));
    await vi.waitFor(() => expect(values()).toEqual([15]));
});

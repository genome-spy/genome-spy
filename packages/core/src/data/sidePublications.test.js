import { describe, expect, test, vi } from "vitest";
import { packRows } from "./columnar/fromRows.js";
import { Graph } from "./columnar/graph.js";
import { readRows } from "./columnar/tests/fixtures.js";
import { createCross } from "./columnar/transforms/cross.js";
import { createLookup } from "./columnar/transforms/lookup.js";
import { createHeadlessEngine } from "../genomeSpy/headlessBootstrap.js";

describe("declared side publications", () => {
    test.each([false, true])(
        "independent foreign replay precedes primary (foreign queued first: %s)",
        async (foreignFirst) => {
            const { view } = await createHeadlessEngine({
                params: [
                    { name: "primaryValue", value: 1 },
                    { name: "foreignValue", value: 2 },
                ],
                data: { values: [{ x: 0 }] },
                transform: [
                    { type: "formula", expr: "primaryValue", as: "p" },
                    {
                        type: "cross",
                        from: {
                            data: { values: [{ y: 0 }] },
                            transform: [
                                {
                                    type: "formula",
                                    expr: "foreignValue",
                                    as: "f",
                                },
                            ],
                        },
                    },
                ],
                mark: "point",
                encoding: {
                    size: { field: "f", type: "quantitative", legend: null },
                },
            });
            const output = view.getDataReadout();
            const rows = vi.fn(() =>
                Array.from(output.getData(), (d) => [d.p, d.f])
            );
            output.observe(rows);
            view.paramRuntime.runInTransaction(() => {
                if (foreignFirst)
                    view.paramRuntime.setValue("foreignValue", 20);
                view.paramRuntime.setValue("primaryValue", 10);
                if (!foreignFirst)
                    view.paramRuntime.setValue("foreignValue", 20);
            });
            await view.paramRuntime.whenPropagated();
            expect(rows.mock.results.map((r) => r.value)).toEqual([[[10, 20]]]);
            expect(output.isPublicationReady()).toBe(true);
            expect(view.getScaleResolution("size").getDomain()).toEqual([
                0, 20,
            ]);
            view.disposeSubtree();
        }
    );
});

/** @param {Record<string, unknown>[]} rows @returns {import("./columnar/graph.js").SourceUpdate} */
function ready(rows) {
    return {
        status: "ready",
        table: [{ key: null, blocks: [packRows(rows)] }],
    };
}

test.each(["lookup", "cross"])(
    "%s follows side publication, including replacement and ready empty input",
    (type) => {
        const graph = new Graph();
        const primary = graph.source("primary");
        const foreign = graph.source("foreign");
        const operator =
            type === "cross"
                ? createCross()
                : createLookup({ key: "id", values: ["score"] });
        const relation = graph.transform(primary, operator, {
            sides: { [type]: foreign },
        });
        const collector = graph.collect(relation, "result");
        const onlySide = (/** @type {number} */ score) =>
            ready(type === "cross" ? [{ score }] : [{ id: 1, score }]);

        graph.settle({ sources: new Map([[primary, ready([{ id: 1 }])]]) });
        expect(graph.read(collector).status).toBe("pending");

        const rows = () => {
            const result = graph.read(collector);
            if (result.status !== "ready")
                throw new Error("Expected ready output.");
            return readRows(result.snapshot.facets);
        };
        graph.settle({ sources: new Map([[foreign, onlySide(3)]]) });
        expect(rows()).toEqual([{ id: 1, score: 3 }]);
        graph.settle({ sources: new Map([[foreign, onlySide(5)]]) });
        expect(rows()).toEqual([{ id: 1, score: 5 }]);
        graph.settle({ sources: new Map([[foreign, ready([])]]) });
        expect(rows()).toEqual(
            type === "cross" ? [] : [{ id: 1, score: null }]
        );

        graph.settle({
            sources: new Map([
                [primary, { status: "pending" }],
                [foreign, onlySide(7)],
            ]),
        });
        expect(graph.read(collector).status).toBe("pending");
        graph.settle({ sources: new Map([[primary, ready([])]]) });
        expect(rows()).toEqual([]);
    }
);

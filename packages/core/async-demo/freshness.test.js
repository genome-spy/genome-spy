import { expect, onTestFinished, test, vi } from "vitest";
import { packRows } from "../src/data/columnar/fromRows.js";
import {
    createHeadlessEngine,
    createHeadlessViewContext,
} from "../src/genomeSpy/headlessBootstrap.js";
import { isSubtreeReady } from "../src/view/dataReadiness.js";
import { createViewMutationApi } from "../src/view/viewMutationApi.js";
import { bindOutputs, watchDemand } from "./bamView.js";

const reads = [5, 15, 60].map((mapq, id) => ({
    id,
    mapq,
    chrom: "chr6",
    pos: 100 + id,
}));

test.each(["source", "transform"])(
    "a delayed %s advances locus marks but holds back the lookup",
    async (placement) => {
        const named = placement === "source";
        const context = createHeadlessViewContext();
        /** @type {import("../src/data/columnar/graph.js").DeferredRequest[]} */
        const jobs = [];
        /** @type {symbol} */
        let output;
        const { view } = await createHeadlessEngine(
            {
                assembly: "hg38",
                params: [{ name: "q", value: 0 }],
                ...(named
                    ? { datasets: { delayed: reads } }
                    : {
                          data: { values: reads },
                          transform: [
                              { type: "filter", expr: "datum.mapq >= q" },
                              { type: "publish", dataset: "delayed" },
                          ],
                      }),
                vconcat: [
                    {
                        name: "points",
                        data: { name: "delayed" },
                        mark: "point",
                        encoding: {
                            x: { type: "locus", chrom: "chrom", pos: "pos" },
                        },
                    },
                    {
                        name: "join",
                        data: { values: [{ id: 1 }] },
                        transform: [
                            { type: "formula", expr: "q", as: "live" },
                            {
                                type: "lookup",
                                from: { name: "delayed" },
                                key: "id",
                                fields: "id",
                                values: ["mapq"],
                                as: ["matched"],
                            },
                        ],
                        mark: "text",
                        encoding: { text: { field: "matched" } },
                    },
                ],
            },
            {
                context,
                onDataFlowBuilt() {
                    if (named) return;
                    const binding = context.columnarBinding;
                    const first = Array.from(binding.debugNodes()).find(
                        ({ params }) =>
                            params &&
                            typeof params === "object" &&
                            "type" in params &&
                            params.type === "filter"
                    ).handle;
                    output = binding.defer(
                        { first, last: first },
                        ({ start }) => {
                            if (start) jobs.push(start);
                        },
                        (error) => {
                            throw error;
                        }
                    ).output;
                },
            }
        );
        onTestFinished(() => view.disposeSubtree());
        const runtime = view.paramRuntime;
        const binding = context.columnarBinding;
        const pointsView = view
            .getDescendants()
            .find((v) => v.name === "points");
        const points = binding.readout(pointsView);
        const join = binding.readout(
            view.getDescendants().find((v) => v.name === "join")
        );
        const handle = createViewMutationApi({ viewRoot: view }).get({
            scope: [],
            view: "points",
        });
        const read = () => handle.data.read({ scope: "all", limit: 10 }).rows;
        const outputs = named && bindOutputs(view, ["delayed"]);
        if (outputs) {
            onTestFinished(
                watchDemand(
                    runtime,
                    pointsView.getScaleResolution("x"),
                    ["q"],
                    () => outputs.setPending(true)
                )
            );
        }

        /** @param {number} q */
        function finish(q) {
            const rows = reads.filter((r) => r.mapq >= q);
            const block = packRows(rows);
            if (outputs) {
                // packRows produces plain arrays for this fixture.
                const delayed =
                    /** @type {import("./bamView.js").ExportTable} */ (block);
                outputs.publish({ delayed }, q === runtime.getValue("q"));
            } else {
                const request = jobs.shift();
                expect(request.parameters[0].value).toBe(q);
                /** @type {import("../src/data/columnar/block.js").Table} */
                const table = [{ key: null, blocks: [block] }];
                const outcome = /** @type {const} */ ({
                    status: "ready",
                    table,
                });
                binding.completeDeferred(
                    new Map([[output, { request, outcome }]])
                );
            }
        }

        if (!named) finish(0);
        expect(read()).toHaveLength(3);
        expect(join.snapshot.readRow(0).matched).toBe(15);
        const initial = points.snapshot;
        const displayed = vi.fn(() => points.getItemCount());
        points.observe(displayed);
        /** @type {unknown[]} */
        const joined = [];
        join.observe(() => joined.push(join.snapshot.readRow(0)));
        runtime.setValue("q", 10);
        runtime.setValue("q", 20);
        expect(points.snapshot).toBe(initial);
        expect(isSubtreeReady(pointsView, {})).toBe(false);
        expect(read).toThrow(/not ready/);
        expect(displayed).not.toHaveBeenCalled();

        finish(10);
        expect(points.getItemCount()).toBe(2);
        expect(points.isPublicationReady()).toBe(false);
        expect(join.completed).toBe(false);
        expect(joined).toEqual([]);

        finish(20);
        expect(read()).toHaveLength(1);
        expect(isSubtreeReady(pointsView, {})).toBe(true);
        expect(joined).toMatchObject([{ live: 20, matched: null }]);
        runtime.setValue("q", 61);
        finish(61);
        expect(read()).toEqual([]);
        expect(displayed.mock.results.map((result) => result.value)).toEqual([
            2, 1, 0,
        ]);
    }
);

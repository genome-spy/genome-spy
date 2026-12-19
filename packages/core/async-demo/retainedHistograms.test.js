import { expect, onTestFinished, test } from "vitest";
import {
    createHeadlessEngine,
    createHeadlessViewContext,
} from "../src/genomeSpy/headlessBootstrap.js";
import { intervalSelection } from "../src/selection/index.js";
import { buildBrushRunner } from "./brushRunner.js";
import { workerRecipe } from "./region.js";
import { histogramRegion, shareSelection } from "./retainedHistograms.js";
import original from "../../../examples/core/vertical-tracks/marginal-histograms.json" with { type: "json" };

/** @param {import("../src/view/view.js").default} root */
function distributions(root) {
    return root
        .getDescendants()
        .filter((v) => v.name === "selected")
        .map((view) =>
            Array.from(
                view.getDataReadout().getData(),
                ({ start, end, count }) => [start, end, count]
            )
        );
}

test("a retained worker graph returns both original histograms from one input across brush changes", async () => {
    // Include a selection ending exactly on a bin edge below the full maximum.
    const values = [
        [34, 14],
        [38, 16],
        [39, 17.1],
        [39.5, 18.3],
        [40, 18],
        [51, 17.4],
        [56, 22],
    ].map(([length, depth]) => ({
        "Beak Length (mm)": length,
        "Beak Depth (mm)": depth,
    }));
    const spec = /** @type {import("../src/spec/root.js").RootSpec} */ (
        /** @type {unknown} */ ({ ...original, data: { values } })
    );
    const sync = await createHeadlessEngine(spec);
    onTestFinished(() => sync.view.disposeSubtree());

    const placed = globalThis.structuredClone(spec);
    shareSelection(placed);
    const context = createHeadlessViewContext();
    /** @type {import("../src/data/columnar/graph.js").DeferredRequest[]} */
    const jobs = [];
    /** @type {ReturnType<typeof buildBrushRunner>} */
    let compute;
    /** @type {import("./region.js").Plan} */
    let plan;
    const { view } = await createHeadlessEngine(placed, {
        context,
        onDataFlowBuilt() {
            const binding = context.columnarBinding;
            plan = binding.defer(
                histogramRegion(binding),
                ({ start }) => {
                    if (start) jobs.push(start);
                },
                (error) => {
                    throw error;
                }
            );
        },
    });
    onTestFinished(() => view.disposeSubtree());
    const base = jobs[0].base;
    for (const x of [undefined, [36, 40.5], [1, 2], null]) {
        if (x !== undefined)
            for (const root of [sync.view, view]) {
                root.paramRuntime.setValue(
                    "brush",
                    intervalSelection({
                        x: /** @type {[number,number]} */ (x),
                        y: null,
                    })
                );
                root.paramRuntime.flushNow();
            }
        expect(jobs).toHaveLength(1);
        const request = jobs.shift();
        expect(request.base).toBe(base);
        const parameters = globalThis.structuredClone(
            request.parameters.map((p) => p.value)
        );
        compute ??= buildBrushRunner(
            globalThis.structuredClone(workerRecipe(plan)),
            parameters
        );
        const tables = compute(
            x === undefined
                ? globalThis.structuredClone(base.table)
                : undefined,
            parameters,
            []
        ).map((s) => s.facets);
        context.columnarBinding.completeDeferred(
            new Map([
                [
                    plan.output,
                    {
                        request,
                        outcome: {
                            status: "batch",
                            tables: globalThis.structuredClone(tables),
                        },
                    },
                ],
            ])
        );
        const actual = distributions(view);
        expect(actual).toHaveLength(2);
        expect(actual).toEqual(distributions(sync.view));
    }
});

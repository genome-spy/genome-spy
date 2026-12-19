// @ts-check
import { createViewAttributeAccessor } from "./attributeAggregation/attributeAccessors.js";
import { initializeColumnarViewData } from "@genome-spy/core/data/columnarViewBinding.js";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { finalizeViewConfiguration } from "@genome-spy/core/genomeSpy/viewHierarchyConfig.js";
import {
    createSampleViewForTest,
    installWorker,
} from "../testUtils/appTestUtils.js";

describe("SampleView ensureViewAttributeAvailability", () => {
    /** @param {boolean} worker @param {(deliver:()=>void)=>void} [schedule] */
    async function hiddenTrack(worker, schedule) {
        const { view } = await createSampleViewForTest({
            spec: {
                scales: {
                    x: { type: "linear", domain: [0, 100], zoom: true },
                },
                samples: {
                    identity: {
                        data: { values: [{ sample: "S1" }] },
                        idField: "sample",
                    },
                },
                data: { values: [{ sample: "S1", x: 2 }] },
                spec: {
                    name: "detail",
                    execution: worker ? "worker" : "main",
                    transform: [{ type: "filter", expr: "datum.x > 0" }],
                    visible: { expr: "span(domain('x')) < 10" },
                    mark: "point",
                    encoding: {
                        sample: { field: "sample" },
                        x: { field: "x", type: "quantitative" },
                    },
                },
            },
            initializeFlow: false,
        });
        onTestFinished(() => view.disposeSubtree());
        if (worker) installWorker(view.context, schedule);
        const root = view.getLayoutAncestors().at(-1);
        finalizeViewConfiguration(root);
        await initializeColumnarViewData(root);
        const detail = view.findDescendantByName("detail");
        expect(detail.isVisible()).toBe(false);

        /** @type {import("./sampleViewTypes.js").ViewAttributeSpecifier} */
        const attribute = {
            view: "detail",
            field: "x",
            interval: [1, 4],
            aggregation: { op: "count" },
        };
        return { view, detail, attribute };
    }

    it.each([false, true])("reveals a track (worker %s)", async (worker) => {
        const { view, detail, attribute } = await hiddenTrack(worker);
        await view.ensureViewAttributeAvailability(attribute);

        expect(detail.getScaleResolution("x").getDomain()).toEqual([1, 4]);
        expect(detail.isVisible()).toBe(true);
        expect(detail.getDataReadout().getItemCount()).toBe(1);
        await expect(
            view.ensureViewAttributeAvailability({
                ...attribute,
                domainAtActionTime: [0, 100],
            })
        ).rejects.toThrow(/detail.*hidden/);
    });

    it("cancels the first caller without cancelling shared track initialization", async () => {
        /** @type {PromiseWithResolvers<()=>void>} */
        const reply = Promise.withResolvers();
        const { view, detail, attribute } = await hiddenTrack(
            true,
            reply.resolve
        );
        const controller = new AbortController();
        const first = view.ensureViewAttributeAvailability(attribute, {
            signal: controller.signal,
        });
        const deliver = await reply.promise;
        controller.abort();
        await expect(first).rejects.toThrow(/aborted/);

        const next = view.ensureViewAttributeAvailability(attribute);
        deliver();
        await next;
        expect(detail.getDataReadout().getItemCount()).toBe(1);
    });

    it("awaits zoom and subtree readiness before resolving", async () => {
        /** @type {import("@genome-spy/app/spec/sampleView.js").SampleSpec} */
        const spec = {
            data: {
                values: [{ sample: "S1", x: 1 }],
            },
            name: "cohort",
            params: [{ name: "show", value: false }],
            visible: { expr: "show" },
            samples: {},
            spec: {
                name: "target-view",
                mark: "point",
                encoding: {
                    sample: { field: "sample" },
                    x: { field: "x", type: "quantitative" },
                },
            },
        };

        const { view, store } = await createSampleViewForTest({
            spec,
            initializeFlow: false,
        });

        // Prevent sample extraction from running during subtree readiness.
        view.getSamples = () =>
            /** @type {any} */ ([
                { id: "dummy", displayName: "dummy", indexNumber: 0 },
            ]);

        const target = view.findDescendantByName("target-view");
        const zoom = Promise.withResolvers();
        const zoomTo = vi.fn(() => zoom.promise).mockResolvedValueOnce();

        // Non-obvious: patch zoomTo to control the async sequence.
        target.getScaleResolution = () =>
            /** @type {any} */ ({
                getScale: () => ({ type: "linear" }),
                getDomain: () => [0, 10],
                zoomTo,
            });

        await expect(
            view.ensureViewAttributeAvailability({
                view: "target-view",
                field: "x",
                locus: 5,
            })
        ).rejects.toThrow(/cohort.*hidden/);
        expect(store.getState().viewSettings.visibilities).toEqual({});
        expect(zoomTo).toHaveBeenCalledTimes(1);
        view.paramRuntime.setValue("show", true);
        await view.paramRuntime.whenPropagated();

        let resolved = false;
        const ensurePromise = view
            .ensureViewAttributeAvailability({
                view: "target-view",
                field: "x",
                locus: 5,
            })
            .then(() => {
                resolved = true;
            });

        await Promise.resolve();
        expect(zoomTo).toHaveBeenCalledTimes(2);
        expect(resolved).toBe(false);

        zoom.resolve();
        await zoom.promise;
        await Promise.resolve();
        expect(resolved).toBe(false);

        view.handleBroadcast({
            type: "subtreeDataReady",
            payload: { subtreeRoot: view },
        });

        await ensurePromise;
        expect(resolved).toBe(true);
    });

    it("skips zoom for categorical x scales and still awaits subtree readiness", async () => {
        /** @type {import("@genome-spy/app/spec/sampleView.js").SampleSpec} */
        const spec = {
            data: {
                values: [{ sample: "S1", category: "A" }],
            },
            samples: {},
            spec: {
                name: "target-view",
                mark: "rect",
                encoding: {
                    sample: { field: "sample" },
                    x: { field: "category", type: "nominal" },
                },
            },
        };

        const { view } = await createSampleViewForTest({
            spec,
            initializeFlow: false,
        });

        // Prevent sample extraction from running during subtree readiness.
        view.getSamples = () =>
            /** @type {any} */ ([
                { id: "dummy", displayName: "dummy", indexNumber: 0 },
            ]);

        const target = view.findDescendantByName("target-view");
        target.getScaleResolution = () =>
            /** @type {any} */ ({
                getScale: () => ({ type: "band" }),
                getDomain: () => ["A", "B"],
            });

        let resolved = false;
        const ensurePromise = view
            .ensureViewAttributeAvailability({
                view: "target-view",
                field: "category",
                locus: "A",
            })
            .then(() => {
                resolved = true;
            });

        await Promise.resolve();
        expect(resolved).toBe(false);

        view.handleBroadcast({
            type: "subtreeDataReady",
            payload: { subtreeRoot: view },
        });

        await ensurePromise;
        expect(resolved).toBe(true);
    });
});

it("discovers samples from the first worker publication and waits for current counts", async () => {
    const { view, context } = await createSampleViewForTest({
        initializeFlow: false,
        spec: {
            samples: {},
            data: {
                values: [
                    { sample: "S1", x: 1 },
                    { sample: "S2", x: 2 },
                ],
            },
            spec: {
                name: "detail",
                execution: "worker",
                params: [{ name: "threshold", value: 0 }],
                transform: [{ type: "filter", expr: "datum.x > threshold" }],
                mark: "point",
                encoding: {
                    sample: { field: "sample" },
                    x: {
                        field: "x",
                        type: "quantitative",
                        scale: { domain: [0, 4] },
                    },
                },
            },
        },
    });
    onTestFinished(() => view.disposeSubtree());
    installWorker(context);
    const root = view.getLayoutAncestors().at(-1);
    finalizeViewConfiguration(root);
    await initializeColumnarViewData(root);
    const ids = view.getSamples().map((sample) => sample.id);
    expect(ids).toEqual(["S1", "S2"]);

    const track =
        /** @type {import("@genome-spy/core/view/unitView.js").default} */ (
            view.findDescendantByName("detail")
        );
    /** @type {import("./sampleViewTypes.js").ViewAttributeSpecifier} */
    const attribute = {
        view: "detail",
        field: "x",
        interval: [0, 4],
        aggregation: { op: "count" },
    };
    track.paramRuntime.setValue("threshold", 1);
    track.paramRuntime.flushNow();
    const counts = () => {
        const accessor = createViewAttributeAccessor(track, attribute);
        return ids.map((id) => accessor(id, view.sampleHierarchy));
    };
    const processed = view.awaitViewAttributeProcessed(attribute).then(counts);
    const available = view
        .ensureViewAttributeAvailability(attribute)
        .then(counts);
    expect(await processed).toEqual([0, 1]);
    expect(await available).toEqual([0, 1]);
});

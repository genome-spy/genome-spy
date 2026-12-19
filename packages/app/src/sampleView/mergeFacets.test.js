import { describe, expect, it, vi } from "vitest";
import { initializeVisibleViewData } from "@genome-spy/core/genomeSpy/viewDataInit.js";
import { initializeColumnarViewData } from "@genome-spy/core/data/columnarViewBinding.js";
import { updateViewDataset } from "@genome-spy/core/view/viewMutationApi.js";
import { UNIQUE_ID_KEY } from "@genome-spy/core/data/columnar/kernels/identifierAllocator.js";
import { createHeadlessViewContext } from "@genome-spy/core/genomeSpy/headlessBootstrap.js";
import { QuadVertexBuilder } from "@genome-spy/core/rendering/webgl/gl/dataToVertices.js";
import { formatErrorMessage } from "@genome-spy/core/utils/errorPresentation.js";
import { getSpecErrorLocation } from "@genome-spy/core/utils/specError.js";
import UnitView from "@genome-spy/core/view/unitView.js";
import {
    createSampleViewForTest,
    installWorker,
} from "../testUtils/appTestUtils.js";
import { sampleSlice } from "./state/sampleSlice.js";
import { AUGMENTED_KEY } from "../state/provenanceReducerBuilder.js";

describe("sample facet summaries", () => {
    it("reports an inherited fill read from a summary rule's own data", async () => {
        const fill = {
            field: "x",
            type: /** @type {const} */ ("quantitative"),
            scale: { domain: [0, 1] },
        };
        const context = createHeadlessViewContext();
        context.getSpecOrigin = (fragment) =>
            fragment === fill ? "/spec/encoding/fill" : undefined;
        const base = createIdentitySummarySpec();
        const { view } = await createSampleViewForTest({
            context,
            spec: {
                ...base,
                spec: {
                    ...base.spec,
                    encoding: { ...base.spec.encoding, fill },
                    aggregateSamples: [
                        {
                            name: "summary",
                            height: 40,
                            layer: [
                                {
                                    name: "zero-line",
                                    data: { values: [{}] },
                                    mark: "rule",
                                    encoding: {
                                        x: null,
                                        x2: null,
                                        y: { datum: 0, type: "quantitative" },
                                    },
                                },
                            ],
                        },
                    ],
                },
            },
        });
        try {
            const rule = view.findDescendantByName("zero-line");
            if (!(rule instanceof UnitView))
                throw new Error("Missing rule view.");
            const readout = rule.getDataReadout();
            // The explicit fill domain lets initialization finish before geometry reads fill.
            const builder = new QuadVertexBuilder({
                encoders: rule.mark.encoders,
                attributes: ["fill"],
                numItems: readout.getItemCount(),
            });
            expect(() => builder.addReadout(readout)).toThrow(
                expect.toSatisfy((error) => {
                    const message = formatErrorMessage(error);
                    expect(message).toContain(
                        'At "samples/sampleSummaries/summary/zero-line"'
                    );
                    expect(message).toContain('encoding channel "fill"');
                    expect(message).toContain('Invalid field "x"');
                    expect(getSpecErrorLocation(error)).toEqual({
                        origin: "/spec/encoding/fill",
                        path: ["field"],
                    });
                    return true;
                })
            );
        } finally {
            view.dispose();
        }
    });

    /**
     * @param {import("@genome-spy/app/spec/sampleView.js").SampleSpec} spec
     * @param {boolean} [summaryVisible]
     */
    async function createMergeFacetsScenario(spec, summaryVisible = false) {
        const { view, context, store } = await createSampleViewForTest({
            spec,
            initializeFlow: false,
        });
        context.isViewConfiguredVisible = (child) =>
            child.name === "summary" ? summaryVisible : child.isVisibleInSpec();
        context.requestLayoutReflow = () => {
            view.visit((child) =>
                child.handleBroadcast({ type: "layoutComputed" })
            );
        };
        await initializeColumnarViewData(view);

        const summaryView = view.findDescendantByName("summary");
        if (!summaryVisible) {
            expect(summaryView?.getDataReadout()).toBeUndefined();
        }

        return {
            store,
            context,
            view,
            summaryView,
            showSummary: async () => {
                summaryVisible = true;

                await initializeVisibleViewData(view);
            },
        };
    }

    function createIdentitySummarySpec() {
        return /** @satisfies {import("@genome-spy/app/spec/sampleView.js").SampleSpec} */ ({
            samples: {
                identity: {
                    data: {
                        values: [{ sample: "A" }, { sample: "B" }],
                    },
                    idField: "sample",
                },
            },
            spec: {
                data: {
                    values: [
                        { sample: "A", x: 1, x2: 4 },
                        { sample: "B", x: 2, x2: 5 },
                    ],
                },
                mark: "rect",
                encoding: {
                    sample: { field: "sample" },
                    x: { field: "x", type: "quantitative" },
                    x2: { field: "x2" },
                },
                aggregateSamples: [
                    {
                        name: "summary",
                        mark: "rect",
                        encoding: {
                            x: { field: "x", type: "quantitative" },
                            x2: { field: "x2" },
                            y: { datum: 1, type: "quantitative" },
                        },
                    },
                ],
            },
        });
    }

    /**
     * @returns {import("@genome-spy/app/spec/sampleView.js").SampleSpec}
     */
    function createCoverageSummarySpec() {
        return {
            samples: {
                identity: {
                    data: {
                        values: [{ sample: "A" }, { sample: "B" }],
                    },
                    idField: "sample",
                },
            },
            spec: {
                data: {
                    values: [
                        { sample: "A", x: 1, x2: 4, value: 1 },
                        { sample: "B", x: 2, x2: 5, value: 2 },
                    ],
                },
                mark: "rect",
                encoding: {
                    sample: { field: "sample" },
                    x: { field: "x", type: "quantitative" },
                    x2: { field: "x2" },
                    color: { field: "value", type: "quantitative" },
                },
                aggregateSamples: [
                    {
                        name: "summary",
                        visible: false,
                        encoding: {
                            y: { field: "coverage", type: "quantitative" },
                            color: null,
                        },
                        layer: [
                            {
                                data: { values: [{}] },
                                mark: "rule",
                                encoding: {
                                    y: { datum: 0, type: "quantitative" },
                                    x: null,
                                    x2: null,
                                },
                            },
                            {
                                name: "coverage",
                                transform: [
                                    {
                                        type: "project",
                                        fields: ["sample", "x", "x2"],
                                    },
                                    {
                                        type: "coverage",
                                        start: "x",
                                        end: "x2",
                                    },
                                    {
                                        type: "formula",
                                        expr: "datum.coverage / sampleCount",
                                        as: "coverage",
                                    },
                                ],
                                mark: "rect",
                                encoding: {
                                    color: null,
                                },
                            },
                        ],
                    },
                ],
            },
        };
    }

    /**
     * @returns {import("@genome-spy/app/spec/sampleView.js").SampleSpec}
     */
    function createAggregateSummarySpec() {
        return {
            samples: {
                identity: {
                    data: {
                        values: [{ sample: "A" }, { sample: "B" }],
                    },
                    idField: "sample",
                },
            },
            spec: {
                data: {
                    values: [
                        { sample: "A", value: 1 },
                        { sample: "A", value: 2 },
                        { sample: "B", value: 3 },
                        { sample: "B", value: 4 },
                    ],
                },
                mark: "rect",
                encoding: {
                    sample: { field: "sample" },
                    x: { field: "sample", type: "nominal" },
                },
                aggregateSamples: [
                    {
                        name: "summary",
                        mark: "rect",
                        encoding: {
                            x: { field: "sample", type: "nominal" },
                            y: { field: "total", type: "quantitative" },
                        },
                        transform: [
                            {
                                type: "aggregate",
                                groupby: ["sample"],
                                fields: ["value"],
                                ops: ["sum"],
                                as: ["total"],
                            },
                        ],
                    },
                ],
            },
        };
    }

    describe("hidden summaries", () => {
        it("materializes hidden aggregate summaries when they become visible", async () => {
            const { summaryView, showSummary } =
                await createMergeFacetsScenario(createIdentitySummarySpec());

            await showSummary();

            const collector = summaryView?.getDataReadout?.();
            expect(collector).toBeDefined();
            expect(collector?.completed).toBe(true);
            expect(collector?.getItemCount()).toBeGreaterThan(0);
        });

        it("materializes summaries after sample state changed while the summary was hidden", async () => {
            const { store, summaryView, showSummary } =
                await createMergeFacetsScenario(createIdentitySummarySpec());

            store.dispatch(
                sampleSlice.actions.sortBy({
                    attribute: {
                        type: "SAMPLE_ATTRIBUTE",
                        specifier: "order",
                    },
                    [AUGMENTED_KEY]: {
                        values: {
                            A: 2,
                            B: 1,
                        },
                    },
                })
            );

            await showSummary();

            const collector = summaryView?.getDataReadout?.();
            expect(collector).toBeDefined();
            expect(collector?.completed).toBe(true);
            expect(collector?.getItemCount()).toBeGreaterThan(0);
        });

        it("materializes layered coverage summaries after sample state changed while hidden", async () => {
            const { store, view, showSummary } =
                await createMergeFacetsScenario(createCoverageSummarySpec());

            store.dispatch(
                sampleSlice.actions.sortBy({
                    attribute: {
                        type: "SAMPLE_ATTRIBUTE",
                        specifier: "order",
                    },
                    [AUGMENTED_KEY]: {
                        values: {
                            A: 2,
                            B: 1,
                        },
                    },
                })
            );

            await showSummary();

            const coverageView = view.findDescendantByName("coverage");
            const collector = coverageView?.getDataReadout?.();
            expect(collector).toBeDefined();
            expect(collector?.completed).toBe(true);
            expect(collector?.getItemCount()).toBeGreaterThan(0);
        });

        it("materializes aggregated summaries for each sample group", async () => {
            const { summaryView, showSummary } =
                await createMergeFacetsScenario(createAggregateSummarySpec());

            await showSummary();

            const collector = summaryView?.getDataReadout?.();
            expect(collector).toBeDefined();
            expect(collector?.completed).toBe(true);
            const summaryData = Array.from(collector?.getData() ?? []).map(
                ({ __uniqueId, ...datum }) => datum
            );
            expect(summaryData).toEqual([
                { sample: "A", total: 3 },
                { sample: "B", total: 7 },
            ]);
        });
    });

    it.each(
        /** @type {const} */ ([
            { type: "nominal", expected: [4, 2, 3, 1] },
            { type: "ordinal", expected: [4, 2, 3, 1] },
            { type: "quantitative", expected: [1, 2, 3, 4] },
        ])
    )(
        "orders $type x rows before summary transforms",
        async ({ type, expected }) => {
            const { summaryView } = await createMergeFacetsScenario(
                {
                    samples: {
                        identity: {
                            data: {
                                values: [{ sample: "A" }, { sample: "B" }],
                            },
                            idField: "sample",
                        },
                    },
                    spec: {
                        data: {
                            // Alternate samples and put each sample's rows out of x order.
                            values: [
                                { sample: "B", x: 3 },
                                { sample: "A", x: 4 },
                                { sample: "B", x: 1 },
                                { sample: "A", x: 2 },
                            ],
                        },
                        mark: "point",
                        encoding: {
                            sample: { field: "sample" },
                            x: { field: "x", type },
                        },
                        aggregateSamples: [
                            {
                                name: "summary",
                                mark: "point",
                                encoding: {
                                    y: { field: "rank", type: "quantitative" },
                                },
                                transform: [
                                    {
                                        type: "window",
                                        ops: ["row_number"],
                                        as: ["rank"],
                                    },
                                ],
                            },
                        ],
                    },
                },
                true
            );
            const rows = summaryView.getDataReadout().getData();
            expect(Array.from(rows, ({ x, rank }) => [x, rank])).toEqual(
                expected.map((x, i) => [x, i + 1])
            );
        }
    );

    it("publishes current coverage when a parameter reveals a previously loaded summary", async () => {
        const spec = createCoverageSummarySpec();
        spec.params = [{ name: "showSummary", value: true }];
        if (!("aggregateSamples" in spec.spec))
            throw new Error("Expected a summary");
        spec.spec.aggregateSamples[0].visible = { expr: "showSummary" };
        const { store, view } = await createMergeFacetsScenario(spec, true);
        const collector = view
            .findDescendantByName("coverage")
            .getDataReadout();
        expect(collector.getItemCount()).toBeGreaterThan(1);
        view.paramRuntime.setValue("showSummary", false);
        await view.paramRuntime.whenPropagated();

        store.dispatch(
            sampleSlice.actions.filterByNominal({
                attribute: {
                    type: "SAMPLE_ATTRIBUTE",
                    specifier: "group",
                },
                values: ["keep"],
                remove: false,
                [AUGMENTED_KEY]: {
                    values: {
                        A: "keep",
                        B: "drop",
                    },
                },
            })
        );

        view.paramRuntime.setValue("showSummary", true);
        await vi.waitFor(() => expect(collector.getItemCount()).toBe(1));
        const coverageData = Array.from(collector?.getData() ?? []);
        expect(coverageData[0]).toMatchObject({
            x: 1,
            x2: 4,
            coverage: 1,
        });
    });

    it.each(/** @type {const} */ (["main", "worker"]))(
        "keeps each cohort denominator through regrouping with missing rows (%s)",
        async (execution) => {
            const spec = createCoverageSummarySpec();
            spec.spec.name = "segments";
            spec.datasets = {
                intervals: [
                    { sample: "A", x: 1, x2: 4, value: 1 },
                    { sample: "B", x: 2, x2: 5, value: 2 },
                ],
            };
            spec.spec.data = { name: "intervals" };
            spec.samples.identity = {
                data: {
                    values: [{ sample: "A" }, { sample: "B" }, { sample: "C" }],
                },
            };
            if (!("aggregateSamples" in spec.spec))
                throw new Error("Expected a summary");
            const summary = spec.spec.aggregateSamples[0];
            if (!("layer" in summary))
                throw new Error("Expected a layered summary");
            // Merge and coverage stay local. Both children receive the same
            // facets, but only the first resolves sampleCount from the group.
            const coverage = summary.layer.pop();
            const normalize = coverage.transform.pop();
            summary.layer.push({
                transform: coverage.transform,
                layer: [
                    {
                        name: "coverage",
                        execution,
                        transform: [
                            { type: "filter", expr: "sampleCount > 0" },
                            normalize,
                        ],
                        mark: "rect",
                    },
                    {
                        name: "local-sample-count",
                        execution,
                        params: [{ name: "sampleCount", value: 10 }],
                        transform: [
                            {
                                type: "formula",
                                expr: "sampleCount",
                                as: "coverage",
                            },
                        ],
                        mark: "point",
                    },
                ],
            });
            const { store, view, context, showSummary } =
                await createMergeFacetsScenario(spec);
            if (execution === "worker") installWorker(context);
            await showSummary();
            store.dispatch(
                sampleSlice.actions.groupByNominal({
                    attribute: { type: "SAMPLE_ATTRIBUTE", specifier: "group" },
                    [AUGMENTED_KEY]: { values: { A: "G1", B: "G2", C: "G1" } },
                })
            );
            const readout = view
                .findDescendantByName("coverage")
                .getDataReadout();
            /** @param {number} group */
            const rows = (group) =>
                Array.from(readout.getFacetRows([group]) ?? []);
            await vi.waitFor(() => {
                expect(rows(0)).toMatchObject([{ x: 1, x2: 4, coverage: 0.5 }]);
                expect(rows(1)).toMatchObject([{ x: 2, x2: 5, coverage: 1 }]);
            });

            const local = view
                .findDescendantByName("local-sample-count")
                .getDataReadout();
            await vi.waitFor(() =>
                expect(
                    Array.from(local.getData(), ({ coverage }) => coverage)
                ).toEqual([10, 10])
            );

            updateViewDataset(view, "intervals", [
                { sample: "A", x: 2, x2: 6, value: 1 },
                { sample: "C", x: 2, x2: 6, value: 3 },
                { sample: "B", x: 1, x2: 5, value: 2 },
            ]);
            await view.paramRuntime.whenPropagated();
            await vi.waitFor(() => {
                expect(rows(0)).toMatchObject([{ x: 2, x2: 6, coverage: 1 }]);
                expect(rows(1)).toMatchObject([{ x: 1, x2: 5, coverage: 1 }]);
            });

            store.dispatch(sampleSlice.actions.ungroup({ level: 1 }));
            await vi.waitFor(() =>
                expect(rows(0).map((row) => row.coverage)).toEqual([
                    1 / 3,
                    1,
                    2 / 3,
                ])
            );
        }
    );

    it("recomputes categorical frequencies for the samples in each group", async () => {
        const { store, view, summaryView } = await createMergeFacetsScenario(
            {
                samples: {
                    identity: {
                        data: {
                            values: [
                                { sample: "A" },
                                { sample: "B" },
                                { sample: "C" },
                            ],
                        },
                        idField: "sample",
                    },
                },
                spec: {
                    name: "segments",
                    data: {
                        // Sample A's intervals arrive out of start order.
                        values: [
                            { sample: "A", start: 2, end: 3, state: "active" },
                            { sample: "B", start: 0, end: 2, state: "quiet" },
                            { sample: "A", start: 0, end: 2, state: "active" },
                            { sample: "C", start: 0, end: 2, state: "quiet" },
                            { sample: "B", start: 2, end: 3, state: null },
                        ],
                    },
                    mark: "rect",
                    encoding: {
                        sample: { field: "sample" },
                        x: {
                            field: "start",
                            type: "quantitative",
                            scale: { zoom: true },
                        },
                        x2: { field: "end" },
                        tooltip: [{ field: "state" }],
                    },
                    aggregateSamples: [
                        {
                            name: "summary",
                            mark: "rect",
                            transform: [
                                {
                                    type: "categoricalCoverage",
                                    start: "start",
                                    end: "end",
                                    category: "state",
                                },
                                {
                                    type: "formula",
                                    expr: "datum.count / datum.total",
                                    as: "frequency",
                                },
                            ],
                            encoding: {
                                y: { field: "frequency", type: "quantitative" },
                                tooltip: [{ field: "category" }],
                            },
                        },
                    ],
                },
            },
            true
        );

        const summary = summaryView.getDataReadout();
        const segments = view.findDescendantByName("segments").getDataReadout();
        const firstSpan = () =>
            Array.from(summary.getFacetRows([0]) ?? []).find(
                (row) => row.start === 0 && row.category === "active"
            );

        store.dispatch(
            sampleSlice.actions.groupByNominal({
                attribute: { type: "SAMPLE_ATTRIBUTE", specifier: "tissue" },
                [AUGMENTED_KEY]: {
                    values: { A: "Heart", B: "Heart", C: "Lung" },
                },
            })
        );
        await vi.waitFor(() => {
            expect(firstSpan()).toMatchObject({
                end: 2,
                count: 1,
                total: 2,
                frequency: 0.5,
            });
            expect(
                Array.from(summary.getFacetRows([0])).find(
                    (row) => row.start === 2
                )
            ).toMatchObject({ end: 3, total: 1, frequency: 1 });
            expect(Array.from(summary.getFacetRows([1]))[0]).toMatchObject({
                category: "quiet",
                total: 1,
            });
        });

        store.dispatch(
            sampleSlice.actions.filterByNominal({
                attribute: { type: "SAMPLE_ATTRIBUTE", specifier: "filter" },
                values: ["keep"],
                remove: false,
                [AUGMENTED_KEY]: {
                    values: { A: "keep", B: "drop", C: "keep" },
                },
            })
        );
        await vi.waitFor(() => {
            expect(firstSpan()).toMatchObject({
                end: 3,
                count: 1,
                total: 1,
                frequency: 1,
            });
        });

        const span = firstSpan();
        const id = span[UNIQUE_ID_KEY];
        expect(id).toBeGreaterThan(0);
        expect(summary.findDatumByUniqueId(id)).toEqual(span);
        expect(segments.findDatumByUniqueId(id)).toBeUndefined();
    });
});

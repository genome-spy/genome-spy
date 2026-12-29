import { describe, expect, test, vi } from "vitest";

import Rectangle from "./layout/rectangle.js";
import ViewRenderingContext from "./renderingContext/viewRenderingContext.js";
import UnitView from "./unitView.js";
import LayerView from "./layerView.js";
import AxisView from "./axisView.js";
import {
    createBroadcastingTestViewContext,
    createHeadlessEngine,
} from "./testUtils.js";
import { registerLazyDataSource } from "../data/sources/dataSourceFactory.js";
import SingleAxisLazySource from "../data/sources/lazy/singleAxisLazySource.js";

/**
 * @typedef {import("./testUtils.js").BroadcastingViewContext} BroadcastingViewContext
 */

class NoOpRenderingContext extends ViewRenderingContext {
    /**
     * @param {import("../types/rendering.js").GlobalRenderingOptions} options
     */
    constructor(options) {
        super(options);
    }

    pushView() {
        //
    }

    popView() {
        //
    }

    renderMark() {
        //
    }
}

/**
 * @param {import("./view.js").default} root
 * @param {import("../spec/axis.js").AxisOrient} orient
 */
function findAxisView(root, orient) {
    /** @type {AxisView | undefined} */
    let axisView;

    root.visit((view) => {
        if (view instanceof AxisView && view.axisProps.orient === orient) {
            axisView = view;
        }
    });

    if (!axisView) {
        throw new Error("Axis not found for orient " + orient);
    }

    return axisView;
}

/**
 * @param {AxisView} axisView
 */
function findLabelsView(axisView) {
    const labelsView = axisView
        .getDescendants()
        .find(
            (view) => view instanceof UnitView && view.name === "labels_main"
        );

    if (!(labelsView instanceof UnitView)) {
        throw new Error("Axis labels view not found!");
    }

    return labelsView;
}

/**
 * @param {AxisView} axisView
 */
function findTicksAndLabelsView(axisView) {
    const ticksAndLabelsView = axisView
        .getDescendants()
        .find(
            (view) =>
                view instanceof LayerView && view.name === "ticks_and_labels"
        );

    if (!(ticksAndLabelsView instanceof LayerView)) {
        throw new Error("Axis ticks and labels view not found!");
    }

    return ticksAndLabelsView;
}

/**
 * @param {import("../spec/root.js").RootSpec} spec
 * @param {ReturnType<typeof createBroadcastingTestViewContext>} context
 */
async function createAndInitializeRoot(spec, context) {
    const { view } = await createHeadlessEngine(spec, { context });
    return view;
}

/**
 * @param {import("./view.js").default} root
 * @param {BroadcastingViewContext} context
 */
function reflow(root, context) {
    root.arrange(
        new NoOpRenderingContext({ picking: false }),
        Rectangle.create(0, 0, 320, 240),
        {
            firstFacet: true,
        }
    );
    context.emitBroadcast(root, "layoutComputed");
}

async function flushMicrotasks() {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
}

/**
 * @param {import("./view.js").default} root
 * @param {BroadcastingViewContext} context
 */
async function settleLayout(root, context) {
    let needsReflow = true;
    context.requestLayoutReflow = () => {
        needsReflow = true;
    };

    let iterations = 0;
    while (needsReflow) {
        needsReflow = false;
        reflow(root, context);
        await flushMicrotasks();
        iterations += 1;
        if (iterations > 10) {
            throw new Error("Layout did not settle.");
        }
    }
}

/**
 * @param {import("../spec/root.js").RootSpec} spec
 * @param {import("../spec/axis.js").AxisOrient} orient
 */
async function getSettledAxisSnapshot(spec, orient) {
    const context = createBroadcastingTestViewContext();
    const root = await createAndInitializeRoot(spec, context);
    const axis = findAxisView(root, orient);

    await settleLayout(root, context);

    const labelsView = findLabelsView(axis);
    /** @type {{ value: any, label: any, width: any }[]} */
    const rows = [];
    labelsView.getDataReadout().visitData((datum) => {
        rows.push({
            value: datum.value,
            label: datum.label,
            width: datum.labelWidth,
        });
    });

    const channel = orient === "left" || orient === "right" ? "y" : "x";

    return {
        extent: axis.getPerpendicularSize(),
        heuristicExtent: getHeuristicExtent(axis),
        domain: axis.dataParent.getScaleResolution(channel).getDomain(),
        rows,
    };
}

/**
 * @param {AxisView} axis
 */
function getHeuristicExtent(axis) {
    const mainChannel =
        axis.axisProps.orient === "left" || axis.axisProps.orient === "right"
            ? "y"
            : "x";

    let extent = (axis.axisProps.ticks && axis.axisProps.tickSize) || 0;

    if (axis.axisProps.labels) {
        extent += axis.axisProps.labelPadding;
        extent += mainChannel === "x" ? axis.axisProps.labelFontSize : 30;
    }

    if (axis.axisProps.title) {
        extent += axis.axisProps.titlePadding + axis.axisProps.titleFontSize;
    }

    return Math.min(
        axis.axisProps.maxExtent || Infinity,
        Math.max(axis.axisProps.minExtent || 0, extent)
    );
}

describe("Axis extent measurement", () => {
    test("labelLimit shortens categorical labels before measuring the axis", async () => {
        const short = "Short";
        const long = "Long categorical label with a descriptive suffix";
        const labelLimit = 72;
        /** @param {number} limit */
        const measure = (limit) =>
            getSettledAxisSnapshot(
                {
                    height: 100,
                    data: { values: [{ category: short }, { category: long }] },
                    mark: "point",
                    encoding: {
                        y: {
                            field: "category",
                            type: "nominal",
                            scale: { domain: [short, long] },
                            axis: { title: null, labelLimit: limit },
                        },
                    },
                },
                "left"
            );

        const limited = await measure(labelLimit);
        const unlimited = await measure(0);

        expect(limited.domain).toEqual([short, long]);
        expect(limited.rows.map(({ value }) => value)).toEqual([short, long]);
        expect(limited.rows[0].label).toBe(short);
        expect(limited.rows[1].label).toMatch(/\.\.\.$/);
        expect(limited.rows[1].width).toBeLessThanOrEqual(labelLimit);
        expect(unlimited.rows[1].label).toBe(long);
        expect(limited.extent).toBeLessThan(unlimited.extent);
    });

    test("endpoint labels stay inside a short y axis without changing its scale", async () => {
        /** @type {import("../spec/root.js").RootSpec} */
        const spec = {
            height: 55,
            data: { values: [-0.013, 0.0087] },
            mark: "point",
            encoding: {
                y: {
                    field: "data",
                    type: "quantitative",
                    axis: { title: null, tickCount: 3, labelFlush: true },
                },
            },
        };
        const before = await getSettledAxisSnapshot(spec, "left");
        const context = createBroadcastingTestViewContext();
        const root = await createAndInitializeRoot(
            { ...spec, config: { axisQuantitative: { style: "igv-axis" } } },
            context
        );
        await settleLayout(root, context);
        const axis = findAxisView(root, "left");
        const labels = Array.from(
            findLabelsView(axis).getDataReadout().getData()
        );
        const [lower, upper] = before.domain;
        expect(labels.map((row) => row.value)).toEqual([lower, upper]);
        expect(axis.axisProps.tickSize).toBe(4);
        // Keep the same gap to the domain line and the endpoint tick.
        const labelMark = findLabelsView(axis).mark;
        expect(labelMark.properties.xOffset).toBe(-3);
        expect(
            labels.map(
                (row) =>
                    Math.abs(row.labelOffset) - axis.axisProps.labelFontSize / 2
            )
        ).toEqual([3, 3]);

        expect(axis.dataParent.getScaleResolution("y").getDomain()).toEqual(
            before.domain
        );
        expect(
            labels.find((row) => row.value === lower)?.labelOffset
        ).toBeLessThan(0);
        expect(
            labels.find((row) => row.value === upper)?.labelOffset
        ).toBeGreaterThan(0);
        root.disposeSubtree();
    });

    test("axis labels propagate font props to text mark and measureText", async () => {
        const context = createBroadcastingTestViewContext();
        const root = await createAndInitializeRoot(
            {
                data: {
                    values: [{ category: "Alpha", value: 1 }],
                },
                config: {
                    axisBottom: {
                        labelFont: "Lato",
                        labelFontStyle: "italic",
                        labelFontWeight: "bold",
                    },
                },
                mark: "rect",
                encoding: {
                    x: { field: "category", type: "nominal" },
                    y: { field: "value", type: "quantitative" },
                    y2: { value: 0 },
                },
            },
            context
        );

        const axis = findAxisView(root, "bottom");
        const labelsView = findLabelsView(axis);
        const ticksAndLabelsView = findTicksAndLabelsView(axis);
        const measureTextTransform =
            /** @type {import("../spec/transform.js").MeasureTextParams[]} */ (
                ticksAndLabelsView.spec.transform
            ).find((transform) => transform.type === "measureText");
        const textMark = /** @type {import("../marks/text.js").default} */ (
            labelsView.mark
        );

        expect(textMark.properties.font).toBe("Lato");
        expect(textMark.properties.fontStyle).toBe("italic");
        expect(textMark.properties.fontWeight).toBe("bold");

        expect(measureTextTransform).toMatchObject({
            type: "measureText",
            field: "label",
            as: "labelWidth",
            font: "Lato",
            fontStyle: "italic",
            fontWeight: "bold",
            fontSize: axis.axisProps.labelFontSize,
        });
    });

    test("axis extent uses the font loaded by the text mark", async () => {
        const context = createBroadcastingTestViewContext();
        const configuredMeasurement = {
            measureWidth: (/** @type {string} */ text) => text.length * 10,
            getHeight: (/** @type {number} */ size) => size * 2,
        };
        vi.spyOn(context.textMetrics, "requestFont").mockReturnValue(
            configuredMeasurement
        );

        const root = await createAndInitializeRoot(
            {
                data: {
                    values: [{ category: "Alpha", value: 1 }],
                },
                config: {
                    text: { font: "Configured font" },
                },
                mark: "rect",
                encoding: {
                    x: {
                        field: "category",
                        type: "nominal",
                        axis: { labelAngle: 0, title: null },
                    },
                    y: { field: "value", type: "quantitative" },
                    y2: { value: 0 },
                },
            },
            context
        );

        const axis = findAxisView(root, "bottom");
        const textMark = /** @type {import("../marks/text.js").default} */ (
            findLabelsView(axis).mark
        );

        await settleLayout(root, context);

        const expectedLabelExtent = Math.ceil(
            configuredMeasurement.getHeight(Number(textMark.properties.size))
        );
        expect(axis.getPerpendicularSize()).toBe(
            axis.axisProps.tickSize +
                axis.axisProps.labelPadding +
                expectedLabelExtent
        );
    });

    test("locus axis measures both labels with their rendered fonts", async () => {
        const context = createBroadcastingTestViewContext();
        const { view: root } = await createHeadlessEngine(
            {
                data: {
                    values: [{ chrom: "long_contig_name", pos: 1 }],
                },
                config: {
                    text: {
                        font: "Lato",
                        fontStyle: "italic",
                    },
                    axisBottom: {
                        labelFontWeight: "bold",
                        chromLabelFontWeight: 500,
                    },
                },
                mark: "point",
                encoding: {
                    x: {
                        chrom: "chrom",
                        pos: "pos",
                        type: "locus",
                        scale: {
                            type: "locus",
                            assembly: {
                                contigs: [
                                    { name: "long_contig_name", size: 100 },
                                ],
                            },
                        },
                    },
                },
            },
            { context }
        );

        const axis = findAxisView(root, "bottom");
        const labelsView = findLabelsView(axis);
        const ticksAndLabelsView = findTicksAndLabelsView(axis);
        const chromosomeLabelsView = axis
            .getDescendants()
            .find(
                (view) =>
                    view instanceof UnitView &&
                    view.name === "chromosome_labels"
            );
        if (!(chromosomeLabelsView instanceof UnitView)) {
            throw new Error("Chromosome labels view not found!");
        }

        const transforms =
            /** @type {import("../spec/transform.js").TransformParams[]} */ (
                ticksAndLabelsView.spec.transform
            );
        const numericMeasure = transforms.find(
            (transform) =>
                transform.type === "measureText" && transform.field === "label"
        );
        const chromosomeMeasure = transforms.find(
            (transform) =>
                transform.type === "measureText" &&
                transform.field === "chromLabel"
        );

        expect(labelsView.spec.mark).toMatchObject({
            font: "Lato",
            fontStyle: "italic",
            fontWeight: "bold",
        });
        expect(numericMeasure).toMatchObject({
            as: "labelWidth",
            font: "Lato",
            fontStyle: "italic",
            fontWeight: "bold",
        });
        expect(chromosomeLabelsView.spec.mark).toMatchObject({
            font: "Lato",
            fontStyle: "normal",
            fontWeight: 500,
        });
        expect(chromosomeMeasure).toMatchObject({
            as: "chromLabelWidth",
            font: "Lato",
            fontStyle: "normal",
            fontWeight: 500,
        });
    });

    test("long chromosome names cull numeric labels and tick rules", async () => {
        const chrom = "HAMBI_2443_chromosome_circ_with_a_long_suffix";
        const context = createBroadcastingTestViewContext();
        await context.genomeStore.initialize({
            name: "custom",
            contigs: [{ name: chrom, size: 200_000_000 }],
        });
        const { view: root } = await createHeadlessEngine(
            {
                data: { values: [{ chrom, pos: 1 }] },
                scales: {
                    x: {
                        type: "locus",
                        domain: [
                            { chrom, pos: 1 },
                            { chrom, pos: 200_000_000 },
                        ],
                    },
                },
                mark: "point",
                encoding: {
                    x: {
                        chrom: "chrom",
                        pos: "pos",
                        type: "locus",
                    },
                },
            },
            { context }
        );

        const axis = findAxisView(root, "bottom");
        await settleLayout(root, context);

        const labelsView = findLabelsView(axis);
        const ticksAndLabelsView = findTicksAndLabelsView(axis);
        const ticksView = axis
            .getDescendants()
            .find((view) => view instanceof UnitView && view.name === "ticks");
        if (!(ticksView instanceof UnitView)) {
            throw new Error("Axis ticks view not found!");
        }

        const labelValues = Array.from(
            labelsView.getDataReadout().getData()
        ).map((datum) => datum.value);
        const tickValues = Array.from(ticksView.getDataReadout().getData()).map(
            (datum) => datum.value
        );
        expect(tickValues).toEqual(labelValues);
        expect(ticksView.spec.transform).toBeUndefined();
        expect(labelsView.spec.transform).toEqual([
            { type: "filter", expr: "datum.labelVisible" },
        ]);
        expect(ticksAndLabelsView.spec.transform).toContainEqual(
            expect.objectContaining({
                type: "axisLabelLayout",
                chromLabelSpacing: 5,
                labelFlush: false,
            })
        );
        expect(labelsView.spec.encoding.xOffset).toBeUndefined();
        expect(labelsView.spec.params).toBeUndefined();
        expect(labelsView.spec.mark.viewportEdgeFadeWidthLeft).toBeUndefined();
        expect(
            labelsView.spec.mark.viewportEdgeFadeDistanceLeft
        ).toBeUndefined();
    });

    test("vertical locus axes preserve chromosome range alignment", async () => {
        const chrom = "long_contig_name";
        const context = createBroadcastingTestViewContext();
        const { view: root } = await createHeadlessEngine(
            {
                data: { values: [{ chrom, pos: 1 }] },
                mark: "point",
                encoding: {
                    y: {
                        chrom: "chrom",
                        pos: "pos",
                        type: "locus",
                        scale: {
                            type: "locus",
                            assembly: {
                                contigs: [{ name: chrom, size: 1000 }],
                            },
                        },
                    },
                },
            },
            { context }
        );

        const axis = findAxisView(root, "left");
        const ticksAndLabelsView = findTicksAndLabelsView(axis);

        expect(ticksAndLabelsView.spec.transform).toContainEqual(
            expect.objectContaining({
                type: "axisLabelLayout",
                channel: "y",
                chromLabelAlign: "left",
            })
        );
    });

    test("ordinary overlap removal preserves tick rules", async () => {
        const values = Array.from({ length: 9 }, (_, index) => index * 1e8);
        const context = createBroadcastingTestViewContext();
        const { view: root } = await createHeadlessEngine(
            {
                data: { values: values.map((value) => ({ value })) },
                mark: "point",
                encoding: {
                    x: {
                        field: "value",
                        type: "quantitative",
                        scale: { domain: [0, 8e8] },
                        axis: {
                            values,
                            tickCount: 20,
                            format: ",d",
                        },
                    },
                },
            },
            { context }
        );

        const axis = findAxisView(root, "bottom");
        await settleLayout(root, context);
        const labelsView = findLabelsView(axis);
        const ticksView = axis
            .getDescendants()
            .find((view) => view instanceof UnitView && view.name === "ticks");
        if (!(ticksView instanceof UnitView)) {
            throw new Error("Axis ticks view not found!");
        }

        const tickValues = Array.from(ticksView.getDataReadout().getData()).map(
            (datum) => datum.value
        );
        const labelValues = Array.from(
            labelsView.getDataReadout().getData()
        ).map((datum) => datum.value);

        expect(tickValues).toEqual(values);
        expect(labelValues.length).toBeLessThan(tickValues.length);
        expect(labelValues.at(0)).toBe(values.at(0));
        expect(labelValues.at(-1)).toBe(values.at(-1));
    });

    test("combines measured tick height and multiline axis title", async () => {
        const context = createBroadcastingTestViewContext();
        const root = await createAndInitializeRoot(
            {
                data: { values: [{ group: "A\nB" }] },
                mark: "point",
                encoding: {
                    x: {
                        field: "group",
                        type: "nominal",
                        axis: {
                            labelAngle: 0,
                            title: "Top\nBottom",
                            titleFontSize: 10,
                            labelFontSize: 10,
                        },
                    },
                },
            },
            context
        );
        await settleLayout(root, context);
        // 9 px for ticks and gap, 25 for title and gap, plus both label lines.
        expect(
            findAxisView(root, "bottom").getPerpendicularSize()
        ).toBeGreaterThan(54);
    });

    test("long categorical labels increase bottom axis extent after layout", async () => {
        const context = createBroadcastingTestViewContext();
        const root = await createAndInitializeRoot(
            {
                data: {
                    values: [
                        {
                            category:
                                "Very long category label for axis extent",
                            value: 1,
                        },
                        {
                            category: "Another very long category label",
                            value: 2,
                        },
                    ],
                },
                mark: "rect",
                encoding: {
                    x: { field: "category", type: "nominal" },
                    y: { field: "value", type: "quantitative" },
                    y2: { value: 0 },
                },
            },
            context
        );

        const axis = findAxisView(root, "bottom");
        const heuristicExtent = getHeuristicExtent(axis);

        await settleLayout(root, context);

        expect(axis.getPerpendicularSize()).toBeGreaterThan(heuristicExtent);
    });

    test("zoom-driven extent updates keep the existing axis subtree alive", async () => {
        const context = createBroadcastingTestViewContext();
        const root = await createAndInitializeRoot(
            {
                data: {
                    values: [
                        { x: 0, y: 0 },
                        { x: 1, y: 10 },
                        { x: 2, y: 100000 },
                    ],
                },
                mark: "point",
                encoding: {
                    x: { field: "x", type: "quantitative" },
                    y: {
                        field: "y",
                        type: "quantitative",
                        scale: {
                            domain: [0, 10],
                            zoom: { extent: [0, 100000] },
                        },
                    },
                },
            },
            context
        );

        const axis = findAxisView(root, "left");
        const labelsView = findLabelsView(axis);
        const ticksView = axis
            .getDescendants()
            .find((view) => view instanceof UnitView && view.name === "ticks");

        const initialExtent = axis.getPerpendicularSize();

        await settleLayout(root, context);

        const afterInitialLayout = axis.getPerpendicularSize();
        const rootContainer = /** @type {import("./concatView.js").default} */ (
            root
        );
        const firstChild = /** @type {import("./view.js").default} */ (
            rootContainer.children[0]
        );

        await firstChild.getScaleResolution("y").zoomTo([0, 100000], 0);
        await flushMicrotasks();

        expect(axis.getPerpendicularSize()).toBeGreaterThan(
            Math.max(initialExtent, afterInitialLayout)
        );
        expect(findLabelsView(axis)).toBe(labelsView);
        expect(
            axis
                .getDescendants()
                .find(
                    (view) => view instanceof UnitView && view.name === "ticks"
                )
        ).toBe(ticksView);
    });

    test("implicit and explicit quantitative domains settle to the same y-axis extent", async () => {
        const values = [0, 10];

        /** @type {import("../spec/root.js").RootSpec} */
        const baseSpec = {
            data: { values },
            mark: "point",
            encoding: {
                y: { field: "data", type: "quantitative" },
            },
            view: { stroke: "lightgray" },
        };

        const implicitSnapshot = await getSettledAxisSnapshot(baseSpec, "left");
        const explicitSnapshot = await getSettledAxisSnapshot(
            {
                ...baseSpec,
                encoding: {
                    ...baseSpec.encoding,
                    y: {
                        ...baseSpec.encoding.y,
                        type: "quantitative",
                        scale: {
                            domain: [0, 10],
                            zoom: { extent: [-100000, 100000] },
                        },
                    },
                },
            },
            "left"
        );

        expect(implicitSnapshot.extent).toBe(explicitSnapshot.extent);
    });

    test.each([0, 12345.6789])(
        "degenerate quantitative domain %s does not grow measured y-axis extent",
        async (value) => {
            const context = createBroadcastingTestViewContext();
            const root = await createAndInitializeRoot(
                {
                    data: {
                        values: [{ y: value }],
                    },
                    mark: "point",
                    encoding: {
                        y: {
                            field: "y",
                            type: "quantitative",
                            scale: {
                                domain: [value, value],
                                zero: false,
                                nice: false,
                            },
                            axis: { format: ".8f" },
                        },
                    },
                },
                context
            );

            const axis = findAxisView(root, "left");
            const initialExtent = axis.getPerpendicularSize();

            await settleLayout(root, context);

            expect(axis.getPerpendicularSize()).toBe(initialExtent);
        }
    );

    test.each(/** @type {const} */ (["quantitative", "nominal"]))(
        "empty %s domains defer measured extent until valid data arrive",
        async (type) => {
            const context = createBroadcastingTestViewContext();
            const root = await createAndInitializeRoot(
                {
                    name: "empty-series",
                    data: { values: [] },
                    mark: "point",
                    encoding: {
                        y: {
                            field: "value",
                            type,
                            ...(type === "quantitative"
                                ? { scale: { zero: false, nice: false } }
                                : {}),
                            axis: {
                                title: null,
                                ...(type === "quantitative"
                                    ? { format: ".8f" }
                                    : {}),
                            },
                        },
                    },
                },
                context
            );
            try {
                const axis = findAxisView(root, "left");
                const initialExtent = axis.getPerpendicularSize();
                await settleLayout(root, context);
                expect(axis.getPerpendicularSize()).toBe(initialExtent);

                const series = root
                    .getDescendants()
                    .find((view) => view.name === "empty-series");
                const source =
                    /** @type {import("../data/sources/inlineSource.js").default} */ (
                        series.getDataSource()
                    );
                source.updateDynamicData(
                    type === "quantitative"
                        ? [{ value: 1 }, { value: 2 }]
                        : [
                              { value: "A category with a long label" },
                              { value: "Another long category label" },
                          ]
                );
                await settleLayout(root, context);
                expect(axis.getPerpendicularSize()).toBeGreaterThan(
                    initialExtent
                );
            } finally {
                root.disposeSubtree();
            }
        }
    );

    test("a usable partial shared domain measures labels while a lazy contributor remains pending", async () => {
        class PendingSource extends SingleAxisLazySource {
            /**
             * @param {object} params
             * @param {import("./view.js").default} view
             */
            constructor(params, view) {
                super(view, "x");
            }

            onDomainChanged() {
                // Keep the source pending while the shared axis measures labels.
            }
        }
        const unregister = registerLazyDataSource(
            /** @returns {params is {type: "axisExtentPending"}} */
            (params) => params.type === "axisExtentPending",
            PendingSource
        );
        const context = createBroadcastingTestViewContext();
        /** @type {import("./view.js").default | undefined} */
        let root;
        try {
            root = await createAndInitializeRoot(
                {
                    layer: [
                        {
                            data: {
                                values: [
                                    { x: 0, y: 0 },
                                    { x: 1, y: 1 },
                                ],
                            },
                            mark: "point",
                            encoding: {
                                x: { field: "x", type: "quantitative" },
                                y: {
                                    field: "y",
                                    type: "quantitative",
                                    axis: { format: ".8f", title: null },
                                },
                            },
                        },
                        {
                            name: "pending-series",
                            data: {
                                lazy: /** @type {any} */ ({
                                    type: "axisExtentPending",
                                }),
                            },
                            mark: "point",
                            encoding: {
                                x: { field: "x", type: "quantitative" },
                                y: { field: "y", type: "quantitative" },
                            },
                        },
                    ],
                },
                context
            );
            const pending = /** @type {UnitView} */ (
                root
                    .getDescendants()
                    .find((view) => view.name === "pending-series")
            );
            const axis = findAxisView(root, "left");
            expect(pending.getDataReadout().isPublicationReady()).toBe(false);
            expect(pending.getScaleResolution("y").getDomain()).toEqual([0, 1]);
            const initialExtent = axis.getPerpendicularSize();
            await settleLayout(root, context);
            expect(axis.getPerpendicularSize()).toBeGreaterThan(initialExtent);
            expect(pending.getDataReadout().isPublicationReady()).toBe(false);
        } finally {
            root?.disposeSubtree();
            unregister();
        }
    });

    test("zoomed vertical locus labels do not grow left axis extent", async () => {
        const context = createBroadcastingTestViewContext();
        const { view: root } = await createHeadlessEngine(
            {
                data: {
                    values: [{ x: 0, chrom: "chr1", pos: 1 }],
                },
                mark: "point",
                encoding: {
                    x: { field: "x", type: "quantitative" },
                    y: {
                        chrom: "chrom",
                        pos: "pos",
                        type: "locus",
                        scale: {
                            type: "locus",
                            assembly: {
                                contigs: [{ name: "chr1", size: 200_000_000 }],
                            },
                            domain: [
                                { chrom: "chr1", pos: 1 },
                                { chrom: "chr1", pos: 200_000_000 },
                            ],
                            zoom: {
                                extent: [
                                    { chrom: "chr1", pos: 1 },
                                    { chrom: "chr1", pos: 200_000_000 },
                                ],
                            },
                        },
                    },
                },
            },
            { context }
        );

        const axis = findAxisView(root, "left");
        await settleLayout(root, context);
        const initialExtent = axis.getPerpendicularSize();

        const rootContainer = /** @type {import("./concatView.js").default} */ (
            root
        );
        const firstChild = /** @type {import("./view.js").default} */ (
            rootContainer.children[0]
        );

        // Exact locus tick labels become much longer at this zoom level.
        await firstChild
            .getScaleResolution("y")
            .zoomTo([100_000_000, 100_000_005], 0);
        await settleLayout(root, context);

        expect(axis.getPerpendicularSize()).toBe(initialExtent);
    });
});

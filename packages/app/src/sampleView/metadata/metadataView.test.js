import { initializeColumnarViewData } from "@genome-spy/core/data/columnarViewBinding.js";
// @vitest-environment jsdom
// @ts-check
import { beforeEach, describe, expect, it, vi } from "vitest";

import LayerView from "@genome-spy/core/view/layerView.js";
import UnitView from "@genome-spy/core/view/unitView.js";
import Tooltip from "@genome-spy/core/utils/ui/tooltip.js";
import { createTestViewContext } from "@genome-spy/core/view/testUtils.js";
import Rectangle from "@genome-spy/core/view/layout/rectangle.js";
import { normalizeClipOptions } from "@genome-spy/core/view/renderingContext/clipOptions.js";
import ViewRenderingContext from "@genome-spy/core/view/renderingContext/viewRenderingContext.js";
import { SampleLabelView } from "../sampleLabelView.js";
import {
    createSampleViewStub,
    createStoreStub,
} from "../../testUtils/appTestUtils.js";

const contextMenuMocks = vi.hoisted(() => ({
    contextMenu: vi.fn(),
}));

vi.mock("../attributeContextMenu.js", () => ({ default: () => [] }));
vi.mock("../../utils/ui/contextMenu.js", async (importOriginal) => {
    const actual = /** @type {any} */ (await importOriginal());
    return {
        ...actual,
        contextMenu: contextMenuMocks.contextMenu,
    };
});

/**
 * @typedef {object} SampleHierarchyStub
 * @prop {{ attributeNames: string[], attributeDefs: Record<string, any>, entities: Record<string, any> }} sampleMetadata
 * @prop {{ entities: Record<string, { indexNumber: number }> }} sampleData
 */

/**
 * @param {import("./metadataView.js").MetadataView} metadataView
 * @param {import("@genome-spy/core/data/dataFlow.js").default} dataFlow
 */
function assertFlowMatchesSubtree(metadataView, dataFlow) {
    const descendants = metadataView.getDescendants();
    const unitViews = descendants.filter((view) => view instanceof UnitView);
    const readouts = unitViews.filter((view) => view.getDataReadout());
    const dataSources = new Set(
        descendants.map((view) => view.getDataSource()).filter(Boolean)
    );
    const endpoints = metadataView.context.columnarBinding
        .debugNodes()
        .filter((node) => node.kind === "collector");
    expect(dataFlow.dataSources.length).toBe(dataSources.size);
    expect(Array.from(endpoints)).toHaveLength(readouts.length);
}

/**
 * @param {import("@genome-spy/core/view/view.js").default} view
 */
function isMetadataValueUnitView(view) {
    return (
        view instanceof UnitView &&
        !!view.spec.encoding?.color &&
        view.name.endsWith("-value")
    );
}

/**
 * @param {() => boolean} condition
 */
async function waitForCondition(condition) {
    const attempts = 10;
    for (let i = 0; i < attempts; i++) {
        if (condition()) {
            return;
        }
        await Promise.resolve();
    }
    throw new Error("Condition was not met in time.");
}

/**
 * @param {{
 *   metadataDef?: Record<string, any>,
 *   sampleMetadata?: {
 *     attributeNames: string[],
 *     attributeDefs: Record<string, any>,
 *     entities: Record<string, any>,
 *   },
 *   sampleDataEntities?: Record<string, { indexNumber: number }>,
 *   withSampleLabels?: boolean,
 * }} [options]
 */
async function createMetadataViewTestHarness(options = {}) {
    const { MetadataView } = await import("./metadataView.js");
    const transition = vi.fn(() => Promise.resolve());
    const requestRender = vi.fn();
    const context = createTestViewContext();
    context.animator =
        /** @type {import("@genome-spy/core/utils/animator.js").default} */ (
            /** @type {any} */ ({
                transition,
                requestRender,
                cancelTransition: vi.fn(),
            })
        );
    context.requestLayoutReflow = () => undefined;
    context.updateTooltip = () => undefined;
    context.getCurrentHover = () => undefined;
    context.addKeyboardListener = () => () => undefined;
    context.getNamedDataFromProvider = () => [];

    const store = createStoreStub({
        provenance: {
            present: {
                sampleView: {
                    sampleMetadata: {
                        attributeNames: [],
                        attributeDefs: {},
                        entities: {},
                    },
                },
            },
        },
    });

    const sampleMetadata = options.sampleMetadata ?? {
        attributeNames: ["foo", "bar"],
        attributeDefs: {
            foo: { type: "nominal" },
            bar: { type: "nominal" },
        },
        entities: {
            s1: { foo: "A", bar: "B" },
        },
    };

    /** @type {SampleHierarchyStub} */
    const sampleHierarchy = {
        sampleMetadata,
        sampleData: {
            entities: options.sampleDataEntities ?? {
                s1: { indexNumber: 0 },
            },
        },
    };

    const sampleView = createSampleViewStub({
        context,
        store,
        sampleHierarchy,
    });
    /** @type {any} */ (sampleView.spec).metadata = options.metadataDef ?? {};
    sampleView.findSampleForMouseEvent = () => undefined;

    const metadataView = new MetadataView(
        /** @type {any} */ (sampleView),
        /** @type {any} */ (sampleView)
    );
    sampleView.setChildren([metadataView]);
    if (options.withSampleLabels) {
        sampleView.appendChild(
            new SampleLabelView(
                /** @type {any} */ (sampleView),
                /** @type {any} */ (sampleView)
            )
        );
    }
    await initializeColumnarViewData(sampleView);

    sampleView.sampleHierarchy.sampleMetadata = sampleMetadata;
    await store.setState({
        provenance: {
            present: {
                sampleView: {
                    sampleMetadata,
                },
            },
        },
    });
    await metadataView.awaitMetadataReady();

    await waitForCondition(() =>
        sampleMetadata.attributeNames.every((attribute) =>
            metadataView
                .getDescendants()
                .some((view) => view.name === `attribute-${attribute}`)
        )
    );

    const attributeViews = Object.fromEntries(
        ["foo", "bar"].map((attribute) => [
            attribute,
            metadataView
                .getDescendants()
                .find((view) => view.name === `attribute-${attribute}`),
        ])
    );
    requestRender.mockClear();

    return {
        context,
        store,
        sampleView,
        metadataView,
        requestRender,
        transition,
        attributeViews,
    };
}

/**
 * @param {import("./metadataView.js").MetadataView} metadataView
 * @param {string} attribute
 */
function getAttributeLayerSpec(metadataView, attribute) {
    const view = metadataView
        .getDescendants()
        .find((view) => view.name === `attribute-${attribute}`);
    expect(view).toBeDefined();
    return /** @type {{ layer: any[] }} */ (view.spec);
}

/**
 * @param {import("./metadataView.js").MetadataView} metadataView
 * @param {string} attribute
 */
function getBackgroundLayerSpec(metadataView, attribute) {
    return getAttributeLayerSpec(metadataView, attribute).layer.find((layer) =>
        layer.name.endsWith("-missing-background")
    );
}

/**
 * @param {import("./metadataView.js").MetadataView} metadataView
 * @param {string} attribute
 */
function getBackgroundUnitView(metadataView, attribute) {
    return metadataView
        .getDescendants()
        .find(
            (view) =>
                view instanceof UnitView &&
                view.name === `attribute-${attribute}-missing-background`
        );
}

/**
 * @param {{
 *   metadataDef?: Record<string, any>,
 *   attributeDefs: Record<string, any>,
 * }} options
 */
function createMissingColorTestHarness(options) {
    const attributeNames = Object.keys(options.attributeDefs);
    return createMetadataViewTestHarness({
        metadataDef: options.metadataDef,
        sampleMetadata: {
            attributeNames,
            attributeDefs: options.attributeDefs,
            entities: {
                s1: Object.fromEntries(
                    attributeNames.map((attribute) => [attribute, "A"])
                ),
            },
        },
    });
}

describe("MetadataView", () => {
    beforeEach(() => {
        contextMenuMocks.contextMenu.mockReset();
    });

    it.each(["finishes", "fails"])("rebuild %s after disposal", async (end) => {
        const { context, metadataView, sampleView, store } =
            await createMetadataViewTestHarness({ withSampleLabels: true });
        const rowScale = metadataView.getScaleResolution("y");
        const [labels] = sampleView.children.filter(
            (view) => view instanceof SampleLabelView
        );
        const metadataSource = metadataView.getDataSource();
        const rowMembers = () =>
            new Set(rowScale.getOrderedMembers().map(({ view }) => view.name));
        expect(rowScale.isScaleInitialized()).toBe(true);
        /** @type {PromiseWithResolvers<void>} */
        const constructionStarted = Promise.withResolvers();
        /** @type {PromiseWithResolvers<void>} */
        const releaseConstruction = Promise.withResolvers();
        const releaseResource = vi.fn();
        const createView = context.createOrImportView.bind(context);
        const createSpy = vi
            .spyOn(context, "createOrImportView")
            .mockImplementation(async (...args) => {
                const view = await createView(...args);
                if (view instanceof LayerView) {
                    view.registerDisposer(releaseResource);
                }
                if (args[3] === "attribute-bar") {
                    constructionStarted.resolve();
                    await releaseConstruction.promise;
                    if (end === "fails") {
                        view.disposeSubtree();
                        throw new Error("Column construction failed");
                    }
                }
                return view;
            });

        try {
            const metadata = {
                ...sampleView.sampleHierarchy.sampleMetadata,
            };
            store.setState({
                provenance: {
                    present: { sampleView: { sampleMetadata: metadata } },
                },
            });
            await constructionStarted.promise;
            expect(metadataView.children).toHaveLength(1);
            expect(rowMembers()).toEqual(new Set([labels.name]));
            metadataView.disposeSubtree();
            const settled = metadataView.whenMetadataSettled();
            releaseConstruction.resolve();
            await settled;

            expect(releaseResource).toHaveBeenCalledTimes(2);
            expect(rowMembers()).toEqual(new Set([labels.name]));
            expect(context.dataFlow.dataSources).not.toContain(metadataSource);
            expect(context.dataFlow.dataSources).toContain(
                labels.getDataSource()
            );
            expect(store.getListenerCount()).toBe(1);
            const creations = createSpy.mock.calls.length;
            store.setState({
                provenance: {
                    present: {
                        sampleView: { sampleMetadata: { ...metadata } },
                    },
                },
            });
            await metadataView.whenMetadataSettled();
            expect(createSpy).toHaveBeenCalledTimes(creations);
        } finally {
            releaseConstruction.resolve();
            createSpy.mockRestore();
            sampleView.disposeSubtree();
        }
    });

    it("provides short attribute titles from metadata leaf labels", async () => {
        const { metadataView } = await createMetadataViewTestHarness({
            sampleMetadata: {
                attributeNames: [
                    "Annotations/MouseID",
                    "Annotations/CustomTitle",
                ],
                attributeDefs: {
                    "Annotations/MouseID": { type: "nominal" },
                    "Annotations/CustomTitle": {
                        type: "nominal",
                        title: "Custom",
                    },
                },
                entities: {
                    s1: {
                        "Annotations/MouseID": "M1",
                        "Annotations/CustomTitle": "C1",
                    },
                },
            },
        });

        expect(
            metadataView.getAttributeInfo("Annotations/MouseID").shortTitle
        ).toBe("MouseID");
        expect(
            metadataView.getAttributeInfo("Annotations/CustomTitle").shortTitle
        ).toBe("Custom");
    });

    it("does not reserve space for metadata attribute titles by default", async () => {
        const { attributeViews } = await createMetadataViewTestHarness();

        expect(attributeViews.foo.spec.title).toMatchObject({
            text: "foo",
            reserve: false,
        });
        expect(attributeViews.foo.spec.overhang).toEqual({ bottom: false });
    });

    it("shares sample placement without overwriting colliding metadata fields", async () => {
        const { metadataView } = await createMetadataViewTestHarness({
            sampleMetadata: {
                attributeNames: ["sample", "_sampleId", "clinical/score"],
                attributeDefs: {
                    sample: { type: "nominal" },
                    _sampleId: { type: "nominal" },
                    "clinical/score": { type: "quantitative", barScale: {} },
                },
                entities: {
                    s1: {
                        sample: "Control",
                        _sampleId: "A",
                        "clinical/score": 2,
                    },
                    s2: {
                        sample: "Treatment",
                        _sampleId: "B",
                        "clinical/score": 8,
                    },
                },
            },
            sampleDataEntities: {
                s1: { indexNumber: 7 },
                s2: { indexNumber: 3 },
            },
        });
        const values = /** @type {UnitView[]} */ (
            metadataView.getDescendants().filter(isMetadataValueUnitView)
        );
        const y = values[0].getScaleResolution("y");
        const scale =
            /** @type {import("@genome-spy/core/scales/scaleBand.js").CategoricalGapScale} */ (
                y.getScale()
            );
        const collectors = values.map((view) => view.getDataReadout());
        const revisions = collectors.map((collector) => collector.dataRevision);
        const positions = [scale("s1"), scale("s2")];

        expect(values).toHaveLength(3);
        expect(values.every((view) => view.getScaleResolution("y") === y)).toBe(
            true
        );
        expect(y.getDomain()).toEqual(["s1", "s2"]);
        expect(metadataView.getAttributeInfo("sample").scale.domain()).toEqual([
            "Control",
            "Treatment",
        ]);
        expect(
            metadataView.getAttributeInfo("_sampleId").scale.domain()
        ).toEqual(["A", "B"]);

        // Reordering sample identities updates placement without replaying metadata.
        scale.domain(["s2", "s1"]);
        expect([scale("s2"), scale("s1")]).toEqual(positions);
        expect(collectors.map((collector) => collector.dataRevision)).toEqual(
            revisions
        );

        metadataView.disposeSubtree();
    });

    it("publishes metadata color domains before an async rebuild becomes ready", async () => {
        const sampleMetadata = {
            attributeNames: ["group", "score"],
            attributeDefs: {
                group: { type: "nominal" },
                score: {
                    type: "quantitative",
                    scale: { zero: false, nice: false },
                },
            },
            entities: {
                s1: { group: "A", score: 1 },
                s2: { group: "B", score: 2 },
            },
        };
        const { metadataView, sampleView, store } =
            await createMetadataViewTestHarness({
                sampleMetadata,
                sampleDataEntities: {
                    s1: { indexNumber: 0 },
                    s2: { indexNumber: 1 },
                },
                withSampleLabels: true,
            });
        const rowScale = metadataView.getScaleResolution("y");
        const rowDomain = rowScale.getDomain().slice();
        expect(metadataView.getAttributeInfo("group").scale.domain()).toEqual([
            "A",
            "B",
        ]);
        expect(metadataView.getAttributeInfo("score").scale.domain()).toEqual([
            1, 2,
        ]);

        // Hold the rebuild before its dynamic source publishes the new rows.
        const syncGuideViews = metadataView.syncGuideViews.bind(metadataView);
        /** @type {PromiseWithResolvers<void>} */
        const publicationGate = Promise.withResolvers();
        /** @type {PromiseWithResolvers<void>} */
        const rebuildStarted = Promise.withResolvers();
        const syncSpy = vi
            .spyOn(metadataView, "syncGuideViews")
            .mockImplementation(async () => {
                rebuildStarted.resolve();
                await publicationGate.promise;
                return syncGuideViews();
            });

        try {
            const updatedMetadata = {
                ...sampleMetadata,
                entities: {
                    s1: { group: "C", score: 10 },
                    s2: { group: "D", score: 20 },
                },
            };
            sampleView.sampleHierarchy.sampleMetadata = updatedMetadata;
            store.setState({
                provenance: {
                    present: {
                        sampleView: { sampleMetadata: updatedMetadata },
                    },
                },
            });
            let ready = false;
            const metadataReady = metadataView.awaitMetadataReady().then(() => {
                ready = true;
            });
            await rebuildStarted.promise;
            expect(ready).toBe(false);

            publicationGate.resolve();
            await metadataReady;

            // Attribute actions and bookmark capture read these public scales.
            expect(
                metadataView.getAttributeInfo("group").scale.domain()
            ).toEqual(["C", "D"]);
            expect(
                metadataView.getAttributeInfo("score").scale.domain()
            ).toEqual([10, 20]);
            expect(metadataView.getScaleResolution("y")).toBe(rowScale);
            expect(rowScale.getDomain()).toEqual(rowDomain);
        } finally {
            publicationGate.resolve();
            syncSpy.mockRestore();
            sampleView.disposeSubtree();
        }
    });

    it("serializes overlapping metadata subtree rebuilds", async () => {
        const { metadataView, sampleView, store } =
            await createMetadataViewTestHarness();
        await metadataView.awaitMetadataReady();

        const initializeChildren = LayerView.prototype.initializeChildren;
        /** @type {() => void} */
        let releaseFirst = () => undefined;
        const firstCanContinue = new Promise((resolve) => {
            releaseFirst = () => resolve();
        });
        let firstIsBlocked = false;
        const initializeSpy = vi
            .spyOn(LayerView.prototype, "initializeChildren")
            .mockImplementation(
                /** @this {LayerView} */
                async function () {
                    if (!firstIsBlocked) {
                        firstIsBlocked = true;
                        await firstCanContinue;
                    }
                    return initializeChildren.call(this);
                }
            );

        /** @param {string} attribute */
        const updateMetadata = (attribute) => {
            const sampleMetadata = {
                attributeNames: [attribute],
                attributeDefs: {
                    [attribute]: { type: "nominal" },
                },
                entities: {
                    s1: { [attribute]: attribute },
                },
            };
            sampleView.sampleHierarchy.sampleMetadata = sampleMetadata;
            store.setState({
                provenance: {
                    present: {
                        sampleView: { sampleMetadata },
                    },
                },
            });
        };

        try {
            updateMetadata("stale");
            await waitForCondition(() => firstIsBlocked);

            updateMetadata("fresh");
            expect(initializeSpy).toHaveBeenCalledOnce();

            releaseFirst();
            await metadataView.awaitMetadataReady();
            await waitForCondition(() =>
                metadataView
                    .getDescendants()
                    .some((view) => view.name === "attribute-fresh")
            );

            const descendantNames = metadataView
                .getDescendants()
                .map((view) => view.name);
            expect(descendantNames).toContain("attribute-fresh");
            expect(descendantNames).not.toContain("attribute-stale");
            assertFlowMatchesSubtree(
                metadataView,
                metadataView.context.dataFlow
            );
        } finally {
            releaseFirst();
            initializeSpy.mockRestore();
        }
    });

    it("can reserve space for metadata attribute titles", async () => {
        const { attributeViews } = await createMetadataViewTestHarness({
            metadataDef: { titleReserve: true },
        });

        expect(attributeViews.foo.spec.title).toMatchObject({
            text: "foo",
            reserve: true,
        });
        expect(attributeViews.foo.spec.overhang).toEqual({ bottom: true });
    });

    it("uses the default metadata title", async () => {
        const { metadataView } = await createMetadataViewTestHarness();

        expect(metadataView.spec.title).toEqual({
            text: "Sample metadata",
            orient: "none",
        });
    });

    it("uses a configured metadata title", async () => {
        const { metadataView } = await createMetadataViewTestHarness({
            metadataDef: { title: "Clinical metadata" },
        });

        expect(metadataView.spec.title).toEqual({ text: "Clinical metadata" });
    });

    it("hides the metadata title when configured as null", async () => {
        const { metadataView } = await createMetadataViewTestHarness({
            metadataDef: { title: null },
        });

        expect(metadataView.spec.title).toBeNull();
    });

    it("clips metadata cells below the summary and within the inherited viewport", async () => {
        const { sampleView, metadataView } =
            await createMetadataViewTestHarness({
                sampleMetadata: {
                    attributeNames: ["Annotations/foo", "Annotations/bar"],
                    attributeDefs: {
                        "Annotations/foo": { type: "nominal" },
                        "Annotations/bar": { type: "nominal" },
                    },
                    entities: {
                        s1: {
                            "Annotations/foo": "A",
                            "Annotations/bar": "B",
                        },
                    },
                },
            });

        const summaryHeight = 12;
        sampleView.locationManager.clipBySummary = (coords) =>
            coords.modify({
                y: coords.y + summaryHeight,
                height: coords.height - summaryHeight,
            });

        const coords = Rectangle.create(10, 20, 120, 80);
        const inheritedClip = {
            rect: Rectangle.create(12, 40, 4, 20),
            clipX: true,
            clipY: false,
        };
        const rendering = new ViewRenderingContext({ picking: false });
        const renderMark = vi.spyOn(rendering, "renderMark");
        metadataView.arrange(rendering, coords, { clip: inheritedClip });

        const cell = renderMark.mock.calls.find(([mark]) =>
            isMetadataValueUnitView(mark.unitView)
        );
        expect(normalizeClipOptions(cell[1])).toMatchObject({
            clipX: true,
            clipY: true,
            rect: {
                x: inheritedClip.rect.x,
                x2: inheritedClip.rect.x2,
                y: coords.y + summaryHeight,
                y2: coords.y2,
            },
        });
    });

    it("does not apply the metadata content clip to group titles", async () => {
        const { metadataView } = await createMetadataViewTestHarness();
        const titleMarks = metadataView
            .getDescendants()
            .flatMap((view) =>
                view instanceof UnitView && view.name.startsWith("title")
                    ? [view.mark]
                    : []
            );

        expect(titleMarks.length).toBeGreaterThan(0);
        expect(
            titleMarks.every((mark) => mark.properties.clip === "never")
        ).toBe(true);
    });

    it("removes dataflow hosts when metadata is rebuilt", async () => {
        const { MetadataView } = await import("./metadataView.js");
        const context = createTestViewContext();
        context.animator =
            /** @type {import("@genome-spy/core/utils/animator.js").default} */ (
                /** @type {any} */ ({
                    transition: () => Promise.resolve(),
                    requestRender: () => undefined,
                })
            );
        context.requestLayoutReflow = () => undefined;
        context.updateTooltip = () => undefined;
        context.getCurrentHover = () => undefined;
        context.addKeyboardListener = () => () => undefined;
        context.getNamedDataFromProvider = () => [];

        const dataFlow = context.dataFlow;

        const store = createStoreStub({
            provenance: {
                present: {
                    sampleView: {
                        sampleMetadata: {
                            attributeNames: [],
                            attributeDefs: {},
                            entities: {},
                        },
                    },
                },
            },
        });

        /** @type {SampleHierarchyStub} */
        const sampleHierarchy = {
            sampleMetadata: {
                attributeNames: [],
                attributeDefs: {},
                entities: {},
            },
            sampleData: {
                entities: {
                    s1: { indexNumber: 0 },
                    s2: { indexNumber: 1 },
                },
            },
        };

        const sampleView = createSampleViewStub({
            context,
            store,
            sampleHierarchy,
        });
        const metadataView = new MetadataView(
            /** @type {any} */ (sampleView),
            /** @type {any} */ (sampleView)
        );
        sampleView.setChildren([metadataView]);
        await initializeColumnarViewData(sampleView);
        expect(store.getListenerCount()).toBe(1);
        expect(
            sampleView.compositeAttributeInfoSource.attributeInfoSourcesByType
                .SAMPLE_ATTRIBUTE
        ).toBeDefined();

        const getFlowSnapshot = () => {
            const unitViews = metadataView
                .getDescendants()
                .filter((view) => view instanceof UnitView);
            const firstUnitView = unitViews.find(isMetadataValueUnitView);

            const hasCollector = !!firstUnitView?.getDataReadout();
            const hasDataSource = !!metadataView.getDataSource();

            return {
                dataSources: dataFlow.dataSources.length,
                readouts: unitViews.filter((view) => view.getDataReadout())
                    .length,
                unitViews: unitViews.filter(isMetadataValueUnitView).length,
                hasCollector,
                hasDataSource,
            };
        };

        /**
         * @param {string[]} attributeNames
         * @param {Record<string, any>} entities
         */
        const updateMetadata = async (attributeNames, entities) => {
            const attributeDefs = Object.fromEntries(
                attributeNames.map((name) => [name, { type: "nominal" }])
            );
            const sampleMetadata = {
                attributeNames,
                attributeDefs,
                entities,
            };

            sampleView.sampleHierarchy.sampleMetadata = sampleMetadata;
            await store.setState({
                provenance: {
                    present: {
                        sampleView: {
                            sampleMetadata,
                        },
                    },
                },
            });
            await metadataView.awaitMetadataReady();
            await waitForCondition(() => {
                const valueViews = metadataView
                    .getDescendants()
                    .filter(isMetadataValueUnitView);
                return (
                    valueViews.length > 0 &&
                    valueViews.every((view) => view.getDataReadout())
                );
            });
        };

        await updateMetadata(["a", "b"], {
            s1: { a: "x", b: 1 },
            s2: { a: "y", b: 2 },
        });

        const initialSnapshot = getFlowSnapshot();
        assertFlowMatchesSubtree(metadataView, context.dataFlow);
        expect(initialSnapshot.hasCollector).toBe(true);
        expect(initialSnapshot.hasDataSource).toBe(true);

        await updateMetadata(["a"], {
            s1: { a: "x" },
            s2: { a: "y" },
        });

        const reducedSnapshot = getFlowSnapshot();
        assertFlowMatchesSubtree(metadataView, context.dataFlow);
        expect(reducedSnapshot.unitViews).toBeLessThan(
            initialSnapshot.unitViews
        );
        expect(reducedSnapshot.hasCollector).toBe(true);
        expect(reducedSnapshot.hasDataSource).toBe(true);

        await updateMetadata(["a"], {
            s1: { a: "z" },
            s2: { a: "w" },
        });

        const stableSnapshot = getFlowSnapshot();
        assertFlowMatchesSubtree(metadataView, context.dataFlow);
        expect(stableSnapshot).toEqual(reducedSnapshot);

        await updateMetadata(["a", "b"], {
            s1: { a: "x", b: 3 },
            s2: { a: "y", b: 4 },
        });

        const restoredSnapshot = getFlowSnapshot();
        assertFlowMatchesSubtree(metadataView, context.dataFlow);
        expect(restoredSnapshot).toEqual(initialSnapshot);

        metadataView.disposeSubtree();
        expect(store.getListenerCount()).toBe(0);
        expect(
            sampleView.compositeAttributeInfoSource.attributeInfoSourcesByType
                .SAMPLE_ATTRIBUTE
        ).toBeUndefined();
    });

    it("escapes dotted attribute names in encoding fields", async () => {
        const { MetadataView } = await import("./metadataView.js");
        const context = createTestViewContext();
        context.animator =
            /** @type {import("@genome-spy/core/utils/animator.js").default} */ (
                /** @type {any} */ ({
                    transition: () => Promise.resolve(),
                    requestRender: () => undefined,
                })
            );
        context.requestLayoutReflow = () => undefined;
        context.updateTooltip = () => undefined;
        context.getCurrentHover = () => undefined;
        context.addKeyboardListener = () => () => undefined;
        context.getNamedDataFromProvider = () => [];

        const store = createStoreStub({
            provenance: {
                present: {
                    sampleView: {
                        sampleMetadata: {
                            attributeNames: [],
                            attributeDefs: {},
                            entities: {},
                        },
                    },
                },
            },
        });

        /** @type {SampleHierarchyStub} */
        const sampleHierarchy = {
            sampleMetadata: {
                attributeNames: [],
                attributeDefs: {},
                entities: {},
            },
            sampleData: {
                entities: {
                    s1: { indexNumber: 0 },
                    s2: { indexNumber: 1 },
                },
            },
        };

        const sampleView = createSampleViewStub({
            context,
            store,
            sampleHierarchy,
        });
        const metadataView = new MetadataView(
            /** @type {any} */ (sampleView),
            /** @type {any} */ (sampleView)
        );
        sampleView.setChildren([metadataView]);
        await initializeColumnarViewData(sampleView);

        const sampleMetadata = {
            attributeNames: ["group1.foo", "plain"],
            attributeDefs: {
                "group1.foo": { type: "nominal" },
                plain: { type: "nominal" },
            },
            entities: {
                s1: { "group1.foo": "A", plain: "X" },
                s2: { "group1.foo": "B", plain: "Y" },
            },
        };

        sampleView.sampleHierarchy.sampleMetadata = sampleMetadata;
        await store.setState({
            provenance: {
                present: {
                    sampleView: {
                        sampleMetadata,
                    },
                },
            },
        });
        await metadataView.awaitMetadataReady();

        await waitForCondition(() => {
            const valueViews = metadataView
                .getDescendants()
                .filter(isMetadataValueUnitView);
            return (
                valueViews.length > 0 &&
                valueViews.every((view) => view.getDataReadout())
            );
        });

        const unitViews = metadataView
            .getDescendants()
            .filter(
                (view) => view instanceof UnitView && view.spec.encoding?.color
            );

        const dottedView = unitViews.find((view) => {
            const color = view.spec.encoding?.color;
            return color && /** @type {any} */ (color).field === "group1\\.foo";
        });
        expect(dottedView).toBeDefined();

        const plainView = unitViews.find((view) => {
            const color = view.spec.encoding?.color;
            return color && /** @type {any} */ (color).field === "plain";
        });
        expect(plainView).toBeDefined();

        metadataView.disposeSubtree();
    });

    it("uses the configured global metadata missing-value color", async () => {
        const { metadataView } = await createMissingColorTestHarness({
            metadataDef: {
                missingValueColor: "#dddddd",
            },
            attributeDefs: {
                status: { type: "nominal" },
            },
        });

        const backgroundLayer = getBackgroundLayerSpec(metadataView, "status");

        expect(backgroundLayer?.encoding.fill).toEqual({ value: "#dddddd" });
        expect(backgroundLayer?.encoding.fillOpacity).toEqual({ value: 1 });
        expect(backgroundLayer?.encoding.stroke).toEqual({ value: null });

        metadataView.disposeSubtree();
    });

    it("lets an attribute override the global missing-value color", async () => {
        const { metadataView } = await createMissingColorTestHarness({
            metadataDef: {
                missingValueColor: "#dddddd",
            },
            attributeDefs: {
                status: {
                    type: "nominal",
                    missingValueColor: "#cccccc",
                },
            },
        });

        const backgroundLayer = getBackgroundLayerSpec(metadataView, "status");

        expect(backgroundLayer?.encoding.fill).toEqual({ value: "#cccccc" });

        metadataView.disposeSubtree();
    });

    it("uses an opaque default missing-value color", async () => {
        const { metadataView } = await createMissingColorTestHarness({
            attributeDefs: {
                status: { type: "nominal" },
            },
        });

        const backgroundLayer = getBackgroundLayerSpec(metadataView, "status");

        expect(backgroundLayer?.encoding.fill).toEqual({ value: "#f0f0f0" });
        expect(backgroundLayer?.encoding.fillOpacity).toEqual({ value: 1 });

        metadataView.disposeSubtree();
    });

    it("omits the missing-value background layer when configured as null", async () => {
        const { metadataView } = await createMissingColorTestHarness({
            metadataDef: {
                missingValueColor: null,
            },
            attributeDefs: {
                status: { type: "nominal" },
            },
        });

        expect(getBackgroundLayerSpec(metadataView, "status")).toBeUndefined();
        expect(getBackgroundUnitView(metadataView, "status")).toBeUndefined();
        expect(
            getAttributeLayerSpec(metadataView, "status").layer
        ).toHaveLength(1);

        metadataView.disposeSubtree();
    });

    it("lets an attribute disable a configured global missing-value color", async () => {
        const { metadataView } = await createMissingColorTestHarness({
            metadataDef: {
                missingValueColor: "#dddddd",
            },
            attributeDefs: {
                status: {
                    type: "nominal",
                    missingValueColor: null,
                },
            },
        });

        expect(getBackgroundLayerSpec(metadataView, "status")).toBeUndefined();
        expect(getBackgroundUnitView(metadataView, "status")).toBeUndefined();
        expect(
            getAttributeLayerSpec(metadataView, "status").layer
        ).toHaveLength(1);

        metadataView.disposeSubtree();
    });

    it("omits the default missing-value background layer for bar-scale attributes", async () => {
        const { metadataView } = await createMissingColorTestHarness({
            attributeDefs: {
                score: {
                    type: "quantitative",
                    barScale: {},
                },
            },
        });

        expect(getBackgroundLayerSpec(metadataView, "score")).toBeUndefined();
        expect(getBackgroundUnitView(metadataView, "score")).toBeUndefined();
        expect(getAttributeLayerSpec(metadataView, "score").layer).toHaveLength(
            1
        );

        metadataView.disposeSubtree();
    });

    it("renders hierarchy for uploaded metadata converted with a separator", async () => {
        const { MetadataView } = await import("./metadataView.js");
        const context = createTestViewContext();
        context.animator =
            /** @type {import("@genome-spy/core/utils/animator.js").default} */ (
                /** @type {any} */ ({
                    transition: () => Promise.resolve(),
                    requestRender: () => undefined,
                })
            );
        context.requestLayoutReflow = () => undefined;
        context.updateTooltip = () => undefined;
        context.getCurrentHover = () => undefined;
        context.addKeyboardListener = () => () => undefined;
        context.getNamedDataFromProvider = () => [];

        const store = createStoreStub({
            provenance: {
                present: {
                    sampleView: {
                        sampleMetadata: {
                            attributeNames: [],
                            attributeDefs: {},
                            entities: {},
                        },
                    },
                },
            },
        });

        /** @type {SampleHierarchyStub} */
        const sampleHierarchy = {
            sampleMetadata: {
                attributeNames: [],
                attributeDefs: {},
                entities: {},
            },
            sampleData: {
                entities: {
                    s1: { indexNumber: 0 },
                    s2: { indexNumber: 1 },
                },
            },
        };

        const sampleView = createSampleViewStub({
            context,
            store,
            sampleHierarchy,
        });
        const metadataView = new MetadataView(
            /** @type {any} */ (sampleView),
            /** @type {any} */ (sampleView)
        );
        sampleView.setChildren([metadataView]);
        await initializeColumnarViewData(sampleView);

        // Simulates uploaded metadata where delimiter "." was converted to "/".
        const sampleMetadata = {
            attributeNames: ["clinical/age", "clinical/status", "plain"],
            attributeDefs: {
                "clinical/age": { type: "quantitative" },
                "clinical/status": { type: "nominal" },
                plain: { type: "nominal" },
            },
            entities: {
                s1: { "clinical/age": 10, "clinical/status": "A", plain: "X" },
                s2: { "clinical/age": 20, "clinical/status": "B", plain: "Y" },
            },
        };

        sampleView.sampleHierarchy.sampleMetadata = sampleMetadata;
        await store.setState({
            provenance: {
                present: {
                    sampleView: {
                        sampleMetadata,
                    },
                },
            },
        });

        await waitForCondition(() =>
            metadataView
                .getDescendants()
                .some((view) => view.name === "attributeGroup-clinical")
        );

        const clinicalGroupView = metadataView
            .getDescendants()
            .find((view) => view.name === "attributeGroup-clinical");
        expect(clinicalGroupView).toBeDefined();
        expect(clinicalGroupView?.explicitName).toBe("attributeGroup-clinical");

        metadataView.disposeSubtree();
    });

    it("switches highlighted attributes without restarting the dimming transition", async () => {
        const { metadataView, requestRender, transition, attributeViews } =
            await createMetadataViewTestHarness();

        metadataView.handleInteraction(
            /** @type {any} */ ({
                type: "mousemove",
                target: attributeViews.foo,
            }),
            false
        );

        expect(metadataView._attributeHighlighState.currentAttribute).toBe(
            "foo"
        );
        expect(transition).toHaveBeenCalledTimes(1);
        const enterTransition = /** @type {any[][]} */ (
            transition.mock.calls
        )[0];
        expect(enterTransition).toBeDefined();
        expect(enterTransition[0]).toMatchObject({
            to: 0.1,
            duration: 1000,
            delay: 500,
        });
        expect(requestRender).toHaveBeenCalledTimes(1);

        metadataView.handleInteraction(
            /** @type {any} */ ({
                type: "mousemove",
                target: attributeViews.bar,
            }),
            false
        );

        expect(metadataView._attributeHighlighState.currentAttribute).toBe(
            "bar"
        );
        expect(transition).toHaveBeenCalledTimes(1);
        expect(requestRender).toHaveBeenCalledTimes(2);

        metadataView.disposeSubtree();
    });

    it("keeps the current highlight when the pointer moves over gaps between attributes", async () => {
        const { metadataView, requestRender, transition, attributeViews } =
            await createMetadataViewTestHarness();

        metadataView.handleInteraction(
            /** @type {any} */ ({
                type: "mousemove",
                target: attributeViews.foo,
            }),
            false
        );

        transition.mockClear();
        requestRender.mockClear();

        metadataView.handleInteraction(
            /** @type {any} */ ({
                type: "mousemove",
                target: metadataView,
            }),
            false
        );

        expect(metadataView._attributeHighlighState.currentAttribute).toBe(
            "foo"
        );
        expect(transition).not.toHaveBeenCalled();
        expect(requestRender).not.toHaveBeenCalled();

        metadataView.disposeSubtree();
    });

    it("does not update tooltip while a mouse button is pressed", async () => {
        const { context, sampleView, metadataView, attributeViews } =
            await createMetadataViewTestHarness();

        const updateTooltip = vi.fn();
        context.updateTooltip = updateTooltip;
        sampleView.findSampleForMouseEvent = () => ({ id: "s1" });

        metadataView.handleInteraction(
            /** @type {any} */ ({
                type: "mousemove",
                target: attributeViews.foo,
                mouseEvent: { buttons: 1 },
            }),
            false
        );

        expect(updateTooltip).not.toHaveBeenCalled();

        metadataView.disposeSubtree();
    });

    it("keeps the hovered metadata tooltip row visible", async () => {
        const { context, sampleView, metadataView, attributeViews } =
            await createMetadataViewTestHarness();

        const scrollIntoView = vi.fn();
        const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
        HTMLElement.prototype.scrollIntoView = scrollIntoView;

        try {
            /** @type {(id: string) => Promise<import("lit").TemplateResult>} */
            let tooltipConverter;
            context.updateTooltip = vi.fn((_id, converter) => {
                tooltipConverter = converter;
            });
            sampleView.findSampleForMouseEvent = () => ({ id: "s1" });
            const tooltipContainer = document.createElement("div");
            const tooltip = new Tooltip(tooltipContainer);
            tooltip.mouseCoords = [0, 0];

            metadataView.handleInteraction(
                /** @type {any} */ ({
                    type: "mousemove",
                    target: attributeViews.bar,
                    mouseEvent: { buttons: 0 },
                }),
                false
            );

            tooltip.setContent(
                await tooltipConverter(JSON.stringify(["s1", "bar"]))
            );

            const scroller = tooltipContainer.querySelector(
                ".autoscroll-container"
            );
            expect(scroller).not.toBeNull();
            expect(scroller?.querySelector("tr.hovered th")?.textContent).toBe(
                "bar"
            );
            await Promise.resolve();
            expect(scrollIntoView).toHaveBeenCalledWith({
                block: "nearest",
                inline: "nearest",
            });

            tooltip.setContent(
                await tooltipConverter(JSON.stringify(["s1", "foo"]))
            );

            const updatedScroller = tooltipContainer.querySelector(
                ".autoscroll-container"
            );
            expect(
                updatedScroller?.querySelector("tr.hovered th")?.textContent
            ).toBe("foo");
            await Promise.resolve();
            expect(scrollIntoView).toHaveBeenCalledTimes(2);
        } finally {
            HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
            metadataView.disposeSubtree();
        }
    });

    it("clears attribute highlight on mouseleave without an exit delay", async () => {
        const { metadataView, requestRender, transition, attributeViews } =
            await createMetadataViewTestHarness();

        metadataView.handleInteraction(
            /** @type {any} */ ({
                type: "mousemove",
                target: attributeViews.foo,
            }),
            false
        );

        transition.mockClear();
        requestRender.mockClear();
        metadataView._attributeHighlighState.backgroundOpacity = 0.1;

        metadataView.handleInteraction(
            /** @type {any} */ ({
                type: "mouseleave",
            }),
            false
        );

        expect(metadataView._attributeHighlighState.currentAttribute).toBe(
            undefined
        );
        expect(transition).toHaveBeenCalledTimes(1);
        const leaveTransition = /** @type {any[][]} */ (
            transition.mock.calls
        )[0];
        expect(leaveTransition).toBeDefined();
        expect(leaveTransition[0]).toMatchObject({
            to: 1.0,
            duration: 200,
            delay: 0,
        });
        expect(requestRender).toHaveBeenCalledTimes(1);

        metadataView.disposeSubtree();
    });
});

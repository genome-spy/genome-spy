// @vitest-environment jsdom

import { afterEach, beforeEach, expect, test, vi } from "vitest";
import InlineSource from "@genome-spy/core/data/sources/inlineSource.js";
import GenomeStore from "@genome-spy/core/genome/genomeStore.js";
import { createHeadlessEngine } from "@genome-spy/core/genomeSpy/headlessBootstrap.js";
import { createTestViewContext } from "@genome-spy/core/view/testUtils.js";
import { intervalSelection } from "@genome-spy/core/selection/index.js";
import { createSvg } from "@genome-spy/core/svg/index.js";
import { INTERNAL_DEFAULT_CONFIG } from "@genome-spy/core/config/defaultConfig.js";
import { resolveBaseConfig } from "@genome-spy/core/config/resolveConfig.js";
import {
    DEFAULT_THEME_NAME,
    resolveThemeSelection,
} from "@genome-spy/core/config/themes.js";
import {
    getParamSelector,
    getViewSelector,
} from "@genome-spy/core/view/viewSelectors.js";
import App from "./app.js";
import { sampleSlice } from "./sampleView/state/sampleSlice.js";
import { paramProvenanceSlice } from "./state/paramProvenanceSlice.js";
import { createBookmarkWithCurrentState } from "./bookmark/bookmarkState.js";
import { restoreBookmark } from "./bookmark/bookmark.js";
import { compressToUrlHash, decompressFromUrlHash } from "./utils/urlHash.js";
import { createAgentApi } from "./agentApi/index.js";
import BaseDialog from "./components/generic/baseDialog.js";
import { ImportMetadataFromSourceDialog } from "./sampleView/metadata/importMetadataFromSourceDialog.js";

const figwigMetadata = vi.hoisted(() => ({
    getTracks: vi.fn(),
    close: vi.fn(),
}));

vi.mock("@genome-spy/figwig", () => ({
    FigWig: class {
        getTracks = figwigMetadata.getTracks;
        close = figwigMetadata.close;
    },
}));

// Exercise the real App shell and lifecycle while replacing only GPU startup.
vi.mock("@genome-spy/core/styles/genome-spy.css.js", () => ({ default: "" }));
/** @type {App[]} */
const apps = [];

beforeEach(() => {
    window.history.replaceState(
        null,
        "",
        window.location.pathname + window.location.search
    );
});

afterEach(() => {
    for (const app of apps.splice(0)) {
        app.finalize();
        app.genomeSpy.destroy();
        app.appContainer.remove();
    }
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

/**
 * @param {import("@genome-spy/core/spec/parameter.js").Parameter[]} [params]
 * @param {import("./appTypes.js").AppEmbedOptions} [options]
 * @param {Partial<import("./spec/appSpec.js").AppRootSpec>} [specOverrides]
 * @returns {Promise<App>}
 */
async function createApp(params = [], options = {}, specOverrides = {}) {
    const container = document.createElement("div");
    document.body.append(container);
    const app = new App(
        container,
        {
            name: "host",
            params,
            scales: {
                x: {
                    name: "locus",
                    type: "locus",
                    assembly: { contigs: [{ name: "chrA", size: 1000 }] },
                    domain: [0, 1000],
                    zoom: true,
                },
            },
            vconcat: [
                {
                    name: "annotation",
                    data: { values: [{ chrom: "chrA", pos: 100 }] },
                    mark: "point",
                    encoding: {
                        x: { chrom: "chrom", pos: "pos", type: "locus" },
                    },
                },
            ],
            ...specOverrides,
        },
        { embedMode: "embedded", ...options }
    );
    vi.spyOn(app.genomeSpy, "launch").mockImplementation(async function () {
        const context = createTestViewContext(
            {},
            {
                baseConfig: resolveBaseConfig({
                    defaultConfig: INTERNAL_DEFAULT_CONFIG,
                    builtInTheme: resolveThemeSelection(DEFAULT_THEME_NAME),
                }),
                genomeStore: new GenomeStore("."),
                isViewConfiguredVisible: (view) =>
                    this.viewVisibilityPredicate(view),
            }
        );
        // Preserve App's SampleView factory for every recursive construction.
        context.createOrImportView = (
            spec,
            layoutParent,
            dataParent,
            name,
            validator,
            options
        ) =>
            this.viewFactory.createOrImportView(
                spec,
                context,
                layoutParent,
                dataParent,
                name,
                validator,
                options
            );
        context.isViewSpec = (spec) => this.viewFactory.isViewSpec(spec);
        this.animator = context.animator;
        this.genomeStore = context.genomeStore;
        await createHeadlessEngine(this.spec, {
            context,
            onViewHierarchyCreated: (view) => {
                this.viewRoot = view;
                this.initializeViewVisibility();
            },
        });
        this.container.append(document.createElement("canvas"));
        return true;
    });
    apps.push(app);
    expect(await app.launch()).toBe(true);
    return app;
}

/**
 * @param {"A" | "B"} dataset
 * @returns {import("./spec/sampleView.js").SampleSpec}
 */
function cohortSpec(dataset) {
    const rows =
        dataset === "A"
            ? [
                  { sample: "s1", status: "control", oldOnly: 1 },
                  { sample: "s2", status: "case", oldOnly: 2 },
              ]
            : [
                  { sample: "s1", status: "new-one", newOnly: 3 },
                  { sample: "s2", status: "new-two", newOnly: 4 },
              ];
    return {
        name: "cohort",
        params: [
            {
                name: "threshold",
                value: 1,
                bind: { input: "range", min: 0, max: 10 },
            },
        ],
        samples: { identity: "metadata" },
        metadata: {
            sources: [
                {
                    id: "panel",
                    initialLoad: dataset === "A" ? ["status"] : "*",
                    backend: { backend: "data", data: { values: rows } },
                },
            ],
        },
        data: {
            values: rows.map(({ sample }, index) => ({
                sample,
                chrom: "chrA",
                pos: 200 + index * 100,
            })),
        },
        spec: {
            name: "signal",
            params: [
                {
                    name: "brush",
                    select: { type: "interval", encodings: ["x"] },
                },
            ],
            mark: "point",
            encoding: {
                sample: { field: "sample" },
                x: { chrom: "chrom", pos: "pos", type: "locus" },
            },
        },
    };
}

test("a URL bookmark defers Coverage and leaves Detail under parameter control", async () => {
    const coverageSelector = { scope: [], view: "coverage" };
    const detailSelector = { scope: [], view: "detail" };
    const hiddenCoverage = { ...coverageSelector, visible: false };
    window.history.replaceState(
        null,
        "",
        compressToUrlHash({
            viewSettings: {
                visibilities: [
                    hiddenCoverage,
                    { ...detailSelector, visible: true },
                ],
            },
        })
    );
    const loadInline = InlineSource.prototype.load;
    const load = vi.spyOn(InlineSource.prototype, "load");
    const app = await createApp(
        [{ name: "mode", value: "overview" }],
        {
            embedMode: "standalone",
            initialVisibilityOverrides: [
                { ...coverageSelector, visible: true },
                { scope: [], view: "hostOnly", visible: false },
            ],
        },
        {
            vconcat: [
                {
                    name: "coverage",
                    mark: "point",
                    data: { values: [{ x: 2 }] },
                    encoding: {
                        x: {
                            field: "x",
                            type: "quantitative",
                            scale: { domain: [0, 10] },
                            axis: null,
                        },
                    },
                    params: [
                        {
                            name: "brush",
                            select: { type: "interval", encodings: ["x"] },
                        },
                    ],
                },
                {
                    name: "detail",
                    visible: { expr: "mode === 'detail'" },
                    data: { values: [{ value: 1 }] },
                    mark: "point",
                },
                { name: "hostOnly", data: { values: [{}] }, mark: "point" },
            ],
            scales: {},
        }
    );
    const root = app.genomeSpy.viewRoot;
    const coverage = root.findDescendantByName("coverage");
    const detail = root.findDescendantByName("detail");
    const svg = () =>
        createSvg({ viewRoot: root, logicalWidth: 200, logicalHeight: 100 })
            .svg;
    expect(svg().querySelector('[data-name="coverage"]')).toBeNull();
    expect(coverage.coords).toBeUndefined();
    expect(coverage.getDataReadout()).toBeUndefined();
    expect(detail.getDataReadout()).toBeUndefined();
    expect(
        root.findDescendantByName("hostOnly").getDataReadout().completed
    ).toBe(true);
    const api = await app.getAgentApi();
    expect(await app.getAgentApi()).toBe(api);
    expect(() => api.setViewVisibility(detailSelector, true)).toThrow(
        /expression/
    );
    expect(
        createBookmarkWithCurrentState(app).viewSettings.visibilities
    ).toEqual([hiddenCoverage]);
    const handle = app.views.resolve(coverageSelector);
    expect(handle.visibility.override).toBe(false);
    await handle.visibility.setOverride(true);
    expect(coverage.getDataReadout().completed).toBe(true);
    const source = coverage.context.columnarBinding
        .sourceDependencies(coverage)
        .next().value;
    const brush = intervalSelection({ x: [2, 5] });
    handle.params.get("brush").setValue(brush);
    await handle.visibility.setOverride(false);
    // Hide Detail again while its first independent data load is in flight.
    const started = Promise.withResolvers();
    const finish = Promise.withResolvers();
    load.mockImplementationOnce(async function () {
        started.resolve();
        await finish.promise;
        await loadInline.call(this);
    });
    root.paramRuntime.setValue("mode", "detail");
    await started.promise;
    root.paramRuntime.setValue("mode", "overview");
    await root.paramRuntime.whenPropagated();
    expect(svg().querySelector('[data-name="detail"]')).toBeNull();
    finish.resolve();
    await vi.waitFor(() =>
        expect(detail.getDataReadout().completed).toBe(true)
    );
    expect(detail.isVisible()).toBe(false);
    root.paramRuntime.setValue("mode", "detail");
    await root.paramRuntime.whenPropagated();
    expect(svg().querySelector('[data-name="detail"]')).toBeTruthy();
    expect(coverage.isVisible()).toBe(false);
    await handle.visibility.setOverride(true);
    expect(coverage.isVisible()).toBe(true);
    expect(app.views.resolve(coverageSelector)).toBe(handle);
    expect(handle.params.get("brush").getValue()).toEqual(brush);
    expect(
        load.mock.contexts.filter((context) => context === source)
    ).toHaveLength(1);
});

test.each(["missing", "invalid", "valid"])(
    "seeds host choices unless the URL bookmark is valid (bookmark %s)",
    async (bookmark) => {
        const hasBookmark = bookmark === "valid";
        const track = {
            scope: /** @type {string[]} */ ([]),
            view: "annotation",
        };
        if (hasBookmark) {
            window.history.replaceState(
                null,
                "",
                compressToUrlHash({ scaleDomains: { locus: [20, 80] } })
            );
        } else if (bookmark === "invalid") {
            window.history.replaceState(
                null,
                "",
                compressToUrlHash("bad bookmark")
            );
        }
        const app = await createApp([], {
            embedMode: "standalone",
            initialVisibilityOverrides: [{ ...track, visible: false }],
        });
        const handle = app.views.get(track);
        const unit = app.genomeSpy.viewRoot.findDescendantByName(track.view);
        expect(!!unit.getDataReadout()?.completed).toBe(hasBookmark);
        expect(handle.visibility.locallyVisible).toBe(hasBookmark);
        expect(handle.visibility.override).toBe(
            hasBookmark ? undefined : false
        );
        if (!hasBookmark) {
            await restoreBookmark({ name: "Defaults" }, app);
            expect(handle.visibility.locallyVisible).toBe(true);
        }
    }
);

test("an App visibility choice follows its view when a selector becomes ambiguous", async () => {
    const selector = {
        scope: /** @type {string[]} */ ([]),
        view: "annotation",
    };
    const app = await createApp([], {
        initialVisibilityOverrides: [{ ...selector, visible: false }],
    });
    const track = app.views.get(selector);
    const tracks = track.parent();
    const duplicate = await app.views.insert(tracks, {
        name: selector.view,
        data: { values: [{}] },
        mark: "point",
    });
    expect(track.visibility.override).toBe(false);
    expect(duplicate.visibility.override).toBeUndefined();
    expect(duplicate.visibility.locallyVisible).toBe(true);
    await app.views.remove(duplicate);
    expect(track.visibility.override).toBe(false);
    expect(
        createBookmarkWithCurrentState(app).viewSettings.visibilities
    ).toEqual([{ ...selector, visible: false }]);

    await app.views.remove(track);
    const replacement = await app.views.insert(tracks, {
        name: selector.view,
        data: { values: [{}] },
        mark: "point",
    });
    expect(replacement.visibility.override).toBeUndefined();
    expect(replacement.visibility.locallyVisible).toBe(true);
    const unnamed = await app.views.insert(tracks, {
        data: { values: [{}] },
        mark: "point",
    });
    await unnamed.visibility.setOverride(false);
    await restoreBookmark({ name: "Defaults" }, app);
    expect(unnamed.visibility.locallyVisible).toBe(true);
});

test("a legacy choice is consumed by the first matching track", async () => {
    const app = await createApp();
    await restoreBookmark(
        { name: "Legacy", viewSettings: { visibilities: { future: false } } },
        app
    );
    /** @type {import("@genome-spy/core/spec/view.js").UnitSpec} */
    const spec = { name: "future", data: { values: [{}] }, mark: "point" };
    const root = app.views.root();
    const first = await app.views.insert(root, spec);
    expect(first.visibility.override).toBe(false);
    await app.views.remove(first);
    const replacement = await app.views.insert(root, spec);
    expect(replacement.visibility.override).toBeUndefined();
    expect(replacement.visibility.locallyVisible).toBe(true);
});

test("initializes explicit identity before dependent track data", async () => {
    const spec = cohortSpec("A");
    spec.samples.identity = {
        data: { values: [{ sample: "s2" }, { sample: "s1" }] },
    };
    spec.data = {
        url: {
            expr: "'https://example.org/' + visibleSamples[0] + '.json'",
        },
    };
    const fetch = vi.fn(async (url) => {
        expect(String(url)).toBe("https://example.org/s2.json");
        return new Response(
            JSON.stringify([{ sample: "s2", chrom: "chrA", pos: 300 }])
        );
    });
    vi.stubGlobal("fetch", fetch);
    const app = await createApp([], {}, { vconcat: [spec] });
    expect(fetch).toHaveBeenCalledOnce();
    const sampleView = app.getSampleView();
    expect(sampleView.sampleHierarchy.sampleData.ids).toEqual(["s2", "s1"]);
    expect(
        sampleView
            .findDescendantByName("signal")
            .getDataReadout()
            .getItemCount()
    ).toBe(1);
});

test("rolls back an inserted cohort when its explicit identity URL fails", async () => {
    const app = await createApp();
    const spec = cohortSpec("A");
    spec.samples.identity = {
        data: { url: "https://example.org/sample-ids.json" },
    };
    vi.stubGlobal(
        "fetch",
        vi.fn(async () => new Response("", { status: 503 }))
    );

    await expect(app.views.insert(app.views.root(), spec)).rejects.toThrow(
        /Could not load data.*sample-ids\.json/
    );
    expect(app.getSampleView()).toBeUndefined();
    await app.views.insert(app.views.root(), cohortSpec("A"));
    expect(app.getSampleView().getSamples()).toHaveLength(2);
});

test("App publishes sidebar data and restores locus summaries after grouping", async () => {
    const spec = cohortSpec("A");
    if (!("mark" in spec.spec)) throw new Error("Expected a unit spec.");
    spec.spec.encoding.size = { field: "pos", type: "quantitative" };
    spec.spec.aggregateSamples = [{ name: "summary", mark: "point" }];
    const app = await createApp([], {}, { vconcat: [spec] });
    const sampleView = app.getSampleView();
    const labels = sampleView.sampleLabelView.getDataReadout();
    expect(Array.from(labels.getData(), ({ id }) => id)).toEqual(["s1", "s2"]);
    const summary = sampleView.findDescendantByName("summary").getDataReadout();
    expect(Array.from(summary.getFacetRows([0]), ({ pos }) => pos)).toEqual([
        200, 300,
    ]);

    await app.intentPipeline.submit(
        sampleSlice.actions.addMetadata({
            columnarMetadata: { sample: ["s1", "s2"], added: [1, 2] },
        })
    );
    await sampleView.metadataView.awaitMetadataReady();
    const added =
        sampleView.metadataView.findDescendantByName("attribute-added");
    const addedValues = [
        ...new Set(
            added
                .getDescendants()
                .flatMap((view) =>
                    Array.from(view.getDataReadout()?.getData() ?? [])
                )
                .map((row) => row.added)
                .filter((value) => value !== undefined)
        ),
    ];
    expect(addedValues.toSorted()).toEqual([1, 2]);

    await app.intentPipeline.submit(
        sampleSlice.actions.groupByThresholds({
            thresholds: [{ operator: "lt", operand: 250 }],
            attribute: {
                type: "VALUE_AT_LOCUS",
                specifier: {
                    view: { scope: [], view: "signal" },
                    field: "pos",
                    interval: [190, 310],
                    aggregation: { op: "max" },
                },
            },
        })
    );
    const groupCounts = () =>
        Array.from(summary.getFacetBatches())
            .filter(([id]) => id !== undefined)
            .map(([, rows]) => rows.length);
    await vi.waitFor(() => expect(groupCounts()).toEqual([1, 1]));

    app.provenance.undo();
    await vi.waitFor(() => expect(groupCounts()).toEqual([2]));
});

test("View settings toggles generated metadata columns and keeps choices across rebuilds", async () => {
    const app = await createApp([], {}, { vconcat: [cohortSpec("A")] });
    const opener = app.appContainer.querySelector(
        "button[title='View settings']"
    );
    const findCheckbox = (/** @type {string} */ title) =>
        Array.from(
            document.querySelectorAll("[aria-label='View settings'] input")
        ).find((input) => input.closest("label").textContent.trim() === title);

    opener.click();
    const status = findCheckbox("status");
    expect(status.disabled).toBe(false);
    status.click();
    expect(findCheckbox("status").checked).toBe(false);
    opener.click();

    await app.intentPipeline.submit(
        sampleSlice.actions.addMetadata({
            columnarMetadata: { sample: ["s1", "s2"], added: [1, 2] },
        })
    );
    await app.getSampleView().metadataView.whenMetadataSettled();

    opener.click();
    expect(findCheckbox("added").disabled).toBe(false);
    expect(findCheckbox("status").checked).toBe(false);
    findCheckbox("status").click();
    expect(findCheckbox("status").checked).toBe(true);
});

test("a metadata visibility choice survives undo and redo within the cohort", async () => {
    const app = await createApp([], {}, { vconcat: [cohortSpec("A")] });
    const metadata = app.getSampleView().metadataView;
    const selector = { scope: [], view: "attribute-added" };

    await app.intentPipeline.submit(
        sampleSlice.actions.addMetadata({
            columnarMetadata: { sample: ["s1", "s2"], added: [1, 2] },
        })
    );
    await metadata.whenMetadataSettled();
    await app.views.get(selector).visibility.setOverride(false);

    app.provenance.undo();
    await metadata.whenMetadataSettled();
    expect(app.views.resolve(selector)).toBeUndefined();

    app.provenance.redo();
    await metadata.whenMetadataSettled();
    expect(app.views.get(selector).visibility.locallyVisible).toBe(false);

    app.provenance.undo();
    await metadata.whenMetadataSettled();
    await app.views.remove(app.views.get({ scope: [], view: "cohort" }));
    expect(createBookmarkWithCurrentState(app).viewSettings).toBeUndefined();
});

test("View settings restores defaults when only an unnamed view has an override", async () => {
    const app = await createApp();
    const unnamed = await app.views.insert(app.views.root(), {
        data: { values: [{}] },
        mark: "point",
    });
    await unnamed.visibility.setOverride(false);

    app.appContainer.querySelector("button[title='View settings']").click();
    const reset = Array.from(
        document.querySelectorAll("[aria-label='View settings'] button")
    ).find((button) => button.textContent.trim() === "Restore defaults");
    expect(reset).toBeDefined();
    reset.click();
    expect(unnamed.visibility.locallyVisible).toBe(true);
});

test("View settings keeps parameter controls and manual children of a hidden expression view", async () => {
    const app = await createApp(
        [],
        {},
        {
            data: { values: [{}] },
            vconcat: [
                {
                    name: "detail",
                    visible: { expr: "threshold > 0" },
                    params: [
                        {
                            name: "threshold",
                            value: 0,
                            bind: { input: "range", min: 0, max: 10 },
                        },
                    ],
                    configurableVisibility: { group: "tracks" },
                    vconcat: [{ name: "child", mark: "point" }],
                },
                {
                    name: "raw",
                    configurableVisibility: { group: "tracks" },
                    mark: "point",
                },
                {
                    name: "smoothed",
                    configurableVisibility: { group: "tracks" },
                    mark: "point",
                },
            ],
        }
    );
    const opener = app.appContainer.querySelector(
        "button[title='View settings']"
    );
    opener.click();
    const menu = document.querySelector(
        "[role='dialog'][aria-label='View settings']"
    );
    expect(
        Array.from(menu.querySelectorAll("input"), (input) =>
            input.parentElement.textContent.trim()
        )
    ).toEqual(["child", "raw", "smoothed"]);
    const detailButton = Array.from(menu.querySelectorAll("button")).find(
        (button) => button.textContent.trim() === "detail"
    );
    detailButton.click();
    await vi.waitFor(() =>
        expect(document.querySelector("input[type=range]")).toBeTruthy()
    );
    expect(createBookmarkWithCurrentState(app).viewSettings).toBeUndefined();
    const raw = app.views.get({ scope: [], view: "raw" }).visibility;
    const smoothed = app.views.get({ scope: [], view: "smoothed" }).visibility;
    expect(raw.locallyVisible).toBe(true);
    expect(smoothed.locallyVisible).toBe(false);
    expect(smoothed.override).toBeUndefined();
    await smoothed.setOverride(true);
    expect(raw.locallyVisible).toBe(false);
    expect(smoothed.locallyVisible).toBe(true);
    expect(
        createBookmarkWithCurrentState(app).viewSettings.visibilities
    ).toEqual([
        { scope: [], view: "raw", visible: false },
        { scope: [], view: "smoothed", visible: true },
    ]);
    opener.click();
    opener.click();
    const [rawInput, smoothedInput] =
        document.querySelectorAll("input[type=radio]");
    expect(/** @type {HTMLInputElement} */ (smoothedInput).checked).toBe(true);
    /** @type {HTMLInputElement} */ (rawInput).click();
    expect(raw.override).toBe(true);
    expect(smoothed.override).toBe(false);
    opener.click();
});

test("removing the default radio winner initializes its formerly hidden peer", async () => {
    const app = await createApp(
        [],
        {},
        {
            data: { values: [{ x: 1 }] },
            vconcat: ["raw", "smoothed"].map((name) => ({
                name,
                configurableVisibility: { group: "tracks" },
                mark: "point",
            })),
        }
    );
    const raw = app.views.get({ scope: [], view: "raw" });
    const smoothed = app.views.get({ scope: [], view: "smoothed" });
    expect(smoothed.visibility.locallyVisible).toBe(false);
    expect(() => smoothed.data.read({ scope: "all", limit: 1 })).toThrow(
        /not ready/
    );
    await app.views.remove(raw);
    expect(smoothed.visibility.locallyVisible).toBe(true);
    await vi.waitFor(() =>
        expect(
            smoothed.data.read({ scope: "all", limit: 1 }).rows
        ).toHaveLength(1)
    );
    expect(smoothed.visibility.override).toBeUndefined();
});

test("clearing a radio choice awaits a peer's pending first show", async () => {
    const raw = { scope: /** @type {string[]} */ ([]), view: "raw" };
    const app = await createApp(
        [],
        {
            initialVisibilityOverrides: [{ ...raw, visible: true }],
        },
        {
            vconcat: [
                {
                    name: "raw",
                    visible: false,
                    configurableVisibility: { group: "tracks" },
                    data: { values: [{}] },
                    mark: "point",
                },
                {
                    name: "smoothed",
                    configurableVisibility: { group: "tracks" },
                    data: { values: [{ x: 2 }] },
                    mark: "point",
                },
            ],
        }
    );
    const api = createAgentApi(app);
    const started = Promise.withResolvers();
    const finish = Promise.withResolvers();
    const load = InlineSource.prototype.load;
    const loading = vi
        .spyOn(InlineSource.prototype, "load")
        .mockImplementationOnce(async function () {
            started.resolve();
            await finish.promise;
            await load.call(this);
        });
    try {
        api.setViewVisibility(raw, false);
        await started.promise;
        api.setViewVisibility(raw, true);
        const smoothed = app.views.get({ scope: [], view: "smoothed" });
        expect(smoothed.visibility.locallyVisible).toBe(false);
        const completed = vi.fn();
        const reveal = app.views
            .get(raw)
            .visibility.setOverride(undefined)
            .then(completed);
        await vi.waitFor(() =>
            expect(smoothed.visibility.locallyVisible).toBe(true)
        );
        expect(completed).not.toHaveBeenCalled();
        finish.resolve();
        await reveal;
        expect(
            smoothed.data.read({ scope: "all", limit: 1 }).rows
        ).toHaveLength(1);
        expect(loading).toHaveBeenCalledOnce();
    } finally {
        finish.resolve();
    }
});

const statusAttribute = { type: "SAMPLE_ATTRIBUTE", specifier: "status" };

test("replaces complete cohorts while retaining annotation data, locus and App shell", async () => {
    const app = await createApp();
    const parent = app.views.root();
    const shell = app.appContainer.querySelector(".genome-spy-app");
    const toolbar = app.appContainer.querySelector("genome-spy-toolbar");
    const annotation =
        app.genomeSpy.viewRoot.findDescendantByName("annotation");
    const collector = annotation.getDataReadout();
    const rows = Array.from(collector.getData());
    const source = annotation.context.columnarBinding
        .sourceDependencies(annotation)
        .next().value;
    const sourceLoad = vi.spyOn(source, "load");
    const locus = annotation.getScaleResolution("x");
    await locus.zoomTo([200, 400]);
    const navigatedLocus = Array.from(locus.getDomain());
    expect(app.getSampleView()).toBeUndefined();

    // Exercise signal-derived identities before replacing with metadata identities.
    const firstSpec = cohortSpec("A");
    firstSpec.samples = {};
    const firstHandle = await app.views.insert(parent, firstSpec);
    const first = app.getSampleView();
    expect(first.sampleHierarchy.sampleMetadata.attributeNames).toEqual([
        "status",
    ]);
    await app.runCohortOperation(() =>
        app.intentPipeline.submit([
            sampleSlice.actions.addMetadataFromSource({
                sourceId: "panel",
                columnIds: ["oldOnly"],
            }),
            sampleSlice.actions.groupByNominal({ attribute: statusAttribute }),
            sampleSlice.actions.filterByNominal({
                attribute: statusAttribute,
                values: ["control"],
                remove: false,
            }),
        ])
    );
    expect(first.leafSamples).toEqual(["s1"]);
    expect(first.sampleHierarchy.groupMetadata).not.toHaveLength(0);
    const firstSignal = app.views.resolve({ scope: [], view: "signal" });
    firstSignal.params
        .get("brush")
        .setValue(intervalSelection({ x: [250, 350] }));
    expect(firstSignal.params.getSelection("brush").getValue()).toMatchObject({
        type: "interval",
        active: true,
    });
    first.paramRuntime.setValue("threshold", 8);
    await app.paramProvenanceBridge.whenApplied();
    app.provenance.undo();
    expect(app.provenance.isRedoable()).toBe(true);

    await app.views.transaction(async (views) => {
        await views.remove(firstHandle);
        await views.insert(parent, cohortSpec("B"));
    });

    const second = app.getSampleView();
    expect(second).not.toBe(first);
    expect(second.sampleHierarchy.sampleData.ids).toEqual(["s1", "s2"]);
    expect(second.sampleHierarchy.sampleMetadata.attributeNames).toEqual([
        "status",
        "newOnly",
    ]);
    expect(second.sampleHierarchy.sampleMetadata.entities.s1).toMatchObject({
        status: "new-one",
        newOnly: 3,
    });
    expect(
        second.sampleHierarchy.sampleMetadata.entities.s1.oldOnly
    ).toBeUndefined();
    expect(second.leafSamples).toEqual(["s1", "s2"]);
    expect(second.sampleHierarchy.groupMetadata).toEqual([]);
    expect(second.paramRuntime.getValue("threshold")).toBe(1);
    expect(
        app.views
            .resolve({ scope: [], view: "signal" })
            .params.getSelection("brush")
            .getValue()
    ).toMatchObject({ type: "interval", active: false });
    expect(app.provenance.isUndoable()).toBe(false);
    expect(app.provenance.isRedoable()).toBe(false);
    expect(app.genomeSpy.viewRoot.findDescendantByName("annotation")).toBe(
        annotation
    );
    expect(annotation.getDataReadout()).toBe(collector);
    expect(Array.from(collector.getData())).toEqual(rows);
    expect(annotation.getScaleResolution("x")).toBe(locus);
    expect(locus.getDomain()).toEqual(navigatedLocus);
    expect(sourceLoad).not.toHaveBeenCalled();
    expect(app.appContainer.querySelector(".genome-spy-app")).toBe(shell);
    expect(app.appContainer.querySelector("genome-spy-toolbar")).toBe(toolbar);

    // Export must traverse the current cohort and its retained annotation sibling.
    const { svg, warnings } = createSvg({
        viewRoot: app.genomeSpy.viewRoot,
        logicalWidth: 640,
        logicalHeight: 360,
    });
    const labels = Array.from(
        svg.querySelectorAll("text"),
        (text) => text.textContent
    );
    expect(labels).toContain("newOnly");
    expect(labels).not.toContain("oldOnly");
    expect(
        svg.querySelector('[data-name="attribute-newOnly-value"] rect')
    ).not.toBeNull();
    expect(svg.querySelector('[data-name="annotation"]')).not.toBeNull();
    expect(warnings).toEqual([]);
});

test("rejects extra and nested cohorts through transactions and recovers from construction failure", async () => {
    const app = await createApp();
    const parent = app.views.root();
    const invalid = cohortSpec("A");
    invalid.spec = { mark: /** @type {any} */ ("missing") };
    await expect(app.views.insert(parent, invalid)).rejects.toThrow(
        "No such mark"
    );
    expect(app.getSampleView()).toBeUndefined();

    const failedIdentity = cohortSpec("A");
    failedIdentity.samples.identity = {
        data: { values: [{ sample: "s1" }, { sample: "s1" }] },
    };
    await expect(app.views.insert(parent, failedIdentity)).rejects.toThrow(
        "duplicate sample ids"
    );
    expect(app.getSampleView()).toBeUndefined();

    const firstHandle = await app.views.insert(parent, cohortSpec("A"));
    const first = app.getSampleView();
    const state = app.store.getState().provenance;
    await expect(
        app.views.transaction((views) =>
            views.insert(parent, {
                vconcat: [cohortSpec("B")],
            })
        )
    ).rejects.toThrow();
    expect(app.getSampleView()).toBe(first);
    expect(app.store.getState().provenance).toBe(state);

    await app.views.remove(firstHandle);
    const nested = cohortSpec("A");
    nested.spec = /** @type {any} */ (cohortSpec("B"));
    await expect(app.views.insert(parent, nested)).rejects.toThrow();
    expect(app.getSampleView()).toBeUndefined();
    const bundle = await app.views.insert(parent, {
        name: "bundle",
        templates: { dataset: /** @type {any} */ (cohortSpec("B")) },
        vconcat: [{ import: { template: "dataset" } }],
    });
    expect(
        app.getSampleView().sampleHierarchy.sampleMetadata.entities.s1.status
    ).toBe("new-one");
    await app.views.remove(bundle);
    expect(app.getSampleView()).toBeUndefined();
    expect(
        app.store.getState().provenance.present.sampleView.sampleData
    ).toBeUndefined();
});

test("drains accepted work while allowing its remaining pipeline actions and rejecting new operations", async () => {
    const app = await createApp();
    const handle = await app.views.insert(app.views.root(), cohortSpec("A"));
    const first = app.getSampleView();
    /** @type {PromiseWithResolvers<void>} */
    const release = Promise.withResolvers();
    const accepted = app.runCohortOperation(async () => {
        await release.promise;
        await app.intentPipeline.submit(
            sampleSlice.actions.addMetadata({
                columnarMetadata: { sample: ["s1", "s2"], accepted: [1, 2] },
            })
        );
    });
    const removal = app.views.remove(handle);
    await vi.waitFor(() =>
        expect(app.store.getState().lifecycle.cohortTransitioning).toBe(true)
    );
    expect(app.getSampleView()).toBe(first);
    expect(() => app.runCohortOperation(() => undefined)).toThrow();

    release.resolve();
    await accepted;
    await removal;

    expect(app.getSampleView()).toBeUndefined();
    expect(
        app.store.getState().provenance.present.sampleView.sampleData
    ).toBeUndefined();
    expect(app.store.getState().lifecycle.cohortTransitioning).toBe(false);
    await app.views.insert(app.views.root(), cohortSpec("B"));
    expect(
        app.getSampleView().sampleHierarchy.sampleMetadata.attributeNames
    ).toEqual(["status", "newOnly"]);
});

test.each(["agent summaries", "source dialog"])(
    "removal awaits %s metadata reads and reader closure",
    async (entrypoint) => {
        const app = await createApp();
        const spec = cohortSpec("A");
        spec.samples.identity = { metadataSource: "panel" };
        const source = {
            id: "figwig",
            initialLoad: /** @type {const} */ (false),
            backend: {
                backend: /** @type {const} */ ("figwig"),
                url: "blob:metadata",
            },
        };
        spec.metadata.sources.push(source);
        const handle = await app.views.insert(app.views.root(), spec);
        const sampleView = app.getSampleView();
        const admission = vi.spyOn(sampleView, "runCohortOperation");
        const read = Promise.withResolvers();
        const close = Promise.withResolvers();
        figwigMetadata.getTracks.mockReset().mockReturnValue(read.promise);
        figwigMetadata.close.mockReset().mockReturnValue(close.promise);

        let query;
        let dialog;
        if (entrypoint === "agent summaries") {
            query = createAgentApi(app).getMetadataSourceSummaries();
        } else {
            // jsdom has no native dialog opening; keep the real Lit content.
            vi.spyOn(BaseDialog.prototype, "firstUpdated").mockImplementation(
                () => undefined
            );
            dialog = new ImportMetadataFromSourceDialog();
            dialog.sampleView = sampleView;
            dialog.source = source;
            document.body.append(dialog);
            await dialog.updateComplete;
            const change = Object.assign(new Event("change"), {
                values: ["status"],
            });
            dialog.shadowRoot
                .querySelector("#columnInput")
                .dispatchEvent(change);
            expect(admission).toHaveBeenCalledTimes(2);
        }

        await vi.waitFor(() =>
            expect(figwigMetadata.getTracks).toHaveBeenCalledOnce()
        );
        const removal = app.views.remove(handle);
        await vi.waitFor(() =>
            expect(app.store.getState().lifecycle.cohortTransitioning).toBe(
                true
            )
        );
        expect(app.getSampleView()).toBe(sampleView);

        read.resolve([{ name: "s1", metadata: { status: "case" } }]);
        await vi.waitFor(() =>
            expect(figwigMetadata.close).toHaveBeenCalledOnce()
        );
        expect(app.getSampleView()).toBe(sampleView);
        close.resolve();
        await query;
        await removal;
        expect(app.getSampleView()).toBeUndefined();
        dialog?.remove();
    }
);

test("clears the last surviving selection when its cohort origin is removed", async () => {
    const app = await createApp([
        { name: "region", select: { type: "interval", encodings: ["x"] } },
    ]);
    const root = app.genomeSpy.viewRoot;
    const owner = root.findDescendantByName("host");
    const parent = app.views.get(getViewSelector(owner));
    const handle = await app.views.insert(parent, cohortSpec("A"));
    const selection = parent.params.getSelection("region");
    const signal = root.findDescendantByName("signal");
    app.intentExecutor.dispatch(
        paramProvenanceSlice.actions.paramChange({
            selector: getParamSelector(owner, "region"),
            value: { type: "interval", intervals: { x: [200, 300] } },
            origin: {
                type: "datum",
                view: getViewSelector(signal),
                keyField: "sample",
                key: "s1",
                intervalSources: { x: { start: "pos", end: "pos" } },
            },
        })
    );
    await app.paramProvenanceBridge.whenApplied();
    expect(selection.getValue()).toMatchObject({ active: true });
    expect(
        Object.keys(
            app.store.getState().provenance.present.paramProvenance.entries
        )
    ).toHaveLength(1);

    await app.views.remove(handle);

    expect(
        app.store.getState().provenance.present.paramProvenance.entries
    ).toEqual({});
    expect(selection.getValue()).toMatchObject({ active: false });
});

test("retains the latest independent input value when its capture is still throttled", async () => {
    const params = [
        {
            name: "independentThreshold",
            value: 1,
            bind: { input: "range", min: 0, max: 10 },
        },
    ];
    const app = await createApp(params);
    const handle = await app.views.insert(app.views.root(), cohortSpec("A"));
    const runtime = app.genomeSpy.viewRoot.paramRuntime;
    vi.useFakeTimers();
    try {
        runtime.setValue("independentThreshold", 3);
        await runtime.whenPropagated();
        runtime.setValue("independentThreshold", 8);
        await runtime.whenPropagated();
        expect(runtime.getValue("independentThreshold")).toBe(8);

        await app.views.remove(handle);

        expect(runtime.getValue("independentThreshold")).toBe(8);
        const entries =
            app.store.getState().provenance.present.paramProvenance.entries;
        expect(
            Object.values(entries).find(
                (entry) => entry.selector.param === "independentThreshold"
            ).value
        ).toEqual({ type: "value", value: 8 });
        await vi.advanceTimersByTimeAsync(150);
        expect(app.provenance.isUndoable()).toBe(false);

        const bookmark = createBookmarkWithCurrentState(app);
        expect(bookmark.actions).toEqual([
            expect.objectContaining({
                type: paramProvenanceSlice.actions.paramChange.type,
                payload: expect.objectContaining({
                    value: { type: "value", value: 8 },
                }),
            }),
        ]);
        const fresh = await createApp(params);
        await restoreBookmark(bookmark, fresh);
        expect(
            fresh.genomeSpy.viewRoot.paramRuntime.getValue(
                "independentThreshold"
            )
        ).toBe(8);
        expect(fresh.getSampleView()).toBeUndefined();
    } finally {
        vi.useRealTimers();
    }
});

test("switches source bookmark contexts and clears old hash actions while preserving navigation", async () => {
    const fetchBookmarks = vi.fn(
        async () =>
            new Response(
                JSON.stringify([
                    {
                        name: "Saved view",
                        notes: "![relative image](figure.png)",
                        actions: [
                            sampleSlice.actions.addMetadata({
                                columnarMetadata: {
                                    sample: ["s1"],
                                    remoteLeak: [true],
                                },
                            }),
                        ],
                    },
                ])
            )
    );
    vi.stubGlobal("fetch", fetchBookmarks);
    const app = await createApp([], { embedMode: "standalone" });
    await expect(
        app.setPersistenceContext({ remoteBookmarks: { url: "list.json" } })
    ).rejects.toThrow("baseUrl");
    await app.setPersistenceContext({
        specId: "dataset-a",
        baseUrl: "https://example.org/a/",
        remoteBookmarks: { url: "notes/list.json" },
    });
    const firstDatabase = app.localBookmarkDatabase;
    const close = vi.spyOn(firstDatabase, "close");
    expect(firstDatabase).toMatchObject({ specId: "dataset-a" });
    expect(app.globalBookmarkDatabase.baseUrl).toBe(
        "https://example.org/a/notes/"
    );
    expect(await app.globalBookmarkDatabase.getNames()).toEqual(["Saved view"]);

    const handle = await app.views.insert(app.views.root(), cohortSpec("A"));
    const locus = app.genomeSpy.getNamedScaleResolutions().get("locus");
    await locus.zoomTo([200, 400]);
    await app.runCohortOperation(() =>
        app.intentPipeline.submit(
            sampleSlice.actions.filterByNominal({
                attribute: statusAttribute,
                values: ["control"],
                remove: false,
            })
        )
    );
    app._updateStateToUrl();
    const previousHash = decompressFromUrlHash(window.location.hash);
    expect(previousHash.actions).not.toHaveLength(0);

    await app.views.remove(handle);
    await vi.waitFor(() =>
        expect(decompressFromUrlHash(window.location.hash).actions).toEqual([])
    );
    expect(decompressFromUrlHash(window.location.hash).scaleDomains).toEqual(
        previousHash.scaleDomains
    );
    expect(close).toHaveBeenCalledOnce();
    expect(app.localBookmarkDatabase).toBeUndefined();
    expect(app.globalBookmarkDatabase).toBeUndefined();

    await app.setPersistenceContext({
        specId: "dataset-b",
        baseUrl: "https://example.org/b/",
        remoteBookmarks: { url: "bookmarks.json" },
    });
    const secondDatabase = app.localBookmarkDatabase;
    const invalid = cohortSpec("B");
    invalid.samples.identity = {
        data: { values: [{ sample: "s1" }, { sample: "s1" }] },
    };
    await expect(app.views.insert(app.views.root(), invalid)).rejects.toThrow(
        "duplicate sample ids"
    );
    expect(app.localBookmarkDatabase).toBe(secondDatabase);
    expect(app.globalBookmarkDatabase.baseUrl).toBe("https://example.org/b/");
    await app.views.insert(app.views.root(), cohortSpec("B"));
    expect(secondDatabase).toMatchObject({ specId: "dataset-b" });
    expect(
        app.getSampleView().sampleHierarchy.sampleMetadata.attributeNames
    ).toEqual(["status", "newOnly"]);
    expect(fetchBookmarks.mock.calls.map(([url]) => String(url))).toEqual([
        "https://example.org/a/notes/list.json",
        "https://example.org/b/bookmarks.json",
    ]);
    await app.setPersistenceContext(null);
    expect(app.localBookmarkDatabase).toBeUndefined();
    expect(app.globalBookmarkDatabase).toBeUndefined();
});

test("resolves remote bookmark URLs and reports invalid requests", async () => {
    const fetchBookmarks = vi.fn(async (/** @type {string} */ url) =>
        url.endsWith("missing.json")
            ? new Response(null, { status: 404, statusText: "Not Found" })
            : new Response(url.endsWith("invalid.json") ? "{" : "[]")
    );
    vi.stubGlobal("fetch", fetchBookmarks);
    const app = await createApp([], { embedMode: "standalone" });
    const load = (/** @type {string} */ url) =>
        app.setPersistenceContext({
            baseUrl: "https://example.org/a",
            remoteBookmarks: { url },
        });
    await load("/notes.json");
    await load("//cdn.test/list.json");
    await load("https://cdn.test/list.json");
    await expect(load("missing.json")).rejects.toThrow("404");
    await expect(load("invalid.json")).rejects.toThrow(
        "Cannot fetch bookmarks: Invalid JSON"
    );
    await expect(load("javascript:alert(0)")).rejects.toThrow(
        "Unsupported bookmark URL scheme"
    );
    expect(fetchBookmarks.mock.calls.map(([url]) => url)).toEqual([
        "https://example.org/a/notes.json",
        "http://cdn.test/list.json",
        "https://cdn.test/list.json",
        "https://example.org/a/missing.json",
        "https://example.org/a/invalid.json",
    ]);
});

test("embedded persistence changes do not own bookmark storage or the page URL", async () => {
    const fetchBookmarks = vi.fn();
    vi.stubGlobal("fetch", fetchBookmarks);
    const app = await createApp();
    const replaceState = vi.spyOn(window.history, "replaceState");
    await app.setPersistenceContext({
        specId: "embedded-source",
        remoteBookmarks: { url: "https://example.org/bookmarks.json" },
    });
    await app.views.insert(app.views.root(), cohortSpec("A"));

    expect(app.localBookmarkDatabase).toBeUndefined();
    expect(app.globalBookmarkDatabase).toBeUndefined();
    expect(fetchBookmarks).not.toHaveBeenCalled();
    expect(replaceState).not.toHaveBeenCalled();
});

test("URL persistence observes named scales inserted after launch and releases them on removal", async () => {
    const app = await createApp([], { embedMode: "standalone" });
    const handle = await app.views.insert(app.views.root(), {
        name: "independent-track",
        scales: {
            y: {
                name: "additional",
                type: "linear",
                domain: [0, 100],
                zoom: true,
            },
        },
        data: { values: [{ value: 25 }] },
        mark: "point",
        encoding: { y: { field: "value", type: "quantitative" } },
    });
    const scale = app.genomeSpy.getNamedScaleResolutions().get("additional");
    const removeListener = vi.spyOn(scale, "removeEventListener");
    await scale.zoomTo([10, 20]);
    await vi.waitFor(() =>
        expect(
            decompressFromUrlHash(window.location.hash).scaleDomains.additional
        ).toEqual([10, 20])
    );

    await app.views.remove(handle);
    expect(removeListener).toHaveBeenCalledWith("domain", expect.any(Function));
    await vi.waitFor(() => {
        const state = window.location.hash
            ? decompressFromUrlHash(window.location.hash)
            : { scaleDomains: {} };
        expect(state.scaleDomains).not.toHaveProperty("additional");
    });
});

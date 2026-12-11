// @ts-check
import { describe, expect, it, vi } from "vitest";
import { getBookmarkInfoBoxBaseUrl, restoreBookmark } from "./bookmark.js";
import SimpleBookmarkDatabase from "./simpleBookmarkDatabase.js";

/**
 * @param {object} [overrides]
 * @param {Record<string, any>} [overrides.storeState]
 * @param {() => Promise<void>} [overrides.submit]
 * @param {boolean} [overrides.undoable]
 * @param {import("./databaseSchema.js").BookmarkEntry["actions"]} [overrides.activeActions]
 * @param {Map<string, { zoomTo: (domain: number[]) => Promise<void> }>} [overrides.namedScales]
 * @param {() => Promise<any>} [overrides.getAgentApi]
 * @param {() => any} [overrides.getSampleView]
 * @param {() => void} [overrides.onReset]
 * @returns {import("../app.js").default}
 */
function createBookmarkRestoreApp(overrides = {}) {
    return /** @type {import("../app.js").default} */ (
        /** @type {any} */ ({
            store: {
                dispatch: vi.fn(),
                getState: () => overrides.storeState ?? {},
            },
            viewVisibility: { restoreChoices: vi.fn() },
            intentPipeline: {
                submit: vi.fn(overrides.submit ?? (() => Promise.resolve())),
            },
            paramProvenanceBridge: {
                whenApplied: vi.fn(() => Promise.resolve()),
            },
            getSampleView: overrides.getSampleView,
            getAgentApi: overrides.getAgentApi,
            provenance: {
                isUndoable: () => overrides.undoable ?? false,
                getBookmarkableActionHistory: () =>
                    overrides.activeActions ?? [],
                activateInitialState: vi.fn(() => overrides.onReset?.()),
                activateState: vi.fn(),
            },
            genomeSpy: {
                getNamedScaleResolutions: () =>
                    overrides.namedScales ?? new Map(),
            },
        })
    );
}

describe("bookmark restore", () => {
    it("resets and replays when an action payload differs", async () => {
        /** @type {import("./databaseSchema.js").BookmarkEntry} */
        const entry = {
            name: "test-bookmark",
            actions: /** @type {any} */ ([
                { type: "sample/add", payload: { value: 1 } },
            ]),
        };

        const activeActions = [{ type: "sample/add", payload: { value: 2 } }];
        const app = createBookmarkRestoreApp({ undoable: true, activeActions });

        await restoreBookmark(entry, app);

        expect(app.provenance.activateInitialState).toHaveBeenCalledTimes(1);
        expect(app.intentPipeline.submit).toHaveBeenCalledWith(entry.actions, {
            submissionKind: "bookmark",
        });
        expect(app.paramProvenanceBridge.whenApplied).toHaveBeenCalled();
    });

    it("waits for metadata readiness after provenance reset before submitting actions", async () => {
        /** @type {import("./databaseSchema.js").BookmarkEntry} */
        const entry = {
            name: "metadata-bookmark",
            actions: /** @type {any} */ ([
                {
                    type: "sampleView/groupByNominal",
                    payload: {
                        attribute: {
                            type: "SAMPLE_ATTRIBUTE",
                            specifier: "Annotations/Lineage",
                        },
                    },
                },
            ]),
        };

        /** @type {string[]} */
        const calls = [];
        const sampleView = {
            awaitMetadataReady: vi.fn(() => {
                calls.push("metadata-ready");
                return Promise.resolve();
            }),
        };
        const app = createBookmarkRestoreApp({
            undoable: true,
            onReset: () => calls.push("reset"),
            getSampleView: vi.fn(() => sampleView),
            submit: () => {
                calls.push("submit");
                return Promise.resolve();
            },
        });

        await restoreBookmark(entry, app);

        expect(calls).toEqual(["reset", "metadata-ready", "submit"]);
    });

    it("restores the view and plots without replaying matching actions", async () => {
        const activeActions = [{ type: "sample/add", payload: { value: 1 } }];
        /** @type {import("./databaseSchema.js").BookmarkEntry} */
        const entry = {
            name: "plot-bookmark",
            actions: structuredClone(activeActions),
            viewSettings: { visibilities: { expression: true } },
            scaleDomains: { position: [1, 2] },
            plots: [
                {
                    kind: "sample_attribute_plot",
                    definition: {
                        plotType: "boxplot",
                        attribute: {
                            type: "SAMPLE_ATTRIBUTE",
                            specifier: "score",
                        },
                    },
                },
            ],
        };
        const buildSampleAttributePlot = vi.fn(async () => ({
            kind: "sample_attribute_plot",
            title: "Boxplot of score",
        }));
        const zoomTo = vi.fn(async () => undefined);
        const app = createBookmarkRestoreApp({
            undoable: true,
            activeActions,
            namedScales: new Map([["position", { zoomTo }]]),
            getAgentApi: vi.fn(async () => ({
                buildSampleAttributePlot,
            })),
        });

        const results = await restoreBookmark(entry, app);

        expect(app.provenance.activateInitialState).not.toHaveBeenCalled();
        expect(app.intentPipeline.submit).not.toHaveBeenCalled();
        expect(app.paramProvenanceBridge.whenApplied).toHaveBeenCalled();
        expect(app.viewVisibility.restoreChoices).toHaveBeenCalledWith(
            entry.viewSettings
        );
        expect(zoomTo).toHaveBeenCalledWith(entry.scaleDomains.position);
        expect(buildSampleAttributePlot).toHaveBeenCalledWith(
            entry.plots[0].definition
        );
        expect(results.plots).toEqual([
            {
                plot: {
                    kind: "sample_attribute_plot",
                    title: "Boxplot of score",
                },
            },
        ]);
    });

    it("captures plot rebuild errors without aborting bookmark restore", async () => {
        /** @type {import("./databaseSchema.js").BookmarkEntry} */
        const entry = {
            name: "broken-plot-bookmark",
            plots: [
                {
                    kind: "sample_attribute_plot",
                    definition: {
                        plotType: "barplot",
                        attribute: {
                            type: "SAMPLE_ATTRIBUTE",
                            specifier: "missing",
                        },
                    },
                },
            ],
        };
        const app = createBookmarkRestoreApp({
            getAgentApi: vi.fn(async () => ({
                buildSampleAttributePlot: vi.fn(async () => {
                    throw new Error("No such attribute: missing");
                }),
            })),
        });

        const results = await restoreBookmark(entry, app);

        expect(app.viewVisibility.restoreChoices).toHaveBeenCalledWith(
            entry.viewSettings
        );
        expect(results.plots).toHaveLength(1);
        expect(results.plots[0]).toMatchObject({
            error: "No such attribute: missing",
        });
    });

    it("returns an empty plot result when intent restore reports an error", async () => {
        /** @type {import("./databaseSchema.js").BookmarkEntry} */
        const entry = {
            name: "intent-error-bookmark",
            actions: /** @type {any} */ ([
                { type: "sample/add", payload: { value: 1 } },
            ]),
        };
        const app = createBookmarkRestoreApp({
            storeState: { intentStatus: { status: "error" } },
            submit: async () => {
                throw new Error("Intent failed");
            },
        });
        // The rejected intent is expected; assert its diagnostic without printing it.
        const error = vi
            .spyOn(console, "error")
            .mockImplementation(() => undefined);

        await expect(restoreBookmark(entry, app)).resolves.toEqual({
            plots: [],
        });
        expect(error).toHaveBeenCalledWith(
            expect.objectContaining({ message: "Intent failed" })
        );
        error.mockRestore();
    });
});

describe("bookmark note base URL", () => {
    it("uses the containing database base URL before the spec base", () => {
        const database = new SimpleBookmarkDatabase([], {
            baseUrl: "tour-assets/",
        });
        const app = createBookmarkRestoreApp();
        app.genomeSpy.spec = /** @type {any} */ ({ baseUrl: "specs/" });

        expect(getBookmarkInfoBoxBaseUrl(app, { database })).toBe(
            "tour-assets/"
        );
    });
});

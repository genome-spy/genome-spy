// @ts-check
import { combineReducers, configureStore } from "@reduxjs/toolkit";
import { describe, expect, it, vi } from "vitest";
import { ActionCreators } from "redux-undo";
import { createTestEmbed } from "@genome-spy/core/view/embedTestUtils.js";
import UnitView from "@genome-spy/core/view/unitView.js";
import { createCategorySelection } from "@genome-spy/core/selection/categorySelection.js";
import ViewParamRuntime from "@genome-spy/core/paramRuntime/viewParamRuntime.js";
import {
    createIntervalSelection,
    createMultiPointSelection,
} from "@genome-spy/core/selection/selection.js";
import { createProvenanceReducer } from "./provenanceReducerBuilder.js";
import { paramProvenanceSlice } from "./paramProvenanceSlice.js";
import ParamProvenanceBridge from "./paramProvenanceBridge.js";
import IntentExecutor from "./intentExecutor.js";
import {
    makeParamSelectorKey,
    getBookmarkableParams,
    validateSelectorConstraints,
} from "@genome-spy/core/view/viewSelectors.js";
import { flushMicrotasks } from "./testUtils.js";
import templateResultToString from "../utils/templateResultToString.js";
import { compressToUrlHash, decompressFromUrlHash } from "../utils/urlHash.js";

vi.mock("../components/generic/messageDialog.js", () => ({
    showMessageDialog: vi.fn(),
}));

class FakeReadout {
    /** @type {boolean} */
    completed = true;

    /** @type {(() => void)[]} */
    #listeners = [];

    /** @type {(fields: string[], tuple: import("@genome-spy/core/spec/channel.js").Scalar[]) => any} */
    #resolver;

    /** @type {any[]} */
    #data;

    constructor(resolver, data = []) {
        this.#resolver = resolver;
        this.#data = data;
    }

    findDatumByKey(fields, tuple) {
        return this.#resolver(fields, tuple);
    }

    provisional = false;

    isPublicationReady() {
        return this.completed && !this.provisional;
    }

    observeOutcome(listener) {
        this.#listeners.push(listener);
        return () => {
            const idx = this.#listeners.indexOf(listener);
            if (idx >= 0) {
                this.#listeners.splice(idx, 1);
            }
        };
    }

    notify() {
        for (const listener of this.#listeners) {
            listener();
        }
    }

    visitData(visitor) {
        for (const datum of this.#data) {
            visitor(datum);
        }
    }
}

class FakeView {
    /** @param {{ animator?: any }} [options] */
    constructor(options = {}) {
        this.paramRuntime = new ViewParamRuntime(
            undefined,
            undefined,
            options.animator
        );
        this.explicitName = "root";
        this.spec = {};
        this.context = { publicFieldPolicy: "named" };
        this.encoding = {};
        this.scaleResolution = null;
        this.getDataReadout = () => undefined;
    }

    visit(visitor) {
        visitor(this);
    }

    getDataAncestors() {
        return [];
    }

    getEncoding() {
        return this.encoding ?? {};
    }

    getScaleResolution() {
        return this.scaleResolution ?? null;
    }
}

function createTestAnimator() {
    /** @type {((timestamp: number) => void)[]} */
    const callbacks = [];
    let timestamp = performance.now();

    return {
        /** @param {(timestamp: number) => void} callback */
        requestTransition(callback) {
            const index = callbacks.indexOf(callback);
            if (index >= 0) {
                callbacks.splice(index, 1);
            }
            callbacks.push(callback);
        },
        /** @param {(timestamp: number) => void} callback */
        cancelTransition(callback) {
            const index = callbacks.indexOf(callback);
            if (index >= 0) {
                callbacks.splice(index, 1);
            }
        },
        requestRender() {
            //
        },
        step(ms = 16) {
            timestamp += ms;
            const pending = callbacks.splice(0);
            for (const callback of pending) {
                callback(timestamp);
            }
        },
    };
}

/**
 * @returns {import("@reduxjs/toolkit").EnhancedStore<any>}
 */
function createStore() {
    const provenanceReducer = createProvenanceReducer({
        [paramProvenanceSlice.name]: paramProvenanceSlice.reducer,
    });

    return configureStore({
        reducer: combineReducers({
            provenance: provenanceReducer,
        }),
        middleware: (getDefaultMiddleware) =>
            getDefaultMiddleware({ serializableCheck: false }),
    });
}

/**
 * @param {FakeView} view
 * @param {import("@reduxjs/toolkit").EnhancedStore<any>} store
 * @param {IntentExecutor} intentExecutor
 */
function createBridge(view, store, intentExecutor) {
    return new ParamProvenanceBridge({
        root: /** @type {any} */ (view),
        store,
        intentExecutor,
    });
}

/**
 * @returns {Promise<any>}
 */
async function getShowMessageDialogMock() {
    const { showMessageDialog } =
        await import("../components/generic/messageDialog.js");
    return /** @type {any} */ (showMessageDialog);
}

describe("ParamProvenanceBridge", () => {
    it.each(["x", "color"])(
        "captures %s interval gestures only after release",
        async (component) => {
            vi.useFakeTimers();
            const view = new FakeView();
            view.paramRuntime.registerParam(
                component === "color"
                    ? {
                          name: "brush",
                          select: { type: "interval", encodings: ["color"] },
                          bind: "legend",
                      }
                    : {
                          name: "brush",
                          select: { type: "interval", encodings: ["x"] },
                      }
            );
            const store = createStore();
            const bridge = createBridge(view, store, new IntentExecutor(store));
            const key = makeParamSelectorKey({ scope: [], param: "brush" });
            const state = view.paramRuntime.getIntervalSelectionState("brush");
            const host = {};
            const cancel = vi.fn();
            const settle = async () => {
                await view.paramRuntime.whenPropagated();
                vi.advanceTimersByTime(200);
                await bridge.whenApplied();
            };
            try {
                // Seed the initial history entry, as App startup does for defaults.
                view.paramRuntime.setValue("brush", {
                    type: "interval",
                    intervals: { [component]: [0.05, 0.1] },
                });
                await settle();
                const initialEntry =
                    store.getState().provenance.present.paramProvenance.entries[
                        key
                    ];
                const initialHistoryLength =
                    store.getState().provenance.past.length;
                state.begin(host, cancel);
                for (const hi of [0.21, 0.4, 0.8]) {
                    view.paramRuntime.setValue(
                        "brush",
                        {
                            type: "interval",
                            intervals: { [component]: [0.2, hi] },
                        },
                        { intervalGesture: host }
                    );
                    await settle();
                    expect(cancel).not.toHaveBeenCalled();
                    expect(
                        store.getState().provenance.present.paramProvenance
                            .entries[key]
                    ).toBe(initialEntry);
                    expect(store.getState().provenance.past).toHaveLength(
                        initialHistoryLength
                    );
                }
                state.finish(host, true);
                await settle();
                expect(
                    store.getState().provenance.present.paramProvenance.entries[
                        key
                    ].value.intervals[component]
                ).toEqual([0.2, 0.8]);
                store.dispatch(ActionCreators.undo());
                await settle();
                expect(
                    view.paramRuntime.getValue("brush").intervals[component]
                ).toEqual([0.05, 0.1]);
                store.dispatch(ActionCreators.redo());
                await settle();
                expect(
                    view.paramRuntime.getValue("brush").intervals[component]
                ).toEqual([0.2, 0.8]);
            } finally {
                bridge.dispose();
                view.paramRuntime.dispose();
                vi.useRealTimers();
            }
        }
    );

    it.each([false, true])(
        "clears an initialized brush instead of restoring defaults (adjusted=%s)",
        async (adjusted) => {
            vi.useFakeTimers();
            const view = new FakeView();
            const other = view.paramRuntime.registerParam({
                name: "other",
                value: 0,
                bind: { input: "range" },
            });
            view.paramRuntime.registerParam({
                name: "brush",
                select: { type: "interval", encodings: ["color"] },
                bind: "legend",
                value: { color: [0.4, 0.6] },
            });
            const store = createStore();
            const bridge = createBridge(view, store, new IntentExecutor(store));
            const key = makeParamSelectorKey({ scope: [], param: "brush" });
            const state = view.paramRuntime.getIntervalSelectionState("brush");
            const settle = async () => {
                await view.paramRuntime.whenPropagated();
                vi.advanceTimersByTime(200);
                await bridge.whenApplied();
            };
            try {
                // Missing brush history restores its nonempty declared default.
                other(1);
                await settle();
                if (adjusted) {
                    const host = {};
                    state.begin(host, vi.fn());
                    view.paramRuntime.setValue(
                        "brush",
                        {
                            type: "interval",
                            intervals: { color: [0.65, 0.75] },
                        },
                        { intervalGesture: host }
                    );
                    state.finish(host, true);
                    await settle();
                }
                const beforeClear = store.getState().provenance.past.length;
                state.clear();
                await settle();
                expect(
                    view.paramRuntime.getValue("brush").intervals.color
                ).toBeNull();
                expect(
                    store.getState().provenance.present.paramProvenance.entries[
                        key
                    ].value
                ).toEqual({ type: "interval", intervals: {} });
                expect(store.getState().provenance.past).toHaveLength(
                    beforeClear + 1
                );
                store.dispatch(ActionCreators.undo());
                await settle();
                expect(
                    view.paramRuntime.getValue("brush").intervals.color
                ).toEqual(adjusted ? [0.65, 0.75] : [0.4, 0.6]);
                store.dispatch(ActionCreators.redo());
                await settle();
                expect(
                    view.paramRuntime.getValue("brush").intervals.color
                ).toBeNull();
            } finally {
                bridge.dispose();
                view.paramRuntime.dispose();
                vi.useRealTimers();
            }
        }
    );

    it("round-trips open numeric ranges through bookmark JSON and undo/redo before a host exists", async () => {
        vi.useFakeTimers();
        const showMessageDialog = await getShowMessageDialogMock();
        showMessageDialog.mockClear();
        const view = new FakeView();
        view.paramRuntime.registerParam({
            name: "activation",
            select: { type: "interval", encodings: ["color"] },
            bind: "legend",
        });
        const store = createStore();
        const bridge = createBridge(view, store, new IntentExecutor(store));
        const selector = { scope: [], param: "activation" };
        const key = makeParamSelectorKey(selector);
        const settle = async () => {
            await view.paramRuntime.whenPropagated();
            vi.advanceTimersByTime(200);
            await bridge.whenApplied();
        };
        try {
            view.paramRuntime.setValue("activation", {
                type: "interval",
                intervals: { color: [0.3, Infinity] },
            });
            await settle();
            const entry =
                store.getState().provenance.present.paramProvenance.entries[
                    key
                ];
            expect(entry.value).toEqual({
                type: "interval",
                intervals: { color: [0.3, "Infinity"] },
            });
            const bookmark = decompressFromUrlHash(
                compressToUrlHash({
                    actions: [paramProvenanceSlice.actions.paramChange(entry)],
                })
            );

            view.paramRuntime.getIntervalSelectionState("activation").clear();
            await settle();
            store.dispatch(ActionCreators.undo());
            await settle();
            expect(
                view.paramRuntime.getValue("activation").intervals.color
            ).toEqual([0.3, Infinity]);
            store.dispatch(ActionCreators.redo());
            await settle();
            expect(
                view.paramRuntime.getValue("activation").intervals.color
            ).toBeNull();
            store.dispatch(bookmark.actions[0]);
            await settle();
            expect(
                view.paramRuntime.getValue("activation").intervals.color
            ).toEqual([0.3, Infinity]);
            // Cleared bookmarks encode no bounds; replay must restore an empty brush.
            store.dispatch(
                paramProvenanceSlice.actions.paramChange({
                    selector,
                    value: { type: "interval", intervals: {} },
                })
            );
            await settle();
            expect(
                view.paramRuntime.getValue("activation").intervals.color
            ).toBeNull();
            expect(showMessageDialog).not.toHaveBeenCalled();
        } finally {
            bridge.dispose();
            view.paramRuntime.dispose();
            vi.useRealTimers();
        }
    });

    it("rejects malformed numeric bookmark bounds before publication", async () => {
        const view = new FakeView();
        view.paramRuntime.registerParam({
            name: "activation",
            select: { type: "interval", encodings: ["color"] },
            bind: "legend",
            value: { color: [0.2, "Infinity"] },
        });
        const store = createStore();
        const bridge = createBridge(view, store, new IntentExecutor(store));
        try {
            for (const color of [
                [0.2, null],
                ["Infinity", 1],
                [0.2, "infinity"],
                [0.8, 0.2],
            ]) {
                store.dispatch(
                    paramProvenanceSlice.actions.paramChange({
                        selector: { scope: [], param: "activation" },
                        value: /** @type {any} */ ({
                            type: "interval",
                            intervals: { color },
                        }),
                    })
                );
                await bridge.whenApplied();
                expect(
                    view.paramRuntime.getValue("activation").intervals.color
                ).toEqual([0.2, Infinity]);
            }
        } finally {
            bridge.dispose();
            view.paramRuntime.dispose();
        }
    });

    it("captures shared raw categories and replays URL state, clear, undo, and redo without data lookup", async () => {
        vi.useFakeTimers();
        const { root, views } = await createTestEmbed({
            config: { legend: { disable: false } },
            params: [
                {
                    name: "focus",
                    select: { type: "point", encodings: ["color"] },
                },
            ],
            hconcat: [
                {
                    name: "source",
                    params: [
                        {
                            name: "focus",
                            select: { type: "point", encodings: ["color"] },
                            push: "outer",
                            bind: "legend",
                        },
                    ],
                    mark: "point",
                    data: { values: [{ state: 1 }] },
                    encoding: {
                        color: {
                            field: "state",
                            type: "ordinal",
                            scale: { domain: [1, "1", false] },
                        },
                    },
                },
            ],
        });
        const source = root
            .getDescendants()
            .find((view) => view instanceof UnitView && view.name === "source");
        if (!(source instanceof UnitView))
            throw new Error("Expected source unit");
        // Category persistence must work even when no source readout is ready.
        expect(
            getBookmarkableParams(root).map((entry) => entry.param.name)
        ).toEqual(["focus"]);
        expect(validateSelectorConstraints(root)).toEqual([]);
        const lookup = vi
            .spyOn(source, "getDataReadout")
            .mockImplementation(() => {
                throw new Error("Unexpected data lookup");
            });
        const store = createStore();
        const bridge = new ParamProvenanceBridge({
            root,
            store,
            intentExecutor: new IntentExecutor(store),
        });
        try {
            const selection = views.root().params.getSelection("focus");
            if (
                selection.type !== "point" ||
                selection.membership !== "categories"
            )
                throw new Error("Expected categories");
            const selector = { scope: [], param: "focus" };
            const key = makeParamSelectorKey(selector);
            const settle = async () => {
                await root.paramRuntime.whenPropagated();
                vi.advanceTimersByTime(200);
                await bridge.whenApplied();
            };
            selection.setValue([[1], ["1"], [false], ["not loaded"]]);
            await settle();
            const entry =
                store.getState().provenance.present.paramProvenance.entries[
                    key
                ];
            expect(entry).toEqual({
                selector,
                value: {
                    type: "point",
                    membership: "categories",
                    encodings: ["color"],
                    values: [[1], ["1"], [false], ["not loaded"]],
                },
            });
            expect(
                Object.keys(
                    store.getState().provenance.present.paramProvenance.entries
                )
            ).toHaveLength(1);

            selection.clear();
            await settle();
            expect(selection.getValue().values).toEqual([]);
            store.dispatch(ActionCreators.undo());
            await settle();
            expect(selection.getValue().values).toEqual(entry.value.values);
            store.dispatch(ActionCreators.redo());
            await settle();
            expect(selection.getValue().active).toBe(false);

            const bookmark = decompressFromUrlHash(
                compressToUrlHash({
                    actions: [paramProvenanceSlice.actions.paramChange(entry)],
                })
            );
            store.dispatch(bookmark.actions[0]);
            await settle();
            expect(selection.getValue().values).toEqual(entry.value.values);
            expect(lookup).not.toHaveBeenCalled();
        } finally {
            bridge.dispose();
            lookup.mockRestore();
            vi.useRealTimers();
        }
    });

    it("rejects incompatible category restores atomically and does not wait for a readout", async () => {
        const view = new FakeView();
        view.paramRuntime.registerParam({
            name: "focus",
            select: { type: "point", encodings: ["shape"], toggle: false },
            value: [{ shape: "default" }],
        });
        const readout = new FakeReadout(vi.fn());
        readout.completed = false;
        view.getDataReadout = vi.fn(() => readout);
        const store = createStore();
        const bridge = createBridge(view, store, new IntentExecutor(store));
        try {
            for (const value of [
                { type: "point", keyFields: ["id"], keys: [["A"]] },
                {
                    type: "point",
                    membership: "categories",
                    encodings: ["color"],
                    values: [["A"]],
                },
                {
                    type: "point",
                    membership: "categories",
                    encodings: ["shape"],
                    values: [["A"], ["B"]],
                },
                {
                    type: "point",
                    membership: "categories",
                    encodings: ["shape"],
                    values: [["A"], [null]],
                },
            ]) {
                store.dispatch(
                    paramProvenanceSlice.actions.paramChange({
                        selector: { scope: [], param: "focus" },
                        value: /** @type {any} */ (value),
                    })
                );
                await bridge.whenApplied();
                expect(view.paramRuntime.getValue("focus")).toEqual(
                    createCategorySelection("shape", ["default"])
                );
            }
            store.dispatch(
                paramProvenanceSlice.actions.paramChange({
                    selector: { scope: [], param: "focus" },
                    value: {
                        type: "point",
                        membership: "categories",
                        encodings: ["shape"],
                        values: [["later"]],
                    },
                })
            );
            await bridge.whenApplied();
            expect(view.paramRuntime.getValue("focus")).toEqual(
                createCategorySelection("shape", ["later"])
            );
            expect(view.getDataReadout).not.toHaveBeenCalled();
        } finally {
            bridge.dispose();
        }
    });

    it("captures param changes into provenance", () => {
        const view = new FakeView();
        const setter = view.paramRuntime.registerParam({
            name: "threshold",
            value: 1,
            bind: { input: "range" },
        });

        const store = createStore();
        const intentExecutor = new IntentExecutor(store);
        createBridge(view, store, intentExecutor);

        setter(5);

        const key = makeParamSelectorKey({ scope: [], param: "threshold" });
        const entry =
            store.getState().provenance.present.paramProvenance.entries[key];
        expect(entry.value).toEqual({ type: "value", value: 5 });
    });

    it("serializes locus interval selections using complex domains", async () => {
        vi.useFakeTimers();
        try {
            const view = new FakeView();
            view.getScaleResolution = () => ({
                type: "locus",
                toComplex: (value) => ({ chrom: "chr1", pos: value }),
                fromComplex: (value) => value,
            });
            const setter = view.paramRuntime.registerParam({
                name: "brush",
                select: { type: "interval", encodings: ["x"] },
            });

            const store = createStore();
            const intentExecutor = new IntentExecutor(store);
            createBridge(view, store, intentExecutor);

            const selection = createIntervalSelection(["x"]);
            selection.intervals.x = [10, 20];
            setter(selection);

            vi.runAllTimers();
            await flushMicrotasks();

            const key = makeParamSelectorKey({ scope: [], param: "brush" });
            const entry =
                store.getState().provenance.present.paramProvenance.entries[
                    key
                ];
            expect(entry.value.intervals.x).toEqual([
                { chrom: "chr1", pos: 10 },
                { chrom: "chr1", pos: 20 },
            ]);
        } finally {
            vi.useRealTimers();
        }
    });

    it("throttles rapid updates for bound parameters", async () => {
        vi.useFakeTimers();
        try {
            const view = new FakeView();
            const setter = view.paramRuntime.registerParam({
                name: "alpha",
                value: 0,
                bind: { input: "range" },
            });

            const store = createStore();
            const intentExecutor = new IntentExecutor(store);
            const dispatchSpy = vi.spyOn(intentExecutor, "dispatch");
            createBridge(view, store, intentExecutor);

            setter(1);
            await flushMicrotasks();

            setter(2);
            setter(3);
            await flushMicrotasks();

            expect(dispatchSpy).toHaveBeenCalledTimes(1);

            vi.advanceTimersByTime(200);
            await flushMicrotasks();

            expect(dispatchSpy).toHaveBeenCalledTimes(2);
            expect(view.paramRuntime.getValue("alpha")).toBe(3);
            const entry =
                store.getState().provenance.present.paramProvenance.entries[
                    makeParamSelectorKey({ scope: [], param: "alpha" })
                ];
            expect(entry.value).toEqual({ type: "value", value: 3 });
        } finally {
            vi.useRealTimers();
        }
    });

    it("does not replay a transitioned bound parameter when provenance captures its target", async () => {
        const animator = createTestAnimator();
        const view = new FakeView({ animator });
        const setter = view.paramRuntime.registerParam({
            name: "laneHeight",
            value: 12,
            bind: { input: "range" },
            transition: { type: "lerp", halfLife: 60, epsilon: 0.001 },
        });

        const store = createStore();
        const intentExecutor = new IntentExecutor(store);
        createBridge(view, store, intentExecutor);

        setter(13);
        animator.step();
        await flushMicrotasks();

        expect(view.paramRuntime.getTargetValue("laneHeight")).toBe(13);
        expect(view.paramRuntime.getValue("laneHeight")).toBeGreaterThan(12);
        expect(view.paramRuntime.getValue("laneHeight")).toBeLessThan(12.2);
    });

    it("applies stored param values to the mediator", async () => {
        const view = new FakeView();
        view.paramRuntime.registerParam({
            name: "alpha",
            value: 0,
            bind: { input: "range" },
        });

        const store = createStore();
        const intentExecutor = new IntentExecutor(store);
        createBridge(view, store, intentExecutor);

        const action = paramProvenanceSlice.actions.paramChange({
            selector: { scope: [], param: "alpha" },
            value: { type: "value", value: 0.75 },
        });
        store.dispatch(action);

        // Non-obvious: bridge applies values on a microtask tick.
        await flushMicrotasks();

        expect(view.paramRuntime.getValue("alpha")).toBe(0.75);
    });

    it("preserves live interval selections when provenance is empty at startup", () => {
        const view = new FakeView();
        const setter = view.paramRuntime.registerParam({
            name: "brush",
            select: { type: "interval", encodings: ["x"] },
        });

        const selection = createIntervalSelection(["x"]);
        selection.intervals.x = [10, 20];
        setter(selection);

        const store = createStore();
        const intentExecutor = new IntentExecutor(store);
        createBridge(view, store, intentExecutor);

        expect(view.paramRuntime.getValue("brush").intervals.x).toEqual([
            10, 20,
        ]);
    });

    it("whenApplied waits for queued provenance apply and propagation", async () => {
        const view = new FakeView();
        view.paramRuntime.registerParam({
            name: "alpha",
            value: 0,
            bind: { input: "range" },
        });

        const store = createStore();
        const intentExecutor = new IntentExecutor(store);
        const bridge = createBridge(view, store, intentExecutor);

        const action = paramProvenanceSlice.actions.paramChange({
            selector: { scope: [], param: "alpha" },
            value: { type: "value", value: 0.5 },
        });
        store.dispatch(action);

        await bridge.whenApplied();

        expect(view.paramRuntime.getValue("alpha")).toBe(0.5);
    });

    it("serializes point selections using encoding.key", async () => {
        const view = new FakeView();
        view.encoding = { key: { field: "id" } };
        const setter = view.paramRuntime.registerParam({
            name: "selection",
            select: { type: "point" },
        });

        const store = createStore();
        const intentExecutor = new IntentExecutor(store);
        createBridge(view, store, intentExecutor);

        const datum = { id: "A", __uniqueId: 1 };
        setter(createMultiPointSelection([datum]));

        const key = makeParamSelectorKey({ scope: [], param: "selection" });
        const entry =
            store.getState().provenance.present.paramProvenance.entries[key];
        expect(entry.value).toEqual({
            type: "point",
            keyFields: ["id"],
            keys: [["A"]],
        });

        await flushMicrotasks();
    });

    it("serializes point selections using composite encoding.key", async () => {
        const view = new FakeView();
        view.encoding = {
            key: [{ field: "sampleId" }, { field: "chrom" }, { field: "pos" }],
        };
        const setter = view.paramRuntime.registerParam({
            name: "selection",
            select: { type: "point", toggle: true },
        });

        const store = createStore();
        const intentExecutor = new IntentExecutor(store);
        createBridge(view, store, intentExecutor);

        setter(
            createMultiPointSelection([
                { sampleId: "S1", chrom: "chr1", pos: 10, __uniqueId: 1 },
                { sampleId: "S2", chrom: "chr2", pos: 20, __uniqueId: 2 },
            ])
        );

        const key = makeParamSelectorKey({ scope: [], param: "selection" });
        const entry =
            store.getState().provenance.present.paramProvenance.entries[key];
        expect(entry.value).toEqual({
            type: "point",
            keyFields: ["sampleId", "chrom", "pos"],
            keys: [
                ["S1", "chr1", 10],
                ["S2", "chr2", 20],
            ],
        });
    });

    it("warns and skips point selections when encoding.key is missing", async () => {
        const showMessageDialog = await getShowMessageDialogMock();

        const view = new FakeView();
        const setter = view.paramRuntime.registerParam({
            name: "selection",
            select: { type: "point" },
        });

        const store = createStore();
        const intentExecutor = new IntentExecutor(store);
        createBridge(view, store, intentExecutor);

        setter(createMultiPointSelection([{ id: "A", __uniqueId: 1 }]));
        await flushMicrotasks();

        expect(showMessageDialog).toHaveBeenCalled();
        expect(
            Object.keys(
                store.getState().provenance.present.paramProvenance.entries
            )
        ).toHaveLength(0);
    });

    it("warns and skips point selections when encoding.key is not unique", async () => {
        const showMessageDialog = await getShowMessageDialogMock();
        showMessageDialog.mockClear();

        const view = new FakeView();
        view.encoding = { key: { field: "name" } };
        view.getDataReadout = () =>
            new FakeReadout(() => {
                throw new Error(
                    'Duplicate key detected for fields [name]: "duplicate-id"'
                );
            });

        const setter = view.paramRuntime.registerParam({
            name: "selection",
            select: { type: "point", toggle: true },
        });

        const store = createStore();
        const intentExecutor = new IntentExecutor(store);
        createBridge(view, store, intentExecutor);

        setter(
            createMultiPointSelection([{ name: "duplicate-id", __uniqueId: 1 }])
        );
        await flushMicrotasks();

        expect(showMessageDialog).toHaveBeenCalled();
        const lastCall = showMessageDialog.mock.calls.at(-1);
        expect(lastCall?.[1]?.title).toBe("Bookmark persistence warnings");
        expect(
            Object.keys(
                store.getState().provenance.present.paramProvenance.entries
            )
        ).toHaveLength(0);
    });

    it("restores point selections and warns on unresolved keys", async () => {
        const showMessageDialog = await getShowMessageDialogMock();

        const view = new FakeView();
        view.encoding = { key: { field: "id" } };
        view.paramRuntime.registerParam({
            name: "selection",
            select: { type: "point", toggle: true },
        });

        const readout = new FakeReadout((fields, tuple) => {
            if (tuple[0] === "A") {
                return { id: "A", __uniqueId: 1 };
            }
            return undefined;
        });
        view.getDataReadout = () => readout;

        const store = createStore();
        const intentExecutor = new IntentExecutor(store);
        createBridge(view, store, intentExecutor);

        store.dispatch(
            paramProvenanceSlice.actions.paramChange({
                selector: { scope: [], param: "selection" },
                value: {
                    type: "point",
                    keyFields: ["id"],
                    keys: [["A"], ["B"]],
                },
            })
        );

        await flushMicrotasks();

        const selection = view.paramRuntime.getValue("selection");
        expect(selection.data.size).toBe(1);
        expect(showMessageDialog).toHaveBeenCalled();
    });

    it("restores record keys against the rows produced by the saved filter", async () => {
        const { root } = await createTestEmbed({
            data: { values: [{ id: 1 }, { id: 2 }] },
            mark: "point",
            params: [
                { name: "chosen", select: { type: "point", toggle: false } },
                { name: "cutoff", value: 1, bind: { input: "range" } },
            ],
            transform: [{ type: "filter", expr: "datum.id <= cutoff" }],
            encoding: { key: { field: "id" } },
        });
        const store = createStore();
        const bridge = new ParamProvenanceBridge({
            root,
            store,
            intentExecutor: new IntentExecutor(store),
        });
        try {
            const cutoff = (/** @type {number} */ value) =>
                store.dispatch(
                    paramProvenanceSlice.actions.paramChange({
                        selector: { scope: [], param: "cutoff" },
                        value: { type: "value", value },
                    })
                );
            const chosen = () => root.paramRuntime.getValue("chosen").datum?.id;
            // Restore both entries in the same apply pass, as for a bookmark.
            cutoff(2);
            store.dispatch(
                paramProvenanceSlice.actions.paramChange({
                    selector: { scope: [], param: "chosen" },
                    value: { type: "point", keyFields: ["id"], keys: [[2]] },
                })
            );
            await bridge.whenApplied();
            expect(chosen()).toBe(2);
            cutoff(1);
            await bridge.whenApplied();
            expect(chosen()).toBeUndefined();
            store.dispatch(ActionCreators.undo());
            await bridge.whenApplied();
            expect(chosen()).toBe(2);
        } finally {
            bridge.dispose();
        }
    });

    it("restores saved composite keys against a replacement publication", async () => {
        const selected = {
            facet: "b",
            sample: { id: "S|B" },
            position: 7,
            label: "before",
            visible: true,
        };
        const other = {
            facet: "a",
            sample: { id: "S2" },
            position: 11,
            label: "other",
            visible: true,
        };
        const { root, views } = await createTestEmbed(
            {
                data: { name: "variants" },
                datasets: {
                    variants: [
                        { ...selected, visible: false },
                        other,
                        selected,
                    ],
                },
                facet: { column: { field: "facet", header: null } },
                spec: {
                    name: "variants",
                    mark: "point",
                    params: [
                        {
                            name: "selected",
                            select: { type: "point", toggle: false },
                        },
                    ],
                    transform: [{ type: "filter", expr: "datum.visible" }],
                    encoding: {
                        key: [{ field: "sample.id" }, { field: "position" }],
                        retain: { field: "label" },
                    },
                },
            },
            { contextOptions: { publicFieldPolicy: "encoded" } }
        );
        const store = createStore();
        const bridge = new ParamProvenanceBridge({
            root,
            store,
            intentExecutor: new IntentExecutor(store),
        });
        try {
            const selector = { scope: [], param: "selected" };
            const handle = views.get({ scope: [], view: "variants" });
            const selection = handle.params.getSelection("selected");
            if (
                selection.type !== "point" ||
                selection.membership !== "records"
            )
                throw new Error("Expected a record selection.");

            selection.setValue([["S|B", 7]]);
            bridge.flushPendingChanges();
            await bridge.whenApplied();
            const saved =
                store.getState().provenance.present.paramProvenance.entries[
                    makeParamSelectorKey(selector)
                ];
            expect(saved).toEqual({
                selector,
                value: {
                    type: "point",
                    keyFields: ["sample.id", "position"],
                    keys: [["S|B", 7]],
                },
            });

            const history = store.getState().provenance;
            const replacement = { ...selected, facet: "a", label: "after" };
            views
                .root()
                .datasets.set("variants", [
                    replacement,
                    { ...other, facet: "b" },
                ]);
            await root.paramRuntime.whenPropagated();

            bridge.flushPendingChanges();
            await bridge.whenApplied();
            expect(selection.getValue().data).toEqual([]);
            expect(store.getState().provenance).toBe(history);
            store.dispatch(
                paramProvenanceSlice.actions.paramChange(structuredClone(saved))
            );
            await bridge.whenApplied();
            const view = root
                .getDescendants()
                .find((view) => view.name === "variants");
            expect(view.paramRuntime.getValue("selected").datum).toMatchObject(
                replacement
            );
            expect(selection.getValue().data).toEqual([
                { sample: { id: "S|B" }, position: 7, label: "after" },
            ]);

            // An unresolved bookmark must keep the empty single-selection value.
            store.dispatch(
                paramProvenanceSlice.actions.paramChange({
                    selector,
                    value: { ...saved.value, keys: [["missing", 7]] },
                })
            );
            await bridge.whenApplied();
            expect(handle.params.get("selected").getValue()).toMatchObject({
                datum: null,
            });

            views
                .root()
                .datasets.set("variants", [
                    replacement,
                    { ...replacement, facet: "b" },
                ]);
            await root.paramRuntime.whenPropagated();
            expect(() => selection.setValue([["S|B", 7]])).toThrow(
                /Duplicate key detected for fields \[sample.id, position\]/
            );
        } finally {
            bridge.dispose();
        }
    });

    it("applies point expansion using predicate and partition fields", async () => {
        const view = new FakeView();
        view.encoding = { key: { field: "id" } };
        view.paramRuntime.registerParam({
            name: "selection",
            select: { type: "point", toggle: true },
        });

        const datums = [
            { id: "seed", clusterId: "C1", patientId: "P1", __uniqueId: 1 },
            { id: "A", clusterId: "C1", patientId: "P1", __uniqueId: 2 },
            { id: "B", clusterId: "C1", patientId: "P2", __uniqueId: 3 },
            { id: "C", clusterId: "C2", patientId: "P1", __uniqueId: 4 },
        ];
        const byId = new Map(datums.map((datum) => [datum.id, datum]));
        view.getDataReadout = () =>
            new FakeReadout((fields, tuple) => byId.get(tuple[0]), datums);

        const store = createStore();
        const intentExecutor = new IntentExecutor(store);
        createBridge(view, store, intentExecutor);

        store.dispatch(
            paramProvenanceSlice.actions.expandPointSelection({
                selector: { scope: [], param: "selection" },
                operation: "replace",
                predicate: {
                    field: "clusterId",
                    op: "eq",
                    valueFromField: "clusterId",
                },
                partitionBy: ["patientId"],
                origin: {
                    view: { scope: [], view: "root" },
                    keyTuple: ["seed"],
                },
            })
        );

        await flushMicrotasks();

        const selection = view.paramRuntime.getValue("selection");
        expect(selection.data.size).toBe(2);
        expect(selection.data.has(1)).toBe(true);
        expect(selection.data.has(2)).toBe(true);
    });

    it("applies point expansion when origin uses composite key fields", async () => {
        const view = new FakeView();
        view.encoding = {
            key: [{ field: "sample" }, { field: "CHROM" }, { field: "POS" }],
        };
        view.paramRuntime.registerParam({
            name: "selection",
            select: { type: "point", toggle: true },
        });

        const datums = [
            {
                sample: "S1",
                CHROM: "chr1",
                POS: 100,
                Func: "missense",
                __uniqueId: 1,
            },
            {
                sample: "S1",
                CHROM: "chr2",
                POS: 200,
                Func: "missense",
                __uniqueId: 2,
            },
            {
                sample: "S2",
                CHROM: "chr3",
                POS: 300,
                Func: "missense",
                __uniqueId: 3,
            },
        ];

        const byKey = new Map(
            datums.map((datum) => [
                datum.sample + "|" + datum.CHROM + "|" + datum.POS,
                datum,
            ])
        );
        view.getDataReadout = () =>
            new FakeReadout(
                (fields, tuple) => byKey.get(tuple.join("|")),
                datums
            );

        const store = createStore();
        const intentExecutor = new IntentExecutor(store);
        createBridge(view, store, intentExecutor);

        store.dispatch(
            paramProvenanceSlice.actions.expandPointSelection({
                selector: { scope: [], param: "selection" },
                operation: "replace",
                rule: {
                    kind: "sameFieldValue",
                    field: "Func",
                },
                partitionBy: ["sample"],
                origin: {
                    view: { scope: [], view: "root" },
                    keyTuple: ["S1", "chr1", 100],
                },
            })
        );

        await flushMicrotasks();

        const selection = view.paramRuntime.getValue("selection");
        expect(selection.data.size).toBe(2);
        expect(selection.data.has(1)).toBe(true);
        expect(selection.data.has(2)).toBe(true);
        expect(selection.data.has(3)).toBe(false);
    });

    it("applies point expansion for dotted literal fields in flat datums", async () => {
        const view = new FakeView();
        view.encoding = { key: { field: "id" } };
        view.paramRuntime.registerParam({
            name: "selection",
            select: { type: "point", toggle: true },
        });

        const datums = [
            { id: "seed", "Gene.refGene": "GRM8", __uniqueId: 1 },
            { id: "A", "Gene.refGene": "GRM8", __uniqueId: 2 },
            { id: "B", "Gene.refGene": "TP53", __uniqueId: 3 },
        ];
        const byId = new Map(datums.map((datum) => [datum.id, datum]));
        view.getDataReadout = () =>
            new FakeReadout((fields, tuple) => byId.get(tuple[0]), datums);

        const store = createStore();
        const intentExecutor = new IntentExecutor(store);
        createBridge(view, store, intentExecutor);

        store.dispatch(
            paramProvenanceSlice.actions.expandPointSelection({
                selector: { scope: [], param: "selection" },
                operation: "replace",
                rule: {
                    kind: "sameFieldValue",
                    field: "Gene.refGene",
                },
                origin: {
                    view: { scope: [], view: "root" },
                    keyTuple: ["seed"],
                },
            })
        );

        await flushMicrotasks();

        const selection = view.paramRuntime.getValue("selection");
        expect(selection.data.size).toBe(2);
        expect(selection.data.has(1)).toBe(true);
        expect(selection.data.has(2)).toBe(true);
        expect(selection.data.has(3)).toBe(false);
    });

    it("warns and falls back when non-replace expansion operation is used", async () => {
        const showMessageDialog = await getShowMessageDialogMock();
        showMessageDialog.mockClear();

        const view = new FakeView();
        view.encoding = { key: { field: "id" } };
        view.paramRuntime.registerParam({
            name: "selection",
            select: { type: "point", toggle: true },
        });

        const datums = [
            { id: "seed", clusterId: "C1", patientId: "P1", __uniqueId: 1 },
        ];
        const byId = new Map(datums.map((datum) => [datum.id, datum]));
        view.getDataReadout = () =>
            new FakeReadout((fields, tuple) => byId.get(tuple[0]), datums);

        const store = createStore();
        const intentExecutor = new IntentExecutor(store);
        createBridge(view, store, intentExecutor);

        store.dispatch(
            paramProvenanceSlice.actions.expandPointSelection({
                selector: { scope: [], param: "selection" },
                operation: "add",
                predicate: {
                    field: "clusterId",
                    op: "eq",
                    valueFromField: "clusterId",
                },
                origin: {
                    view: { scope: [], view: "root" },
                    keyTuple: ["seed"],
                },
            })
        );

        await flushMicrotasks();

        const selection = view.paramRuntime.getValue("selection");
        expect(selection.data.size).toBe(0);
        expect(showMessageDialog).toHaveBeenCalled();
        const call = showMessageDialog.mock.calls.at(-1);
        expect(templateResultToString(call[0])).toContain(
            'unsupported operation "add"'
        );
    });

    it("shows key field names when restore fails due to duplicate keys", async () => {
        const showMessageDialog = await getShowMessageDialogMock();
        showMessageDialog.mockClear();

        const view = new FakeView();
        view.encoding = { key: { field: "name" } };
        view.paramRuntime.registerParam({
            name: "selection",
            select: { type: "point", toggle: true },
        });
        view.getDataReadout = () =>
            new FakeReadout(() => {
                throw new Error(
                    'Duplicate key detected for fields [name]: "duplicate-id"'
                );
            });

        const store = createStore();
        const intentExecutor = new IntentExecutor(store);
        createBridge(view, store, intentExecutor);

        store.dispatch(
            paramProvenanceSlice.actions.paramChange({
                selector: { scope: [], param: "selection" },
                value: {
                    type: "point",
                    keyFields: ["name"],
                    keys: [["duplicate-id"]],
                },
            })
        );

        await flushMicrotasks();

        expect(showMessageDialog).toHaveBeenCalled();
        const call = showMessageDialog.mock.calls.at(-1);
        const message = templateResultToString(call[0]);
        expect(call[1].title).toBe("Parameter restore warnings");
        expect(message).toContain("encoding.key fields [name] are not unique");
    });

    it("warns when bookmark key fields do not match the current view", async () => {
        const showMessageDialog = await getShowMessageDialogMock();
        showMessageDialog.mockClear();

        const view = new FakeView();
        view.encoding = {
            key: [{ field: "sampleId" }, { field: "chrom" }, { field: "pos" }],
        };
        view.paramRuntime.registerParam({
            name: "selection",
            select: { type: "point", toggle: true },
        });
        view.getDataReadout = () => new FakeReadout(() => undefined);

        const store = createStore();
        const intentExecutor = new IntentExecutor(store);
        createBridge(view, store, intentExecutor);

        store.dispatch(
            paramProvenanceSlice.actions.paramChange({
                selector: { scope: [], param: "selection" },
                value: {
                    type: "point",
                    keyFields: ["sampleId", "chrom"],
                    keys: [["S1", "chr1"]],
                },
            })
        );

        await flushMicrotasks();

        expect(showMessageDialog).toHaveBeenCalled();
        const call = showMessageDialog.mock.calls.at(-1);
        const message = templateResultToString(call[0]);
        expect(call[1].title).toBe("Parameter restore warnings");
        expect(message).toContain(
            "bookmark uses key fields [sampleId, chrom] but the view now uses [sampleId, chrom, pos]"
        );
    });

    it("restores interval selections from provenance entries", async () => {
        const view = new FakeView();
        view.paramRuntime.registerParam({
            name: "brush",
            select: { type: "interval", encodings: ["x"] },
        });

        const store = createStore();
        const intentExecutor = new IntentExecutor(store);
        createBridge(view, store, intentExecutor);

        store.dispatch(
            paramProvenanceSlice.actions.paramChange({
                selector: { scope: [], param: "brush" },
                value: { type: "interval", intervals: { x: [10, 20] } },
            })
        );

        await flushMicrotasks();

        const selection = view.paramRuntime.getValue("brush");
        expect(selection.intervals.x).toEqual([10, 20]);
    });

    it("skips clear actions when the selection is already empty", async () => {
        const view = new FakeView();
        view.encoding = { key: { field: "id" } };
        const setter = view.paramRuntime.registerParam({
            name: "selection",
            select: { type: "point" },
        });

        const store = createStore();
        const intentExecutor = new IntentExecutor(store);
        createBridge(view, store, intentExecutor);

        setter(createMultiPointSelection());
        await flushMicrotasks();

        expect(
            Object.keys(
                store.getState().provenance.present.paramProvenance.entries
            )
        ).toHaveLength(0);
    });

    it("undoes when clearing the last selection action", async () => {
        const view = new FakeView();
        view.encoding = { key: { field: "id" } };
        const otherSetter = view.paramRuntime.registerParam({
            name: "other",
            value: 1,
            bind: { input: "range" },
        });
        const setter = view.paramRuntime.registerParam({
            name: "selection",
            select: { type: "point" },
        });

        const store = createStore();
        const intentExecutor = new IntentExecutor(store);
        createBridge(view, store, intentExecutor);

        otherSetter(2);
        await flushMicrotasks();

        setter(createMultiPointSelection([{ id: "A", __uniqueId: 1 }]));
        await flushMicrotasks();

        setter(createMultiPointSelection());
        await flushMicrotasks();

        const entries =
            store.getState().provenance.present.paramProvenance.entries;
        expect(Object.keys(entries)).toHaveLength(1);
        expect(
            entries[makeParamSelectorKey({ scope: [], param: "selection" })]
        ).toBeUndefined();
    });

    it("clears without undo when previous selection was non-empty", async () => {
        vi.useFakeTimers();
        try {
            const view = new FakeView();
            view.encoding = { key: { field: "id" } };
            view.paramRuntime.registerParam({
                name: "other",
                value: 1,
                bind: { input: "range" },
            });
            const setter = view.paramRuntime.registerParam({
                name: "selection",
                select: { type: "point" },
            });

            const store = createStore();
            const intentExecutor = new IntentExecutor(store);
            createBridge(view, store, intentExecutor);

            setter(createMultiPointSelection([{ id: "A", __uniqueId: 1 }]));
            await flushMicrotasks();

            store.dispatch(
                paramProvenanceSlice.actions.paramChange({
                    selector: { scope: [], param: "other" },
                    value: { type: "value", value: 2 },
                })
            );
            await flushMicrotasks();

            setter(createMultiPointSelection([{ id: "B", __uniqueId: 2 }]));
            await flushMicrotasks();

            setter(createMultiPointSelection());
            await flushMicrotasks();

            vi.advanceTimersByTime(200);
            await flushMicrotasks();

            const entry =
                store.getState().provenance.present.paramProvenance.entries[
                    makeParamSelectorKey({ scope: [], param: "selection" })
                ];
            expect(entry.value).toEqual({
                type: "point",
                keyFields: ["id"],
                keys: [],
            });
        } finally {
            vi.useRealTimers();
        }
    });

    it("retries waiting selections without restarting their interval filter", async () => {
        const view = new FakeView();
        view.encoding = { key: { field: "id" } };
        const selections = ["selection", "other"];
        for (const name of selections)
            view.paramRuntime.registerParam({
                name,
                select: { type: "point" },
            });

        view.paramRuntime.registerParam({
            name: "brush",
            select: { type: "interval", encodings: ["x"] },
        });

        const datum = { id: "A", __uniqueId: 1 };
        const readout = new FakeReadout((fields, tuple) =>
            tuple[0] === "A" ? datum : undefined
        );
        readout.completed = false;
        view.getDataReadout = () => readout;

        const store = createStore();
        const intentExecutor = new IntentExecutor(store);
        createBridge(view, store, intentExecutor);

        store.dispatch(
            paramProvenanceSlice.actions.paramChange({
                selector: { scope: [], param: "brush" },
                value: { type: "interval", intervals: { x: [1, 3] } },
            })
        );
        for (const param of selections)
            store.dispatch(
                paramProvenanceSlice.actions.paramChange({
                    selector: { scope: [], param },
                    value: { type: "point", keyFields: ["id"], keys: [["A"]] },
                })
            );

        await flushMicrotasks();
        expect(view.paramRuntime.getValue("selection").data.size).toBe(0);

        // Rewriting the brush here would dispatch the same worker filter again.
        const onBrushChange = vi.fn();
        view.paramRuntime.subscribe("brush", onBrushChange);

        // The displayed rows may still belong to an older input. Only
        // resolve persisted keys when the worker catches up.
        readout.completed = true;
        readout.provisional = true;
        readout.notify();
        await flushMicrotasks();
        expect(view.paramRuntime.getValue("selection").data.size).toBe(0);

        readout.provisional = false;
        readout.notify();
        await flushMicrotasks();

        for (const name of selections)
            expect(view.paramRuntime.getValue(name).data.has(1)).toBe(true);
        expect(onBrushChange).not.toHaveBeenCalled();
    });

    it("does not dispatch new actions when applying provenance", async () => {
        const view = new FakeView();
        view.paramRuntime.registerParam({
            name: "alpha",
            value: 0,
            bind: { input: "range" },
        });

        const store = createStore();
        const intentExecutor = new IntentExecutor(store);
        createBridge(view, store, intentExecutor);

        store.dispatch(
            paramProvenanceSlice.actions.paramChange({
                selector: { scope: [], param: "alpha" },
                value: { type: "value", value: 1 },
            })
        );

        await flushMicrotasks();

        expect(store.getState().provenance.past.length).toBe(0);
        expect(view.paramRuntime.getValue("alpha")).toBe(1);
    });
});

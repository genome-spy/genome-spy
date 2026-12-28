import { afterEach, describe, expect, it, vi } from "vitest";
import IntervalUrlSource from "./intervalUrlSource.js";
import { annotateSpecError } from "../../../utils/specError.js";
import { makeParamRuntimeProvider } from "../../flowTestUtils.js";
import { readoutForSource } from "../../columnar/tests/sourceFixtures.js";
import "../../formats/arrow.js";
import { makeReplacementDictionaryStream } from "../../formats/arrow.test.fixture.js";
import { readBinaryData } from "../../formats/readBinary.js";

/** @typedef {import("./singleAxisLazySource.js").WindowData} WindowData */
/** @extends {IntervalUrlSource<object, WindowData>} */
class TestSource extends IntervalUrlSource {
    /**
     * @param {"domain" | "window"} debounceMode
     * @param {{ modules: () => Promise<undefined>, handles: () => Promise<object>, loads: (interval: number[]) => void, dispose: (handle: object) => Promise<void> }} calls
     * @param {ReturnType<typeof createViewStub>} view
     */
    constructor(debounceMode, calls, view) {
        super(/** @type {any} */ (view), "x");
        this.params = {
            url: "data",
            windowSize: 20,
            debounce: 0,
            debounceMode,
        };
        this.setupUrlLoading({
            singleUrl: true,
            loadModules: calls.modules,
            createHandle: calls.handles,
            disposeHandle: calls.dispose,
        });
        this.calls = calls;
    }

    /**
     * @param {number[]} interval
     * @param {object[]} _handles
     * @param {AbortSignal} _signal
     * @returns {Promise<{interval: number[], data: WindowData}>}
     */
    async loadWindow(interval, _handles, _signal) {
        this.calls.loads(interval);
        return { interval, data: [/** @type {any[]} */ ([])] };
    }
}

function createCalls() {
    return {
        modules: vi.fn(async () => undefined),
        handles: vi.fn(async () => ({})),
        loads: vi.fn(),
        dispose: vi.fn(async (/** @type {object} */ _handle) => {}),
    };
}

function createViewStub() {
    /** @type {import("../../../types/viewContext.js").DataLoadingStatus[]} */
    const loadingStatuses = [];
    const genome = {
        totalSize: 100,
        continuousToDiscreteChromosomeIntervals: () =>
            /** @type {any[]} */ ([]),
    };
    return {
        loadingStatuses,
        ...makeParamRuntimeProvider(),
        getBaseUrl: () => "",
        getScaleResolution: () => ({
            getDomain: () => [0, 10],
            getScale: () => ({ genome: () => genome }),
        }),
        isVisible: () => true,
        context: {
            dataFlow: {
                loadingStatusRegistry: {
                    setSource: (
                        /** @type {any} */ _view,
                        /** @type {import("../../../types/viewContext.js").DataLoadingStatus} */ status
                    ) => loadingStatuses.push(status),
                },
            },
        },
    };
}

afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe("IntervalUrlSource", () => {
    it("publishes an Arrow window after the producer reuses its WASM memory", async () => {
        const source = new TestSource(
            "window",
            createCalls(),
            createViewStub()
        );
        const readout = readoutForSource(source);
        const ipc = makeReplacementDictionaryStream();
        const memory = new WebAssembly.Memory({ initial: 1 });
        const bytes = new Uint8Array(memory.buffer, 13, ipc.length);
        bytes.set(ipc);

        vi.spyOn(source, "loadWindow").mockImplementation(async (interval) => {
            const result = readBinaryData(bytes, { type: "arrow" });
            bytes.fill(0);
            return { interval, data: await result };
        });
        await source.requestWindow([0, 10]);

        const { blocks, metadata } = readout.snapshot.facets[0];
        expect(metadata.loadedDomain).toEqual([0, 10]);
        expect(blocks[0].file).toBeDefined();
        expect(blocks[0].file).toBe(blocks[1].file);
        expect(Array.from(readout.getData(), (row) => row.label)).toEqual([
            "b",
            null,
            "a",
            "a",
            "c",
        ]);
        source.dispose();
    });

    it("preserves a downstream declaration location in processing failures", async () => {
        const view = createViewStub();
        const report = vi.spyOn(
            view.context.dataFlow.loadingStatusRegistry,
            "setSource"
        );
        const location = { origin: "encoding", path: ["field"] };
        const error = annotateSpecError(new Error("missing field"), location);
        const consoleError = vi
            .spyOn(console, "error")
            .mockImplementation(() => {});
        class FailingPublicationSource extends TestSource {
            publishWindow() {
                throw error;
            }
        }
        const source = new FailingPublicationSource(
            "window",
            createCalls(),
            view
        );

        await source.requestWindow([0, 10]);
        expect(report).toHaveBeenLastCalledWith(
            source,
            "error",
            "missing field",
            "processing",
            location
        );
        expect(consoleError).toHaveBeenCalledExactlyOnceWith(
            expect.stringContaining('Specification: "encoding"'),
            error
        );
        source.dispose();
    });

    it("defers descriptor and handle work until a window is requested", async () => {
        vi.useFakeTimers();
        vi.stubGlobal("window", { setTimeout, clearTimeout });
        const calls = createCalls();
        const view = createViewStub();
        const source = new TestSource("window", calls, view);

        expect(calls.modules).not.toHaveBeenCalled();
        source.onDomainChanged([0, 10]);
        await vi.runAllTimersAsync();

        expect(calls.modules).toHaveBeenCalledOnce();
        expect(calls.handles).toHaveBeenCalledOnce();
        expect(calls.loads).toHaveBeenCalledWith([0, 20]);
        expect(view.loadingStatuses).toEqual(["loading", "complete"]);
        expect(source.isDataReadyForDomain({ x: [0, 10] })).toBe(true);
        source.dispose();
    });

    it.each(
        /** @type {const} */ ([
            ["domain", "success"],
            ["window", "error"],
        ])
    )(
        "discards superseded fixed windows before the next %s debounce (%s)",
        async (mode, outcome) => {
            vi.useFakeTimers();
            const view = createViewStub();
            const source = new TestSource(mode, createCalls(), view);
            const delay = 200;
            source.params.debounce = delay;
            const first = Promise.withResolvers();
            const load = vi
                .spyOn(source, "loadWindow")
                .mockReturnValueOnce(first.promise);
            const publish = vi.spyOn(source, "publishWindow");

            source.onDomainChanged([0, 10]);
            await vi.advanceTimersByTimeAsync(delay);
            const signal = load.mock.calls[0][2];

            source.onDomainChanged([5, 15]);
            await vi.advanceTimersByTimeAsync(delay);
            expect(load).toHaveBeenCalledOnce();
            expect(signal.aborted).toBe(false);
            source.onDomainChanged([25, 35]);
            expect(signal.aborted).toBe(true);

            if (outcome === "success") {
                first.resolve({ interval: [0, 20], data: [[{ id: "old" }]] });
            } else {
                first.reject(new Error("Old request failed"));
            }
            await vi.advanceTimersByTimeAsync(delay - 1);
            expect(publish).not.toHaveBeenCalled();
            expect(view.loadingStatuses).not.toContain("error");

            await vi.advanceTimersByTimeAsync(1);
            expect(publish).toHaveBeenCalledExactlyOnceWith(
                [[]],
                [20, 40],
                [{}]
            );
            source.dispose();
        }
    );

    it("recovers when returning to the last successful window after a read failure", async () => {
        vi.useFakeTimers();
        vi.spyOn(console, "error").mockImplementation(() => {});
        const view = createViewStub();
        const source = new TestSource("window", createCalls(), view);
        const first = [0, 10];

        source.onDomainChanged(first);
        await vi.runAllTimersAsync();
        expect(source.isDataReadyForDomain({ x: first })).toBe(true);

        vi.spyOn(source, "loadWindow").mockRejectedValueOnce(
            Error("read failed")
        );
        source.onDomainChanged([25, 35]);
        await vi.runAllTimersAsync();
        expect(view.loadingStatuses.at(-1)).toBe("error");

        source.onDomainChanged(first);
        await vi.runAllTimersAsync();
        expect(view.loadingStatuses.at(-1)).toBe("complete");
        expect(source.isDataReadyForDomain({ x: first })).toBe(true);
        source.dispose();
    });

    it("loads the in-bounds portion at either genome edge", async () => {
        vi.useFakeTimers();
        const calls = createCalls();
        const source = new TestSource("window", calls, createViewStub());

        source.onDomainChanged([-5, 5]);
        await vi.runAllTimersAsync();
        expect(calls.loads).toHaveBeenNthCalledWith(1, [0, 20]);
        expect(source.isViewportReady({ x: [-5, 5] })).toBe(true);
        expect(source.isViewportReady({ x: [-5, -1] })).toBe(false);
        expect(source.isViewportReady({ x: [15, 25] })).toBe(false);

        // The aligned window extends below zero, but all readable bases are loaded.
        source.onDomainChanged([-3, 10]);
        await vi.runAllTimersAsync();
        expect(calls.loads).toHaveBeenCalledOnce();

        source.onDomainChanged([95, 105]);
        await vi.runAllTimersAsync();
        expect(calls.loads).toHaveBeenNthCalledWith(2, [80, 100]);
        expect(source.isViewportReady({ x: [95, 105] })).toBe(true);

        source.onDomainChanged([-25, 5]);
        await vi.runAllTimersAsync();
        expect(calls.loads).toHaveBeenCalledTimes(2);
        source.dispose();
    });

    it("rejects multiple descriptors from a single-file source", async () => {
        const consoleError = vi
            .spyOn(console, "error")
            .mockImplementation(() => {});
        const calls = createCalls();
        const view = createViewStub();
        const source = new TestSource("domain", calls, view);
        source.params.url = /** @type {any} */ (["a", "b"]);

        await source.requestWindow([0, 10]);

        expect(view.loadingStatuses.at(-1)).toBe("error");
        expect(calls.modules).not.toHaveBeenCalled();
        expect(consoleError).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                message: expect.stringContaining(
                    "supports exactly one resolved URL"
                ),
            })
        );
        source.dispose();
    });

    it.each(/** @type {const} */ (["domain", "window"]))(
        "leaves a pending %s debounce inert after disposal",
        async (mode) => {
            vi.useFakeTimers();
            vi.stubGlobal("window", { setTimeout, clearTimeout });
            const calls = createCalls();
            const view = createViewStub();
            const source = new TestSource(mode, calls, view);

            source.onDomainChanged([0, 10]);
            source.dispose();
            expect(vi.getTimerCount()).toBe(0);
            await vi.runAllTimersAsync();

            expect(calls.modules).not.toHaveBeenCalled();
            expect(calls.handles).not.toHaveBeenCalled();
            expect(calls.loads).not.toHaveBeenCalled();
            expect(view.loadingStatuses).toEqual([]);
        }
    );

    it("waits for every handle to close even when one close fails", async () => {
        const calls = createCalls();
        const source = new TestSource("window", calls, createViewStub());
        const closing = Promise.withResolvers();
        const error = new Error("Cannot close first handle");
        calls.dispose
            .mockRejectedValueOnce(error)
            .mockImplementationOnce(() => closing.promise);
        await source.requestWindow([0, 10]);
        source.params.url = "other";
        await source.requestWindow([10, 20]);

        source.dispose();
        let settled = false;
        const cleanup = source.whenDisposed().finally(() => {
            settled = true;
        });
        const rejected = expect(cleanup).rejects.toBe(error);
        await vi.waitFor(() => expect(calls.dispose).toHaveBeenCalledTimes(2));
        expect(settled).toBe(false);

        closing.resolve(undefined);
        await rejected;
    });
});

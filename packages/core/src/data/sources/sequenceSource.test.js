import { describe, expect, test, vi } from "vitest";
import {
    captureSource,
    readoutForSource,
} from "../columnar/tests/sourceFixtures.js";
import { readDataSourceRows } from "../flowInit.js";
import SequenceSource from "./sequenceSource.js";
import { makeParamRuntimeProvider } from "../flowTestUtils.js";

describe("SequenceSource", () => {
    /** @param {import("../../spec/data.js").SequenceParams} sequence */
    function createSource(sequence) {
        const view = /** @type {any} */ (makeParamRuntimeProvider());
        return new SequenceSource({ sequence }, view);
    }

    test("uses the default field and stops before the upper bound", async () => {
        const source = createSource({ start: 0, stop: 3 });
        const collector = readoutForSource(source);
        await source.load();
        expect([...collector.getData()]).toEqual([
            { data: 0 },
            { data: 1 },
            { data: 2 },
        ]);
    });

    test("provides named fields to row-only consumers", async () => {
        const source = createSource({ start: 0, stop: 5, step: 2, as: "x" });
        expect(await readDataSourceRows(source)).toEqual([
            { x: 0 },
            { x: 2 },
            { x: 4 },
        ]);
    });

    test("accepts only the current worker result when a read is superseded", async () => {
        const source = createSource({ start: 0, stop: 3 });
        const publications = captureSource(source);
        const stale =
            /** @type {PromiseWithResolvers<Awaited<ReturnType<typeof source.workerLoad>>>} */ (
                Promise.withResolvers()
            );
        source.workerLoad = vi
            .fn()
            .mockReturnValueOnce(stale.promise)
            .mockResolvedValueOnce({ block: { length: 3, accept: () => 2 } });

        const superseded = source.load();
        await source.load();
        const accept = vi.fn(() => 1);
        stale.resolve({ block: { length: 3, accept } });
        await superseded;

        expect(accept).not.toHaveBeenCalled();
        expect(publications).toEqual([
            { status: "pending" },
            { status: "pending" },
            { status: "resident", id: 2 },
        ]);
    });

    test("reloads once with final values from a transaction", async () => {
        const view = /** @type {any} */ (makeParamRuntimeProvider());
        const setStart = view.paramRuntime.registerParam({
            name: "start",
            value: 0,
        });
        const setStop = view.paramRuntime.registerParam({
            name: "stop",
            value: 4,
        });
        const setStep = view.paramRuntime.registerParam({
            name: "step",
            value: 1,
        });
        const source = new SequenceSource(
            {
                sequence: {
                    start: { expr: "start" },
                    stop: { expr: "stop" },
                    step: { expr: "step" },
                },
            },
            view
        );
        const collector = readoutForSource(source);
        source.loadSynchronously();
        const load = vi.spyOn(source, "loadSynchronously");

        view.paramRuntime.runInTransaction(() => {
            setStart(2);
            setStop(9);
            setStep(3);
        });
        await view.paramRuntime.whenPropagated();

        expect(load).toHaveBeenCalledOnce();
        expect([...collector.getData()]).toEqual([
            { data: 2 },
            { data: 5 },
            { data: 8 },
        ]);
    });

    test("does not reload when the effective value is unchanged", () => {
        const view = /** @type {any} */ (makeParamRuntimeProvider());
        const setStop = view.paramRuntime.registerParam({
            name: "stop",
            value: 3.1,
        });
        const source = new SequenceSource(
            { sequence: { start: 0, stop: { expr: "floor(stop)" } } },
            view
        );
        const load = vi.spyOn(source, "loadSynchronously");

        setStop(3.2);

        expect(load).not.toHaveBeenCalled();
    });

    test.each([
        { missing: "start", sequence: { stop: 3 } },
        { missing: "stop", sequence: { start: 0 } },
    ])("reports a missing $missing", ({ sequence, missing }) => {
        // @ts-expect-error Missing required bound.
        expect(() => createSource(sequence)).toThrow(missing);
    });
});

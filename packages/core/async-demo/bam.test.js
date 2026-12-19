import { expect, test, onTestFinished } from "vitest";
import { packRows } from "../src/data/columnar/fromRows.js";
import { createHeadlessEngine } from "../src/genomeSpy/headlessBootstrap.js";
import { buffers, createBamGraph, locus } from "./bamGraph.js";
import { chooseRegion, createScheduler } from "./bamWindow.js";
import { bamSpec, bindOutputs, watchDemand } from "./bamView.js";

function fixture() {
    const { start, end } = locus;
    const block = packRows([
        {
            chrom: locus.chrom,
            start: start - 3,
            end: start + 7,
            cigar: "5M2D3M",
            mapq: 24,
            name: "crossing",
            strand: "+",
            isSecondary: false,
        },
        {
            chrom: locus.chrom,
            start: start + 1,
            end: start + 5,
            cigar: "4M",
            mapq: 50,
            name: "overlap",
            strand: "-",
            isSecondary: false,
        },
        {
            chrom: locus.chrom,
            start: end - 2,
            end: end + 10,
            cigar: "12M",
            mapq: 10,
            name: "right",
            strand: "+",
            isSecondary: false,
        },
    ]);
    return createBamGraph(block);
}

test("CIGAR gaps and spanning reads give exact depth after transfer and re-filtering", () => {
    const run = fixture();
    const first = run(0);
    const { reads, depth } = globalThis.structuredClone(first, {
        transfer: buffers(first),
    }).tables;
    const { start: s, end: e } = locus;
    expect(Array.from(depth.columns.start)).toEqual([
        s,
        s + 1,
        s + 2,
        s + 4,
        s + 5,
        e - 2,
    ]);
    expect(Array.from(depth.columns.end)).toEqual([
        s + 1,
        s + 2,
        s + 4,
        s + 5,
        s + 7,
        e,
    ]);
    expect(Array.from(depth.columns.coverage)).toEqual([1, 2, 1, 2, 1, 1]);
    expect(Array.from(reads.columns.start)).toEqual([s, s + 4, s + 1, e - 2]);
    expect(Array.from(reads.columns.end)).toEqual([s + 2, s + 7, s + 5, e]);
    expect(Array.from(reads.columns.lane)).toEqual([0, 0, 1, 0]);
    expect(reads.columns.name).toEqual([
        "crossing",
        "crossing",
        "overlap",
        "right",
    ]);
    expect(run(40).tables.reads.columns.name).toEqual(["overlap"]);
    expect(run(60).tables.depth.length).toBe(0);
    expect(run(0).tables).toEqual({ reads, depth });
});

test("observers see one complete depth and alignment publication, including empty results", async () => {
    const { view } = await createHeadlessEngine(bamSpec());
    onTestFinished(() => view.disposeSubtree());
    const { publish, setPending, fail } = bindOutputs(view);
    const run = fixture();
    const binding = view.context.columnarBinding;
    const [depth, reads] = ["depth", "reads"].map((name) =>
        binding.readout(view.getDescendants().find((v) => v.name === name))
    );
    /** @type {number[][]} */
    const observed = [];
    depth.observe(() =>
        observed.push([depth.getItemCount(), reads.getItemCount()])
    );
    publish(run(0).tables);
    expect(observed).toEqual([[6, 4]]);

    // Pan back before the worker replies. Wake waiters without a new display.
    const initial = binding.publicationRevision;
    /** @type {boolean[][]} */
    const outcomes = [];
    depth.observeOutcome(() =>
        outcomes.push([depth.isPublicationReady(), reads.isPublicationReady()])
    );
    for (const pending of [true, false]) {
        setPending(pending);
        view.paramRuntime.flushNow();
    }
    expect(outcomes).toEqual([
        [false, false],
        [true, true],
    ]);
    expect(binding.publicationRevision).toBe(initial);

    const broken = run(40).tables;
    broken.reads.length++;
    expect(() => publish(broken)).toThrow();

    setPending(true);
    const error = Error("Missing BAM index");
    fail(error);
    expect(depth.failure.error).toBe(error);
    expect(reads.completed).toBe(false);
    publish(run(60).tables);
    expect(observed).toEqual([
        [6, 4],
        [0, 0],
    ]);
});

test("grid windows cover chromosome boundaries and respect the slice and zoom limit", () => {
    const r = chooseRegion([96, 102], 10, [95, 130], []);
    expect(r).toEqual({ start: 95, end: 110, size: 10 });
    expect(chooseRegion([102, 106], 10, [95, 130], [r])).toBe(r);
    expect(chooseRegion([90, 94], 10, [95, 130], [r])).toBeUndefined();
    expect(chooseRegion([95, 106], 10, [95, 130], [r])).toBeUndefined();
});
test("a reversal ignores a stale failure and recomputes quality on the displayed interval", async () => {
    /** @type {number[][]} */
    const calls = [];
    /** @type {number[]} */
    const shown = [];
    const pending = Promise.withResolvers();
    const update = createScheduler({
        run: async ({ region, minMapq }) => {
            calls.push([region.start, minMapq]);
            if (region.start === 20) await pending.promise;
            return minMapq;
        },
        install: async (_, q) => {
            shown.push(q);
        },
        clear: () => shown.push(-1),
        status: () => {},
        fail: () => shown.push(-2),
        signal: new globalThis.AbortController().signal,
    });
    const limits = [0, 100];
    update([1, 4], 10, limits, 0);
    await new Promise((resolve) => globalThis.setTimeout(resolve, 0));
    update([21, 24], 10, limits, 0);
    update([1, 4], 10, limits, 10);
    update([1, 4], 10, limits, 20);
    pending.reject(Error("obsolete"));
    await new Promise((resolve) => globalThis.setTimeout(resolve, 0));
    expect(calls).toEqual([
        [0, 0],
        [20, 0],
        [0, 20],
    ]);
    expect(shown).toEqual([0, 20]);
    // Returning to the displayed filter makes in-flight work redundant.
    update([1, 4], 10, limits, 30);
    update([1, 4], 10, limits, 20);
    await new Promise((resolve) => globalThis.setTimeout(resolve, 0));
    expect(calls.at(-1)).toEqual([0, 30]);
    expect(shown).toEqual([0, 20]);
    update([0, 50], 10, limits, 20);
    expect(shown).toEqual([0, 20, -1]);
});

test("disabling a pending window debounce starts the latest demand immediately", async () => {
    /** @type {number[]} */
    const calls = [];
    const controller = new globalThis.AbortController();
    const update = createScheduler({
        signal: controller.signal,
        run: async ({ minMapq }) => {
            calls.push(minMapq);
        },
        install: async () => {},
        status: () => {},
        clear: () => {},
        fail: () => {},
    });
    update([4, 6], 10, [0, 100], 0, {}, 1000);
    expect(calls).toEqual([]);
    update([4, 6], 10, [0, 100], 20, {}, 0);
    expect(calls).toEqual([20]);
    controller.abort();
});

test("panning never pairs the new viewport with the previous reads", async () => {
    const spec = bamSpec();
    spec.params.push({ name: "left", expr: "domain('x')[0]" });
    if (!("vconcat" in spec) || !("mark" in spec.vconcat[0]))
        throw new Error("Expected depth and read tracks");
    spec.vconcat[0].transform = [{ type: "formula", expr: "left", as: "live" }];
    const { view } = await createHeadlessEngine(spec);
    onTestFinished(() => view.disposeSubtree());
    const depth = view.getDescendants().find((v) => v.name === "depth");
    const scale = depth.getScaleResolution("x");
    const readout = view.context.columnarBinding.readout(depth);
    const outputs = bindOutputs(view);
    outputs.publish(fixture()(0).tables);
    expect(readout.isPublicationReady()).toBe(true);
    const initial = scale.getDomain();
    onTestFinished(
        watchDemand(view.paramRuntime, scale, [], () =>
            outputs.setPending(scale.getDomain()[0] !== initial[0])
        )
    );
    /** @type {boolean[]} */
    const seen = [];
    readout.observeOutcome(() => seen.push(readout.isPublicationReady()));
    await scale.zoomTo(scale.toComplexDomain(initial.map((x) => x + 10000)));
    expect(seen).toEqual([false]);
    await scale.zoomTo(scale.toComplexDomain(initial));
    expect(seen).toEqual([false, true]);
    expect(readout.snapshot.readRow(0).live).toBe(initial[0]);
});

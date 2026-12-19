import { expect, onTestFinished, test, vi } from "vitest";
import {
    createHeadlessEngine,
    createHeadlessViewContext,
} from "../src/genomeSpy/headlessBootstrap.js";
import BamSource from "../src/data/sources/lazy/bamSource.js";
import "../src/data/sources/lazy/axisGenomeSource.js";
import {
    awaitSubtreeLazyReady,
    isSubtreeLazyReady,
} from "../src/view/dataReadiness.js";
import { buildRunner } from "../src/data/worker/region.js";
import { cigarRegion, delayRegion } from "./region.js";
import { handleBam, residentTable } from "./readerWorker.js";
import { placeRegion } from "./regionClient.js";
import {
    isLazyStringColumn,
    materializeStringBacking,
} from "../src/data/columnar/lazyStringColumn.js";
import { preparePileupPreview, projections } from "./bamPileupSpec.js";
import { packRegion } from "./pileupColumns.js";
import { createPileupOperator } from "./pileupOperator.js";
import pileup from "../../../examples/core/lazy-data/na12878-ont-pileup.json" with { type: "json" };

// Keep the source, loading lifecycle and read packing. Stub only file access.
// The long insertion survives even the coarsest width-dependent cutoff.
vi.mock("@gmod/bam", () => ({
    BamFile: class {
        indexToChr = [{ refName: "chr6" }];
        async getHeader() {}
        /** @param {string} chrom @param {number} start */
        async getRecordsForRange(chrom, start) {
            return [
                {
                    start,
                    end: start + 6,
                    CIGAR: "3M2I1M50I2M",
                    mq: 35,
                    strand: 1,
                    flags: 0,
                    byteArray: new Uint8Array(31),
                    b0: 0,
                    read_name_length: 2,
                    seqStart: 2,
                    seq_length: 58,
                    qual: new Uint8Array(58),
                    /** @returns {undefined} */
                    getTag: () => undefined,
                    isPaired: () => false,
                    isProperlyPaired: () => false,
                    isDuplicate: () => false,
                    isFailedQc: () => false,
                    isSecondary: () => false,
                    isSupplementary: () => false,
                },
            ];
        }
    },
}));

/** @param {"sync" | "delayed" | "worker" | "full"} [mode] */
async function setup(mode = "delayed") {
    /** @type {PromiseWithResolvers<void>[]} */
    const jobs = [];
    const report = vi.fn();
    function wait() {
        const job = Promise.withResolvers();
        jobs.push(job);
        return job.promise;
    }
    async function release() {
        const job = jobs.shift();
        job.resolve();
        await job.promise;
    }
    const context = createHeadlessViewContext();
    const spec = /** @type {import("../src/spec/root.js").RootSpec} */ (
        /** @type {unknown} */ (globalThis.structuredClone(pileup))
    );
    if (mode === "full")
        preparePileupPreview(
            /** @type {import("./bamPileupSpec.js").Track} */ (
                /** @type {unknown} */ (spec)
            )
        );
    const { view } = await createHeadlessEngine(spec, {
        context,
        onDataFlowBuilt() {
            const binding = context.columnarBinding;
            if (mode === "full") {
                // A readiness check can cache the depth dependencies before placement.
                const depth = binding.root
                    .getDescendants()
                    .find((v) => v.name === "depth");
                const before = Array.from(binding.sourceDependencies(depth));
                expect(before).toHaveLength(1);
            }
            if (mode === "worker" || mode === "full")
                placeRegion(
                    binding,
                    () => 0,
                    report,
                    vi.fn(),
                    mode === "full" ? "full" : "summary"
                );
            else if (mode === "delayed")
                delayRegion(binding, cigarRegion(binding), wait, report);
        },
    });
    onTestFinished(() => view.disposeSubtree());
    // Supply the width normally set by layout. A 2 bp insertion is visible.
    view.paramRuntime.setValue("width", 1000);
    const source = context.dataFlow.dataSources.find(
        (s) => s instanceof BamSource
    );
    const [depth, insertions, reads] = [
        "depth",
        "insertion-summary",
        "read-backbone",
    ].map((name) => view.getDescendants().find((v) => v.name === name));
    const scale = depth.getScaleResolution("x");
    const [coverage, events, blocks] = [depth, insertions, reads].map((v) =>
        context.columnarBinding.readout(v)
    );
    return {
        view,
        context,
        jobs,
        report,
        release,
        source,
        depth,
        scale,
        coverage,
        events,
        blocks,
        rows: () => [
            Array.from(coverage.getData(), (r) => [
                r.chrom,
                r.start,
                r.end,
                r.coverage,
            ]),
            Array.from(events.getData(), (r) => [
                r.chrom,
                r.cigarStart,
                r.count,
            ]),
        ],
    };
}

test("a resident BAM read stays private and cancellable until source acceptance", async () => {
    onTestFinished(() => {
        vi.unstubAllGlobals();
    });
    /** @param {Extract<import("./workerSession.js").Request, {type:"open"|"read"}>} request */
    async function send(request) {
        const reply = Promise.withResolvers();
        vi.stubGlobal("postMessage", reply.resolve);
        handleBam(request);
        // No raw block travels with the acknowledgement.
        expect(await reply.promise).toEqual({ type: "done", id: request.id });
    }
    await send({ type: "open", id: 1, url: "reads.bam", genomeHasChr: true });
    /** @param {number} id */
    const read = (id) =>
        send({
            type: "read",
            id,
            key: 1,
            resident: true,
            tags: [],
            intervals: [
                { chrom: "chr6", startPos: id * 100, endPos: id * 100 + 50 },
            ],
        });
    await read(2);
    handleBam({ type: "accept", id: 2 });
    const first = residentTable(2)[0].blocks[0];
    expect(isLazyStringColumn(first.columns.seq)).toBe(true);
    await read(3);
    handleBam({ type: "abort", id: 3 });
    expect(residentTable(2)[0].blocks[0]).toBe(first);
    expect(() => handleBam({ type: "accept", id: 3 })).toThrow(/candidate/);
    await read(4);
    handleBam({ type: "accept", id: 4 });
    expect(() => residentTable(2)).toThrow(/Unknown/);
    expect(residentTable(4)[0].blocks[0].columns.start[0]).toBe(400);
    // A skipped descriptor is a successful empty publication.
    handleBam({ type: "accept", id: 0 });
    expect(residentTable(0)[0].blocks[0].length).toBe(0);
});

/** @param {"worker" | "full"} mode
 * @param {typeof createPileupOperator} [create]
 */
function controlWorker(mode, create = createPileupOperator) {
    // Exercise both structured clone boundaries with a controlled reply time.
    /** @type {() => Promise<void>} */
    let reply;

    let installations = 0;
    let inputs = 0;

    /** @type {ReturnType<typeof buildRunner>} */
    let compute;
    /** @type {string[][] | undefined} */
    let fields;
    vi.stubGlobal(
        "Worker",
        class {
            /** @type {(event: {data:unknown})=>void} */
            onmessage;
            terminate() {}

            /** @param {Extract<import("./workerSession.js").Request, {type:"compute"}>} request */
            postMessage({ id, job }) {
                // Match the reader worker's cloneable strings for full placement.
                if (job.table && mode === "full")
                    for (const column of Object.values(
                        job.table[0].blocks[0].columns
                    ))
                        if (isLazyStringColumn(column))
                            materializeStringBacking(column);
                const { recipe, table, values, sides } =
                    globalThis.structuredClone(job);
                if (recipe) {
                    installations++;
                    fields = job.fields;
                    compute = buildRunner(recipe, create);
                }
                if (table) inputs++;
                const results = compute(table, values.entries(), sides);
                const { message, transfer } = packRegion(results, fields);
                const data = globalThis.structuredClone(message, {
                    transfer,
                });
                reply = async () => {
                    this.onmessage({
                        data: { id, type: "done", result: data },
                    });
                    // Let the session decode and publish before the next simulated event.
                    await new Promise((resolve) =>
                        globalThis.setTimeout(resolve, 0)
                    );
                };
            }
        }
    );
    onTestFinished(() => {
        vi.unstubAllGlobals();
    });

    return {
        reply: () => reply(),
        get inputs() {
            return inputs;
        },
        get installations() {
            return installations;
        },
    };
}

test.each(/** @type {const} */ (["worker", "full"]))(
    "%s reuses input for a cutoff and applies the latest MAPQ",
    async (mode) => {
        const worker = controlWorker(mode);
        const { reply } = worker;
        const sync = await setup("sync");
        const placed = await setup(mode);
        if (mode === "full") {
            // The soft-clip branch brings its chromosome lookup into the batch.
            expect(
                Array.from(
                    placed.context.columnarBinding.sourceDependencies(
                        placed.depth
                    )
                )
            ).toHaveLength(2);
        }
        for (const { source, scale } of [sync, placed])
            await source.requestInterval(scale.getDomain());
        await reply();
        expect(placed.rows()).toEqual(sync.rows());

        const error = Error("host observer");
        const unsubscribe = placed.events.observe(() => {
            throw error;
        });
        placed.view.paramRuntime.setValue("width", 100);
        await reply();
        unsubscribe();
        expect(placed.report).toHaveBeenCalledWith(error);
        expect(placed.events.getItemCount()).toBe(1);
        expect(worker.inputs).toBe(1);

        placed.view.paramRuntime.setValue("minMapq", 55);
        expect(placed.events.getItemCount()).toBe(1);
        await reply();
        expect(placed.rows()).toEqual([[], []]);
        expect(placed.events.isPublicationReady()).toBe(true);
        expect(worker.installations).toBe(1);
        // Only the narrower region needs a new host selection on MAPQ changes.
        expect(worker.inputs).toBe(mode === "full" ? 1 : 2);
        expect(placed.blocks.getItemCount()).toBe(0);
    }
);

test("native lazy readiness waits for the CIGAR batch while the read layer updates independently", async () => {
    const sync = await setup("sync");
    const placed = await setup();
    const { context, depth, source, scale, coverage, events } = placed;
    const a = scale.getDomain();
    const b = a.map((x) => x + 10000);
    const ready = () => isSubtreeLazyReady(depth, undefined);
    expect(ready()).toBe(false);
    expect(placed.jobs).toHaveLength(0);
    await sync.source.requestInterval(a);
    await source.requestInterval(a);
    expect(placed.blocks.getItemCount()).toBeGreaterThan(0);
    expect(coverage.completed).toBe(false);
    expect(ready()).toBe(false);
    const finished = vi.fn();
    const settled = awaitSubtreeLazyReady(context, depth, undefined).then(
        finished
    );
    await Promise.resolve();
    expect(finished).not.toHaveBeenCalled();
    const seen = vi.fn(() => events.getItemCount());
    coverage.observe(seen);
    await placed.release();
    await settled;
    expect(placed.rows()).toEqual(sync.rows());
    expect(seen).toHaveReturnedWith(2);

    // Reversing while the previous window is still installed needs no job.
    const before = coverage.snapshot;
    const beforeEvents = events.snapshot;
    await scale.zoomTo(scale.toComplexDomain(b));
    expect(ready()).toBe(false);
    expect(coverage.snapshot).toBe(before);
    await scale.zoomTo(scale.toComplexDomain(a));
    expect(ready()).toBe(true);
    expect(placed.jobs).toHaveLength(0);

    // Keep the installed pair through A → B → A. A late B cannot replace it.
    await scale.zoomTo(scale.toComplexDomain(b));
    await source.requestInterval(b);
    expect(coverage.snapshot).toBe(before);
    expect(events.snapshot).toBe(beforeEvents);
    expect(coverage.isPublicationReady()).toBe(false);
    expect(events.isPublicationReady()).toBe(false);
    expect(ready()).toBe(false);

    await scale.zoomTo(scale.toComplexDomain(a));
    await source.requestInterval(a);
    const caughtUp = vi.fn();
    const current = awaitSubtreeLazyReady(context, depth, undefined).then(
        caughtUp
    );
    await placed.release();
    expect(caughtUp).not.toHaveBeenCalled();
    expect(seen).toHaveBeenCalledTimes(1);
    expect(coverage.snapshot).toBe(before);
    expect(events.snapshot).toBe(beforeEvents);
    await placed.release();
    await current;
    expect(ready()).toBe(true);
    expect(placed.rows()).toEqual(sync.rows());
    expect(placed.report).not.toHaveBeenCalled();
});

test("zoom-dependent parameters use their captured values on a retained input", async () => {
    const { view, source, scale, events, release } = await setup();
    await source.requestInterval(scale.getDomain());
    await release();
    expect(events.getItemCount()).toBe(2);

    // Advance the narrow layout even though the user has already widened it again.
    view.paramRuntime.setValue("width", 100);
    view.paramRuntime.setValue("width", 1000);
    expect(events.isPublicationReady()).toBe(false);
    await release();
    expect(events.getItemCount()).toBe(1);
    expect(events.isPublicationReady()).toBe(false);
    await release();
    expect(events.getItemCount()).toBe(2);
    expect(events.isPublicationReady()).toBe(true);
});

test("summary failure leaves the read layer live and a successful empty batch recovers", async () => {
    const placed = await setup();
    const { view, source, scale, events, coverage, blocks } = placed;
    await source.requestInterval(scale.getDomain());
    const error = Error("Delayed summary failed");
    const job = placed.jobs.shift();
    job.reject(error);
    await expect(job.promise).rejects.toBe(error);
    expect(events.failure.error).toBe(error);
    expect(coverage.failure.error).toBe(error);
    expect(blocks.isPublicationReady()).toBe(true);
    expect(placed.report).toHaveBeenCalledExactlyOnceWith(error);
    view.paramRuntime.setValue("minMapq", 55);
    expect(blocks.getItemCount()).toBe(0);
    await placed.release();
    expect(placed.rows()).toEqual([[], []]);
    expect(isSubtreeLazyReady(placed.depth, undefined)).toBe(true);
});

test("the transferred pileup matches the authored read and summary layers", async () => {
    // Use the same read name twice. Backbone merging needs alignment IDs,
    // while host picking allocates its own IDs after the transfer.
    const start = 32586600;
    const read = {
        chrom: "chr6",
        start,
        end: start + 8,
        name: "duplicate",
        mapq: 50,
        strand: "+",
        isSecondary: false,
        isSupplementary: false,
        tag_HP: 2,
        tag_PS: 0,
        tag_NM: 4,
        cigar: "2S3M2I2M1D2M",
        seq: "TTAACGGACTT",
        qual: [30, 30, 30, 10, 30, 30, 30, 30, 30, 30, 30],
        md: "1C3^A2",
    };
    const rows = [
        read,
        { ...read, start: start + 8, end: start + 16, strand: "-", tag_HP: 1 },
    ];
    const params = {
        minBaseQuality: 0,
        minIndelLength: 1,
        showReadMismatches: true,
        showMismatchSummary: true,
    };
    // Pin width-dependent inputs so the reference has the same semantics
    // without depending on headless layout dimensions.
    const spec = globalThis.structuredClone(pileup);
    for (const p of spec.params)
        if (Object.hasOwn(params, p.name)) {
            delete p.expr;
            p.value = Reflect.get(params, p.name);
        }
    const original = await createHeadlessEngine(
        /** @type {import("../src/spec/root.js").RootSpec} */ (
            /** @type {unknown} */ (
                globalThis.structuredClone({ ...spec, data: { values: rows } })
            )
        )
    );
    onTestFinished(() => original.view.disposeSubtree());
    const worker = controlWorker("full");
    const context = createHeadlessViewContext();
    preparePileupPreview(
        /** @type {import("./bamPileupSpec.js").Track} */ (
            /** @type {unknown} */ (spec)
        )
    );
    const host = await createHeadlessEngine(
        /** @type {import("../src/spec/root.js").RootSpec} */ (
            /** @type {unknown} */ ({ ...spec, data: { values: rows } })
        ),
        {
            context,
            onDataFlowBuilt() {
                placeRegion(
                    context.columnarBinding,
                    () => 0,
                    (error) => {
                        throw error;
                    },
                    vi.fn(),
                    "full"
                );
            },
        }
    );
    onTestFinished(() => host.view.disposeSubtree());

    /** @param {typeof host} engine @param {string} name */
    function find(engine, name) {
        return engine.view.getDescendants().find((v) => v.name === name);
    }
    // Finish the initial batch before changing the read layer's local parameter.
    await worker.reply();
    for (const engine of [original, host]) {
        find(engine, "read-alignments").paramRuntime.setValue(
            "showSoftClippedBases",
            true
        );
    }

    /** @param {typeof host} engine @param {string} name */
    function data(engine, name) {
        const view = find(engine, name);
        const unit = view.getDescendants().find((v) => v.getDataReadout());
        return Array.from(unit.getDataReadout().getData());
    }
    for (const threshold of [0, 20]) {
        for (const engine of [original, host]) {
            if (threshold)
                engine.view.paramRuntime.setValue("minBaseQuality", threshold);
            engine.view.paramRuntime.flushNow();
        }
        await worker.reply();
        for (const [name, fields] of projections) {
            const reference = data(original, name);
            const actual = data(host, name);
            expect(actual.length, name).toBe(reference.length);
            for (const [i, row] of actual.entries())
                for (const field of fields) {
                    const expected =
                        field === "preview" ? "GG" : reference[i][field];
                    expect(row[field], name + "." + field).toBe(expected);
                }
        }
        expect(data(host, "mismatches")).toHaveLength(threshold ? 0 : 2);
        expect(data(host, "soft-clip-cells")).toHaveLength(4);
        expect(data(host, "deletions")).toHaveLength(2);
    }
    host.view.paramRuntime.setValue("minIndelLength", 5);
    await worker.reply();
    expect(data(host, "read-backbone")).toHaveLength(2);
    expect(data(host, "deletions")).toHaveLength(0);
    expect(data(host, "insertions")).toHaveLength(0);
    host.view.paramRuntime.setValue("minMapq", 55);
    await worker.reply();
    for (const name of projections.keys())
        expect(data(host, name), name).toHaveLength(0);
});

test("a failed depth projection leaves other packed pileup outputs readable", async () => {
    const worker = controlWorker("full", (spec) => {
        const operator = createPileupOperator(spec);
        if (spec.type !== "coverage") return operator;
        return {
            ...operator,
            run() {
                throw Error("Coverage failed");
            },
        };
    });
    const { source, scale, coverage, events, blocks, report } =
        await setup("full");
    await source.requestInterval(scale.getDomain());
    await worker.reply();
    expect(coverage.failure.error).toMatchObject({
        message: expect.stringMatching(/Coverage failed/),
    });
    expect(report).toHaveBeenCalledOnce();
    expect(events.getItemCount()).toBe(2);
    expect(blocks.getItemCount()).toBe(1);
});

import { expect, onTestFinished, test, vi } from "vitest";
import { createHeadlessEngine } from "../src/genomeSpy/headlessBootstrap.js";
import { packRows } from "../src/data/columnar/fromRows.js";
import { registerWorkerBam } from "./workerBamSource.js";

/** @typedef {import("./workerBamSource.js").Request} Request */
/** @typedef {import("./workerBamSource.js").Reply} Reply */

// Control the worker replies while running native descriptor resolution,
// coverage and readout publication from an unmodified BAM declaration.
async function setup() {
    onTestFinished(registerWorkerBam());
    const { view } = await createHeadlessEngine({
        assembly: "hg38",
        data: {
            lazy: {
                type: "bam",
                url: "reads.bam",
                indexUrl: "index.bai",
                tags: ["HP"],
            },
        },
        transform: [{ type: "project", fields: ["chrom", "start", "tag_HP"] }],
        mark: "point",
        encoding: {
            x: {
                chrom: "chrom",
                pos: "start",
                type: "locus",
                scale: { domain: [90, 150] },
            },
        },
    });
    onTestFinished(() => {
        if (!view.isDisposed) view.disposeSubtree();
    });
    const source =
        /** @type {import("./workerBamSource.js").WorkerBamSource} */ (
            view.getDataSource()
        );
    /** @type {Request[]} */
    const sent = [];
    const terminate = vi.fn();
    /** @type {(data:Reply)=>void} */
    let reply;
    vi.stubGlobal("document", { baseURI: "https://example.org/data/" });
    vi.stubGlobal(
        "Worker",
        class {
            /** @type {(event:{data:Reply})=>void} */
            onmessage;
            constructor() {
                reply = (data) => this.onmessage({ data });
            }
            /** @param {Request} request */
            postMessage(request) {
                sent.push(request);
            }
            terminate = terminate;
        }
    );
    onTestFinished(() => {
        vi.unstubAllGlobals();
    });
    /** @param {Request["type"]} type */
    async function next(type) {
        await vi.waitFor(() => expect(sent.length).toBeGreaterThan(0), {
            interval: 1,
        });
        const request = sent.shift();
        expect(request.type).toBe(type);
        return request;
    }
    return {
        source,
        view,
        terminate,
        next,
        reply: (/** @type {Reply} */ data) => reply(data),
    };
}

test("a superseded read cannot replace the accepted BAM window or report a late error", async () => {
    const { source, view, next, reply } = await setup();
    const a = [90, 150];
    const first = source.requestInterval(a);
    const open = await next("open");
    expect(open).toMatchObject({
        url: "https://example.org/data/reads.bam",
        indexUrl: "https://example.org/data/index.bai",
    });
    reply({ type: "done", id: open.id });
    const read = await next("read");
    expect(read).toMatchObject({
        key: open.id,
        fields: expect.arrayContaining(["tag_HP"]),
        tags: [["tag_HP", "HP"]],
    });
    const block = packRows([{ chrom: "chr1", start: 100, tag_HP: 2 }]);
    reply({ type: "done", id: read.id, block });
    await first;
    const readout = view.getDataReadout();
    expect(Array.from(readout.getData())).toMatchObject([
        { start: 100, tag_HP: 2 },
    ]);

    const b = source.requestInterval([250, 350]);
    const old = await next("read");
    const replacement = source.requestInterval(a);
    expect((await next("abort")).id).toBe(old.id);
    const current = await next("read");
    await b;
    expect(source.publicationCoverage).toEqual(a);
    reply({ type: "done", id: current.id, block: packRows([]) });
    await replacement;
    reply({ type: "failed", id: old.id, error: Error("late") });
    expect(source.isDataReady()).toBe(true);
    expect(readout.getItemCount()).toBe(0);
});

test("disposal closes the reader even when a shared header never arrives", async () => {
    const { source, view, next, terminate } = await setup();
    const loading = source.requestInterval([90, 150]);
    await next("open");
    view.disposeSubtree();
    await Promise.all([loading, source.whenDisposed()]);
    expect(terminate).toHaveBeenCalledOnce();
});

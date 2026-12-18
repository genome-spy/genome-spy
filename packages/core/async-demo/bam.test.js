import { expect, test, onTestFinished } from "vitest";
import { packRows } from "../src/data/columnar/fromRows.js";
import { createHeadlessEngine } from "../src/genomeSpy/headlessBootstrap.js";
import { buffers, createBamGraph, locus } from "./bamGraph.js";
import { bamSpec, bindOutputs } from "./bamView.js";

function fixture() {
    const { start, end } = locus;
    const block = packRows([
        {
            start: start - 3,
            end: start + 7,
            cigar: "5M2D3M",
            mapq: 24,
            name: "crossing",
            strand: "+",
            isSecondary: false,
        },
        {
            start: start + 1,
            end: start + 5,
            cigar: "4M",
            mapq: 50,
            name: "overlap",
            strand: "-",
            isSecondary: false,
        },
        {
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
    const publish = bindOutputs(view);
    const run = fixture();
    const [depth, reads] = ["depth", "reads"].map((name) =>
        view
            .getDescendants()
            .find((v) => v.name === name)
            .getDataReadout()
    );
    /** @type {number[][]} */
    const observed = [];
    depth.observe(() =>
        observed.push([depth.getItemCount(), reads.getItemCount()])
    );
    publish(run(0).tables);
    expect(observed).toEqual([[6, 4]]);
    const broken = run(40).tables;
    broken.reads.length++;
    expect(() => publish(broken)).toThrow();
    publish(run(60).tables);
    expect(observed).toEqual([
        [6, 4],
        [0, 0],
    ]);
});

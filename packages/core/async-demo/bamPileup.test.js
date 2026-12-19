import { test, expect, onTestFinished } from "vitest";
import { createHeadlessEngine } from "../src/genomeSpy/headlessBootstrap.js";
import { packRows } from "../src/data/columnar/fromRows.js";
import { createPileupGraph } from "./bamPileupGraph.js";
import { bindOutputs } from "./bamView.js";
import { projections, recipe } from "./bamPileupSpec.js";
import { buffers } from "./bamGraph.js";
import pileup from "../../../examples/core/lazy-data/na12878-ont-pileup.json" with { type: "json" };
import "../src/data/sources/lazy/axisGenomeSource.js";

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
        includeSecondary: false,
        includeSupplementary: true,
        showSoftClippedBases: true,
        readNameFilter: "",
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
            /** @type {unknown} */ ({ ...spec, data: { values: rows } })
        )
    );
    onTestFinished(() => original.view.disposeSubtree());
    const host = await createHeadlessEngine(
        globalThis.structuredClone(recipe.host)
    );
    onTestFinished(() => host.view.disposeSubtree());

    /** @param {typeof host} engine @param {string} name */
    function find(engine, name) {
        return engine.view.getDescendants().find((v) => v.name === name);
    }
    const ref = find(original, "read-alignments").paramRuntime;
    ref.setValue("showSoftClippedBases", true);
    const compute = createPileupGraph(packRows(rows), [
        { name: "chr6", size: 170805979 },
    ]);
    const { publish } = bindOutputs(host.view, Array.from(projections.keys()));

    /** @param {typeof host} engine @param {string} name */
    function data(engine, name) {
        const view = find(engine, name);
        const unit = view.getDescendants().find((v) => v.getDataReadout());
        return Array.from(unit.getDataReadout().getData());
    }
    for (const threshold of [0, 20]) {
        if (threshold)
            original.view.paramRuntime.setValue("minBaseQuality", threshold);
        original.view.paramRuntime.flushNow();
        const result = compute(0, { ...params, minBaseQuality: threshold });
        publish(
            globalThis.structuredClone(result, { transfer: buffers(result) })
                .tables
        );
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
    const zoomed = compute(0, {
        ...params,
        minIndelLength: 5,
        showReadMismatches: false,
        showMismatchSummary: false,
    });
    publish(zoomed.tables);
    expect(data(host, "read-backbone")).toHaveLength(2);
    expect(data(host, "deletions")).toHaveLength(0);
    expect(data(host, "insertions")).toHaveLength(0);
    expect(data(host, "mismatch-summary")).toHaveLength(0);
    expect(data(host, "depth").length).toBeGreaterThan(0);

    const empty = createPileupGraph(packRows([]), [
        { name: "chr6", size: 170805979 },
    ]);
    publish(empty(0, params).tables);
    for (const name of projections.keys())
        expect(data(host, name), name).toHaveLength(0);
});

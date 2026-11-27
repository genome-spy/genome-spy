import { expect, test } from "vitest";
import { snapshot } from "../collector.js";
import { packRows } from "../fromRows.js";
import { createCategoricalCoverage } from "./categoricalCoverage.js";

/**
 * @param {ReturnType<typeof createCategoricalCoverage>} coverage
 * @param {import("../block.js").Block[]} blocks
 */
function readCoverage(coverage, blocks) {
    const output = snapshot(coverage.run([{ key: null, blocks }], {}, {}), 1);
    return Array.from({ length: output.rowCount }, (_, i) => output.readRow(i));
}

test("coalesces spans across blocks and preserves the order of active categories", () => {
    const coverage = createCategoricalCoverage({
        start: "start",
        end: "end",
        category: "category",
    });
    const first = packRows([
        { start: 0, end: 2, category: "A" },
        { start: 0, end: 4, category: "B" },
    ]);
    const second = packRows([
        { start: 2, end: 4, category: "A" },
        { start: 4, end: 8, category: "C" },
        { start: 4, end: 6, category: "B" },
        { start: 6, end: 8, category: "A" },
    ]);

    expect(readCoverage(coverage, [first, second])).toEqual([
        { start: 0, end: 4, category: "A", count: 1, total: 2 },
        { start: 0, end: 4, category: "B", count: 1, total: 2 },
        { start: 4, end: 6, category: "B", count: 1, total: 2 },
        { start: 4, end: 6, category: "C", count: 1, total: 2 },
        { start: 6, end: 8, category: "C", count: 1, total: 2 },
        { start: 6, end: 8, category: "A", count: 1, total: 2 },
    ]);
});

test("keeps primitive category identity and restarts the sweep for each chromosome", () => {
    const coverage = createCategoricalCoverage({
        start: "start",
        end: "end",
        category: "category",
        chrom: "chrom",
    });
    const input = packRows([
        { chrom: "chr1", start: 1, end: 3, category: -0 },
        { chrom: "chr1", start: 1, end: 3, category: "0" },
        { chrom: "chr1", start: 1, end: 3, category: false },
        { chrom: "chr1", start: 2, end: 3, category: 0 },
        { chrom: "chr2", start: 1, end: 2, category: false },
        { chrom: "chr2", start: 1, end: 2, category: 0 },
    ]);

    expect(readCoverage(coverage, [input])).toEqual([
        { chrom: "chr1", start: 1, end: 2, category: 0, count: 1, total: 3 },
        { chrom: "chr1", start: 1, end: 2, category: "0", count: 1, total: 3 },
        {
            chrom: "chr1",
            start: 1,
            end: 2,
            category: false,
            count: 1,
            total: 3,
        },
        { chrom: "chr1", start: 2, end: 3, category: 0, count: 2, total: 4 },
        { chrom: "chr1", start: 2, end: 3, category: "0", count: 1, total: 4 },
        {
            chrom: "chr1",
            start: 2,
            end: 3,
            category: false,
            count: 1,
            total: 4,
        },
        {
            chrom: "chr2",
            start: 1,
            end: 2,
            category: false,
            count: 1,
            total: 2,
        },
        { chrom: "chr2", start: 1, end: 2, category: 0, count: 1, total: 2 },
    ]);
});

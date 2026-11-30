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

/** @type {import("../../../spec/transform.js").CategoricalCoverageParams} */
const params = {
    type: "categoricalCoverage",
    chrom: "chrom",
    start: "start",
    end: "end",
    category: "state",
};

test("coalesces equal count vectors and leaves uncalled gaps", () => {
    /** @type {[number, number, string | null][]} */
    const segments = [
        [0, 4, "active"],
        [0, 4, "quiescent"],
        // Both states end and restart at the same coordinate.
        [4, 6, "quiescent"],
        [4, 6, "active"],
        [6, 8, "active"],
        [6, 8, "active"],
        [8, 9, null],
        [9, 10, "active"],
    ];
    const rows = segments.map(([start, end, state]) => ({
        chrom: "chr1",
        start,
        end,
        state,
    }));
    expect(
        readCoverage(createCategoricalCoverage(params), [packRows(rows)])
    ).toEqual([
        {
            chrom: "chr1",
            start: 0,
            end: 6,
            category: "active",
            count: 1,
            total: 2,
        },
        {
            chrom: "chr1",
            start: 0,
            end: 6,
            category: "quiescent",
            count: 1,
            total: 2,
        },
        {
            chrom: "chr1",
            start: 6,
            end: 8,
            category: "active",
            count: 2,
            total: 2,
        },
        {
            chrom: "chr1",
            start: 9,
            end: 10,
            category: "active",
            count: 1,
            total: 1,
        },
    ]);
});

test("agrees with per-base counts for overlapping subsets of intervals", () => {
    const categories = [0, false, "quiescent"];
    const candidates = [
        { from: 0, to: 2, call: 0 },
        { from: 0, to: 4, call: false },
        { from: 1, to: 4, call: null },
        { from: 1, to: 3, call: "quiescent" },
        { from: 2, to: 4, call: 0 },
        { from: 3, to: 6, call: "quiescent" },
        { from: 4, to: 5, call: false },
    ].map((row) => ({ ...row, contig: "chr1" }));
    const coverage = createCategoricalCoverage({
        ...params,
        chrom: "contig",
        start: "from",
        end: "to",
        category: "call",
    });

    for (let mask = 0; mask < 1 << candidates.length; mask++) {
        const rows = candidates.filter((_, i) => mask & (1 << i));
        const spans =
            /** @type {{from: number, to: number, category: string | number | boolean, count: number, total: number}[]} */ (
                readCoverage(coverage, [packRows(rows)])
            );

        const expected = Array.from({ length: 6 }, (_, pos) => {
            const active = rows.filter(
                (row) => row.from <= pos && pos < row.to && row.call !== null
            );
            return categories.flatMap((category) => {
                const count = active.filter(
                    (row) => row.call === category
                ).length;
                return count ? [{ category, count, total: active.length }] : [];
            });
        });
        const actual = Array.from({ length: 6 }, (_, pos) =>
            spans
                .filter((span) => span.from <= pos && pos < span.to)
                .sort(
                    (a, b) =>
                        categories.indexOf(a.category) -
                        categories.indexOf(b.category)
                )
                .map(({ category, count, total }) => ({
                    category,
                    count,
                    total,
                }))
        );
        expect(actual).toEqual(expected);
    }
});

test("accepts linear intervals without a chromosome field", () => {
    const transform = createCategoricalCoverage({
        start: "from",
        end: "to",
        category: "state",
    });
    expect(
        readCoverage(transform, [
            packRows([{ from: 2, to: 5, state: "active" }]),
        ])
    ).toEqual([{ from: 2, to: 5, category: "active", count: 1, total: 1 }]);
});

test("uses the configured coordinate and category output names", () => {
    const transform = createCategoricalCoverage({
        ...params,
        asChrom: "contig",
        asStart: "from",
        asEnd: "to",
        as: ["label", "observed", "called"],
    });
    const rows = [{ chrom: "chr1", start: 2, end: 5, state: "active" }];
    expect(readCoverage(transform, [packRows(rows)])).toEqual([
        {
            contig: "chr1",
            from: 2,
            to: 5,
            label: "active",
            observed: 1,
            called: 1,
        },
    ]);
});

test.each([
    { as: ["label", "count"] },
    { as: ["label", "count", "count"] },
    { as: ["label", "count", ""] },
    { as: ["label", "count", "__uniqueId"] },
    { asStart: "count", as: ["label", "count", "total"] },
])("rejects invalid output names $as", ({ as, asStart }) => {
    expect(() =>
        createCategoricalCoverage({
            ...params,
            asStart,
            as: /** @type {any} */ (as),
        })
    ).toThrow("distinct output field names");
});

test.each([
    { updates: [{ start: 4, end: 4 }], error: "valid half-open intervals" },
    { updates: [{ end: Infinity }], error: "valid half-open intervals" },
    { updates: [{ chrom: null }], error: "valid half-open intervals" },
    { updates: [{ state: {} }], error: "Invalid categoricalCoverage category" },
    {
        updates: [{ state: NaN }],
        error: "Invalid categoricalCoverage category",
    },
    { updates: [{ start: 2 }, { start: 1 }], error: "start-sorted" },
    {
        updates: [{ chrom: "chr1" }, { chrom: "chr2" }, { chrom: "chr1" }],
        error: "contiguous chromosomes",
    },
])("rejects invalid input requiring $error", ({ updates, error }) => {
    const rows = updates.map((row) => ({
        chrom: "chr1",
        start: 0,
        end: 3,
        state: "active",
        ...row,
    }));
    expect(() =>
        readCoverage(createCategoricalCoverage(params), [packRows(rows)])
    ).toThrow(error);
});

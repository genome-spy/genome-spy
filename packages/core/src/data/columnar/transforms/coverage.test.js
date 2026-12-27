import { describe, expect, onTestFinished, test, vi } from "vitest";
import { workerFixture } from "../tests/sourceFixtures.js";
import { createCoverage } from "./coverage.js";
import { getDenseFlatColumn, getDictionaryColumn } from "../fields.js";
import { packRows } from "../fromRows.js";
import { readRows, runRows } from "../tests/fixtures.js";
import { createHeadlessEngine } from "../../../genomeSpy/headlessBootstrap.js";
import UnitView from "../../../view/unitView.js";
import { UNIQUE_ID_KEY } from "../kernels/identifierAllocator.js";

/**
 * @typedef {import("../../../spec/transform.js").CoverageParams} CoverageParams
 */

/**
 * @param {CoverageParams} params
 * @param {Record<string, unknown>[]} data
 */
function transform(params, data) {
    return runRows(createCoverage(params), data);
}

/**
 *
 * @param {[number, number][]} reads Start, end
 * @param {[number, number, number][]} coverageSegments Start, end, coverage
 */
function testSimpleCoverage(reads, coverageSegments) {
    /** @type {CoverageParams} */
    const coverageConfig = {
        type: "coverage",
        start: "start",
        end: "end",
    };
    expect(
        transform(
            coverageConfig,
            reads.map((d) => ({
                start: d[0],
                end: d[1],
            }))
        )
    ).toEqual(
        coverageSegments.map((d) => ({
            start: d[0],
            end: d[1],
            coverage: d[2],
        }))
    );
}

/**
 *
 * @param {[number, number, number][]} reads Start, end, weight
 * @param {[number, number, number][]} coverageSegments Start, end, coverage
 */
function testWeightedCoverage(reads, coverageSegments) {
    /** @type {CoverageParams} */
    const coverageConfig = {
        type: "coverage",
        start: "start",
        end: "end",
        weight: "weight",
    };
    expect(
        transform(
            coverageConfig,
            reads.map((d) => ({
                start: d[0],
                end: d[1],
                weight: d[2],
            }))
        )
    ).toEqual(
        coverageSegments.map((d) => ({
            start: d[0],
            end: d[1],
            coverage: d[2],
        }))
    );
}

describe("Coverage transform", () => {
    test("Typical case", () =>
        testSimpleCoverage(
            [
                [0, 4],
                [1, 3],
                [2, 6],
                [4, 8],
                [8, 10],
                [11, 14],
                [11, 13],
                [11, 12],
                [15, 18],
                [16, 18],
                [17, 18],
            ],
            [
                [0, 1, 1],
                [1, 2, 2],
                [2, 3, 3],
                [3, 6, 2],
                [6, 10, 1],
                [11, 12, 3],
                [12, 13, 2],
                [13, 14, 1],
                [15, 16, 1],
                [16, 17, 2],
                [17, 18, 3],
            ]
        ));

    test("Multiple identical overlapping segments", () =>
        testSimpleCoverage(
            [
                [1, 2],
                [3, 4],
                [3, 4],
                [5, 6],
                [5, 6],
                [5, 6],
            ],
            [
                [1, 2, 1],
                [3, 4, 2],
                [5, 6, 3],
            ]
        ));

    test("Adjacent segments with equal coverage are merged", () =>
        testSimpleCoverage(
            [
                [1, 2],
                [2, 3],
                [3, 4],
                [5, 6],
                [6, 7],
                [7, 8],
            ],
            [
                [1, 4, 1],
                [5, 8, 1],
            ]
        ));

    test("a second chromosome preserves all earlier spans across blocks", () => {
        const blocks = [
            packRows([
                { chrom: "chr1", start: 0, end: 3 },
                { chrom: "chr1", start: 1, end: 2 },
            ]),
            packRows([
                { chrom: "chr2", start: 0, end: 1 },
                { chrom: "chr3", start: 1, end: 3 },
            ]),
        ];

        const coverageSegments = [
            { chrom: "chr1", start: 0, end: 1, coverage: 1 },
            { chrom: "chr1", start: 1, end: 2, coverage: 2 },
            { chrom: "chr1", start: 2, end: 3, coverage: 1 },
            { chrom: "chr2", start: 0, end: 1, coverage: 1 },
            { chrom: "chr3", start: 1, end: 3, coverage: 1 },
        ];

        /** @type {CoverageParams} */
        const coverageConfig = {
            type: "coverage",
            chrom: "chrom",
            start: "start",
            end: "end",
        };

        const result = createCoverage(coverageConfig).run(
            [{ key: null, blocks }],
            {},
            {}
        );
        const [block] = result[0].blocks;
        for (const [name, column] of Object.entries(block.columns)) {
            expect(getDenseFlatColumn(block, name)).toBe(column);
        }
        expect(readRows(result)).toEqual(coverageSegments);
    });

    test("Typical weighted coverage", () =>
        testWeightedCoverage(
            [
                [0, 4, 1],
                [1, 3, 2],
                [2, 6, 3],
                [8, 10, -1],
            ],
            [
                [0, 1, 1],
                [1, 2, 3],
                [2, 3, 6],
                [3, 4, 4],
                [4, 6, 3],
                [8, 10, -1],
            ]
        ));

    test("Multiple weights at a single locus", () =>
        testWeightedCoverage(
            [
                // -- Locus 1
                [1, 2, 1],
                [1, 2, 2],
                [1, 2, 3],
                [1, 2, 4],
                [1, 2, 5],
                // -- Locus 2
                [2, 3, 2],
                [2, 3, 3],
                [2, 3, 4],
                [2, 3, 5],
                [2, 3, 6],
            ],
            [
                // -- Locus 1
                [1, 2, 15],
                // -- Locus 2
                [2, 3, 20],
            ]
        ));

    test("Floating-point residue does not create coverage in a gap", () =>
        testWeightedCoverage(
            [
                [0, 1, 0.1],
                [0, 1, 0.2],
                [2, 3, 0.5],
            ],
            [
                [0, 1, 0.1 + 0.2],
                [2, 3, 0.5],
            ]
        ));

    test("Adjacent segments with different weights produce separated segments", () =>
        testWeightedCoverage(
            [
                // -- Cluster 1
                [1, 2, 2],
                [2, 3, 1],
                [3, 4, 1],
                // -- Cluster 2
                [5, 6, 1],
                [6, 7, 2],
                [7, 8, 1],
                // -- Cluster 3
                [9, 10, 1],
                [10, 11, 1],
                [11, 12, 2],
            ],
            [
                // -- Cluster 1
                [1, 2, 2],
                [2, 4, 1],
                // -- Cluster 2
                [5, 6, 1],
                [6, 7, 2],
                [7, 8, 1],
                // -- Cluster 3
                [9, 11, 1],
                [11, 12, 2],
            ]
        ));
});

test("combines weighted intervals across files and isolates facets", () => {
    const coverage = createCoverage({
        chrom: "chrom",
        start: "start",
        end: "end",
        weight: "weight",
        asChrom: "contig",
        asStart: "from",
        asEnd: "to",
        as: "depth",
    });
    const blocks = [
        packRows([{ chrom: "chr1", start: 0, end: 3, weight: 2 }], "first"),
        packRows([{ chrom: "chr1", start: 1, end: 2, weight: 3 }], "second"),
    ];
    const combined = coverage.run([{ key: null, blocks }], {}, {});
    expect(
        getDictionaryColumn(combined[0].blocks[0], "contig")?.dictionary
    ).toEqual(["chr1"]);
    expect(readRows(combined)).toEqual([
        { contig: "chr1", from: 0, to: 1, depth: 2 },
        { contig: "chr1", from: 1, to: 2, depth: 5 },
        { contig: "chr1", from: 2, to: 3, depth: 2 },
    ]);

    const result = coverage.run(
        [
            { key: ["A"], blocks: [blocks[0]] },
            { key: ["B"], blocks: [blocks[1]] },
        ],
        {},
        {}
    );
    expect(readRows(result)).toEqual([
        { contig: "chr1", from: 0, to: 3, depth: 2 },
        { contig: "chr1", from: 1, to: 2, depth: 3 },
    ]);
});

test("weights cancelling across files leave no trailing span or gap", () => {
    const operator = createCoverage({
        start: "start",
        end: "end",
        weight: "weight",
    });
    const blocks = [
        packRows([{ start: 0, end: 1, weight: 1 }], "a"),
        packRows([{ start: 3, end: 4, weight: 1 }], "b"),
        packRows([{ start: 3, end: 4, weight: -1 }], "c"),
    ];
    expect(readRows(operator.run([{ key: null, blocks }], {}, {}))).toEqual([
        { start: 0, end: 1, coverage: 1 },
    ]);
});

test("rejects decreasing starts and repeated chromosome runs across files", () => {
    const operator = createCoverage({
        chrom: "chrom",
        start: "start",
        end: "end",
    });
    const first = packRows([{ chrom: "X", start: 2, end: 4 }], "first");
    const earlier = packRows([{ chrom: "X", start: 1, end: 3 }], "second");
    const other = packRows([{ chrom: "Y", start: 0, end: 3 }], "third");
    expect(() =>
        operator.run([{ key: null, blocks: [first, earlier] }], {}, {})
    ).toThrow(/start-sorted/);
    expect(() =>
        operator.run([{ key: null, blocks: [first, other, earlier] }], {}, {})
    ).toThrow(/contiguous chromosomes/);
});

test("worker coverage merges adjacent spans after sorting two files", async () => {
    const worker = workerFixture();
    vi.stubGlobal("fetch", async (/** @type {string} */ url) =>
        Response.json([
            url.endsWith("first.json")
                ? { start: 1, end: 3 }
                : { start: 0, end: 1 },
        ])
    );
    onTestFinished(() => {
        vi.unstubAllGlobals();
    });

    const { view } = await createHeadlessEngine(
        {
            execution: "worker",
            data: { url: ["first.json", "second.json"] },
            transform: [
                { type: "collect", sort: { field: "start" } },
                { type: "coverage", start: "start", end: "end" },
            ],
            mark: "rect",
            encoding: {
                x: { field: "start", type: "quantitative" },
                x2: { field: "end" },
            },
        },
        { contextOptions: { dataflowWorkerFactory: worker.factory } }
    );
    onTestFinished(() => view.disposeSubtree());
    expect([...view.getDataReadout().getData()]).toMatchObject([
        { start: 0, end: 3, coverage: 1 },
    ]);
});

test("generated coverage spans have independent picking identities", async () => {
    const { view } = await createHeadlessEngine({
        data: {
            values: [
                { start: 0, end: 3 },
                { start: 1, end: 2 },
            ],
        },
        transform: [{ type: "identifier" }],
        encoding: {
            x: { field: "start", type: "quantitative" },
            x2: { field: "end" },
            tooltip: [{ field: "start" }],
        },
        layer: [
            { name: "reads", mark: "rect" },
            {
                name: "depth",
                mark: "rect",
                transform: [{ type: "coverage", start: "start", end: "end" }],
            },
        ],
    });

    const [reads, depth] = view
        .getDescendants()
        .filter((child) => child instanceof UnitView)
        .map((child) => child.getDataReadout());
    expect(depth.getItemCount()).toBe(3);
    for (const span of depth.getData()) {
        const id = span[UNIQUE_ID_KEY];
        expect(id).toBeGreaterThan(0);
        expect(depth.findDatumByUniqueId(id)).toEqual(span);
        expect(reads.findDatumByUniqueId(id)).toBeUndefined();
    }
});

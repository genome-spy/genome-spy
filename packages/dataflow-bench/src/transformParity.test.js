import { expect, test } from "vitest";
import {
    createAlignmentMismatches,
    createCategoricalCoverage,
    createCollect,
    createCoverage,
    createFilter,
    createFlatten,
    createFlattenCigar,
    createFlattenCompressedExons,
    createFlattenDelimited,
    createFlattenSequence,
    createJoinAggregate,
    createPileup,
    createProject,
    createRegexExtract,
    createRegexFold,
    createSetIntersection,
    createStack,
    createWindow,
} from "@genome-spy/dataflow";
import { compileExpression } from "../../core/src/paramRuntime/expressionCompiler.js";
import { columnPipeline, prepareColumns } from "./columnPipeline.js";
import { loadRowReference } from "./rowReference.js";

const rowReference = await loadRowReference(
    new URL("../../core/src/", import.meta.url)
);

/**
 * @param {import("./rowReference.js").Spec[]} specs
 * @param {import("../../core/src/data/columnar/graph.js").Operator[]} operators
 * @param {import("./rowReference.js").InputFacet[]} input
 */
function compare(specs, operators, input) {
    const row = rowReference(specs);
    try {
        const column = columnPipeline(operators);
        row.submit(input);
        column.submit(prepareColumns(input));
        expect(column.read()).toStrictEqual(row.read());
    } finally {
        row.dispose();
    }
}

/** @param {import("./rowReference.js").Datum[]} rows */
const ungrouped = (rows) => [
    { key: /** @type {null} */ (null), files: [{ rows }] },
];

test("collect, window and joinaggregate preserve window order and multi-file facets", () => {
    /** @type {import("./rowReference.js").Spec[]} */
    const specs = [
        { type: "collect", sort: { field: "rank" } },
        {
            type: "window",
            sort: { field: "rank" },
            ops: ["lead", "rank", "sum"],
            fields: ["value", null, "value"],
            frame: [-1, 0],
            as: ["next", "rankNumber", "rolling"],
        },
        {
            type: "joinaggregate",
            ops: ["mean"],
            fields: ["value"],
            groupby: ["group"],
            as: ["groupMean"],
        },
    ];
    const rows = [
        { group: "a", rank: 2, value: 2 },
        { group: "b", rank: 1, value: 4 },
        { group: "a", rank: 2, value: 1 },
        { group: "b", rank: 0, value: 6 },
    ];
    compare(
        specs,
        [
            createCollect({ sort: { field: "rank" } }),
            createWindow(
                /** @type {import("../../core/src/spec/transform.js").WindowParams} */ (
                    specs[1]
                )
            ),
            createJoinAggregate({
                ops: ["mean"],
                fields: ["value"],
                groupby: ["group"],
                as: ["groupMean"],
            }),
        ],
        [
            {
                key: ["A"],
                files: [
                    { file: "first", rows: rows.slice(0, 2) },
                    { file: "second", rows: rows.slice(2) },
                ],
            },
            { key: ["B"], files: [{ file: "third", rows: rows.slice(0, 1) }] },
        ]
    );
});

test.each([false, true])(
    "applies window frame boundaries with ignorePeers=%s",
    (ignorePeers) => {
        /** @type {import("../../core/src/spec/transform.js").WindowParams} */
        const spec = {
            type: "window",
            sort: { field: "value" },
            ops: ["sum"],
            fields: ["value"],
            as: ["total"],
            frame: [0, 0],
            ignorePeers,
        };
        compare(
            [spec],
            [createWindow(spec)],
            ungrouped([{ value: 1 }, { value: 1 }, { value: 2 }])
        );
    }
);

test("weights coverage in selected order across files within a facet", () => {
    const spec = /** @type {const} */ ({
        type: "coverage",
        start: "start",
        end: "end",
        weight: "value",
        chrom: "chrom",
    });
    const sort = { field: "start" };
    compare(
        [{ type: "collect", sort }, spec],
        [createCollect({ sort }), createCoverage(spec)],
        [
            {
                key: ["A"],
                files: [
                    {
                        file: "one",
                        rows: [{ chrom: "chr1", start: 0, end: 4, value: 0.1 }],
                    },
                    {
                        file: "two",
                        rows: [
                            { chrom: "chr1", start: 5, end: 8, value: -0.3 },
                            { chrom: "chr1", start: 1, end: 4, value: 0.2 },
                        ],
                    },
                ],
            },
        ]
    );
});

test("categorical coverage combines files and resets at chromosome and facet boundaries", () => {
    const spec = /** @type {const} */ ({
        type: "categoricalCoverage",
        chrom: "chrom",
        start: "start",
        end: "end",
        category: "state",
    });
    compare(
        [spec],
        [createCategoricalCoverage(spec)],
        [
            {
                key: ["A"],
                files: [
                    {
                        file: "first",
                        rows: [
                            {
                                chrom: "chr1",
                                start: 0,
                                end: 2,
                                state: "active",
                            },
                        ],
                    },
                    {
                        file: "second",
                        rows: [
                            {
                                chrom: "chr1",
                                start: 1,
                                end: 2,
                                state: "active",
                            },
                            {
                                chrom: "chr2",
                                start: 0,
                                end: 1,
                                state: "active",
                            },
                        ],
                    },
                ],
            },
            {
                key: ["B"],
                files: [
                    {
                        rows: [
                            {
                                chrom: "chr1",
                                start: 0,
                                end: 2,
                                state: "quiescent",
                            },
                        ],
                    },
                ],
            },
        ]
    );
});

test("categorical coverage and stack preserve half-open category counts and divergence", () => {
    /** @type {import("../../core/src/spec/transform.js").CategoricalCoverageParams} */
    const coverage = {
        type: "categoricalCoverage",
        start: "start",
        end: "end",
        category: "state",
    };
    /** @type {import("../../core/src/spec/transform.js").StackParams} */
    const stack = {
        type: "stack",
        groupby: ["start", "end"],
        field: "count",
        offset: "diverging",
    };
    compare(
        [coverage, stack],
        [createCategoricalCoverage(coverage), createStack(stack)],
        ungrouped([
            { start: 0, end: 3, state: "A" },
            { start: 1, end: 4, state: "B" },
            { start: 3, end: 6, state: "A" },
            { start: 7, end: 9, state: null },
        ])
    );
});

test.each(["filter", "write"])(
    "preserves group semantics through Window and a subsequent Stack (%s)",
    (change) => {
        const coverage = /** @type {const} */ ({
            type: "categoricalCoverage",
            start: "start",
            end: "end",
            category: "state",
        });
        /** @type {import("../../core/src/spec/transform.js").WindowParams} */
        const window = {
            type: "window",
            groupby: ["start", "end"],
            ops:
                change === "write"
                    ? ["row_number", "row_number"]
                    : ["row_number"],
            sort: { field: "category", order: "descending" },
            as: change === "write" ? ["rank", "start"] : ["rank"],
        };
        /** @type {import("../../core/src/spec/transform.js").StackParams} */
        const stack = {
            type: "stack",
            groupby: ["start", "end"],
            field: "count",
        };
        const filter = /** @type {const} */ ({
            type: "filter",
            expr: "datum.category !== 'B'",
        });
        compare(
            [coverage, window, ...(change === "filter" ? [filter] : []), stack],
            [
                createCategoricalCoverage(coverage),
                createWindow(window),
                ...(change === "filter"
                    ? [createFilter(filter, compileExpression)]
                    : []),
                createStack(stack),
            ],
            ungrouped([
                { start: 0, end: 3, state: "A" },
                { start: 0, end: 3, state: "B" },
                { start: 4, end: 5, state: "B" },
                { start: 6, end: 8, state: "C" },
            ])
        );
    }
);

test("nested Flatten and Project preserve logical rows and padding", () => {
    compare(
        [
            { type: "flatten", fields: ["values", "tags"], index: "i" },
            { type: "project", fields: ["values.name", "tags", "i"] },
        ],
        [
            createFlatten({ fields: ["values", "tags"], index: "i" }),
            createProject({ fields: ["values.name", "tags", "i"] }),
        ],
        ungrouped([
            { values: [{ name: "a" }, { name: "b" }], tags: ["label"] },
            { values: [], tags: ["discard"] },
        ])
    );
});

test("CIGAR expansion and pileup agree with Core on split alignment coordinates", () => {
    const cigar = /** @type {const} */ ({
        type: "flattenCigar",
        start: "start",
        cigar: "cigar",
    });
    const pileup = /** @type {const} */ ({
        type: "pileup",
        start: "cigarStart",
        end: "cigarEnd",
        spacing: 0,
    });
    compare(
        [cigar, pileup],
        [createFlattenCigar(cigar), createPileup(pileup)],
        ungrouped([
            { id: "a", start: 100, cigar: "2S4M1I3M2D" },
            { id: "b", start: 120, cigar: "3M" },
        ])
    );
});

test("mismatch expansion preserves optional quality and read offsets", () => {
    const spec = /** @type {const} */ ({ type: "alignmentMismatches" });
    compare(
        [spec],
        [createAlignmentMismatches()],
        ungrouped([
            {
                id: "a",
                start: 100,
                cigar: "1S3M",
                seq: "AAGT",
                md: "1C1",
                qual: [33, 34, 35, 36],
            },
            { id: "b", start: 103, cigar: "1X", seq: "G", md: "0A0" },
        ])
    );
});

test("fold, extract and delimited expansion preserve the first-seen output order", () => {
    const fold = {
        columnRegex: "^score_(.+)$",
        asValue: "score",
        asKey: "sample",
    };
    const extract = { field: "sample", regex: "^(.+)-\\d+$", as: "prefix" };
    const split = { field: "score", separator: ",", as: "entry" };
    compare(
        [
            { type: "regexFold", ...fold },
            { type: "regexExtract", ...extract },
            { type: "flattenDelimited", ...split },
        ],
        [
            createRegexFold(fold),
            createRegexExtract(extract),
            createFlattenDelimited(split),
        ],
        ungrouped([
            { id: 1, "score_B-1": "x,y", "score_A-2": "z" },
            { id: 2, "score_B-1": "w", "score_A-2": "v,u" },
        ])
    );
});

test("sequence and exon expansion emit UTF-16 positions and half-open exons", () => {
    compare(
        [{ type: "flattenSequence" }],
        [createFlattenSequence()],
        ungrouped([{ sequence: "ACG" }])
    );
    compare(
        [{ type: "flattenCompressedExons" }],
        [createFlattenCompressedExons()],
        ungrouped([{ start: 60, exons: "2,3,4,2" }])
    );
});

test("set intersections keep profile and set order", () => {
    const spec = /** @type {const} */ ({
        type: "setIntersection",
        element: "id",
        set: "group",
    });
    compare(
        [spec],
        [createSetIntersection(spec)],
        ungrouped([
            { id: "a", group: "x" },
            { id: "a", group: "y" },
            { id: "b", group: "y" },
        ])
    );
});

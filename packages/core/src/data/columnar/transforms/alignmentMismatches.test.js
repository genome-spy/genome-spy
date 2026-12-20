import { describe, expect, test } from "vitest";
import { bindField, getDenseFlatColumn } from "../fields.js";
import { packRows } from "../fromRows.js";
import { combineColumns, gatherColumn, listColumn } from "../nestedColumns.js";
import { readRows, runRows } from "../tests/fixtures.js";
import { createAlignmentMismatches } from "./alignmentMismatches.js";

/**
 * @typedef {import("../../../spec/transform.js").AlignmentMismatchesParams} AlignmentMismatchesParams
 */

/**
 * @param {AlignmentMismatchesParams} params
 * @param {any[]} data
 */
function transform(params, data) {
    return runRows(createAlignmentMismatches(params), data);
}

describe("AlignmentMismatches transform", () => {
    test.each([false, true])(
        "emits one row per MD mismatch for packed qualities %s",
        (packed) => {
            /** @type {AlignmentMismatchesParams} */
            const params = { type: "alignmentMismatches" };
            const data = [
                {
                    chrom: "chr1",
                    start: 100,
                    end: 110,
                    name: "read1",
                    cigar: "10M",
                    seq: "AAAATAAAAA",
                    qual: [30, 30, 30, 30, 17, 30, 30, 30, 30, 30],
                    md: "4A5",
                    _lane: 2,
                },
            ];

            const input = packRows(data);
            const qual = packed
                ? gatherColumn(
                      listColumn(
                          Uint32Array.of(0, 0, 10),
                          Uint8Array.from(data[0].qual)
                      ),
                      [1]
                  )
                : input.columns.qual;
            const result = createAlignmentMismatches(params).run(
                [
                    {
                        key: null,
                        blocks: [
                            { ...input, columns: { ...input.columns, qual } },
                        ],
                    },
                ],
                {},
                {}
            );
            expect(readRows(result)).toEqual([
                {
                    chrom: "chr1",
                    start: 100,
                    end: 110,
                    name: "read1",
                    cigar: "10M",
                    seq: "AAAATAAAAA",
                    qual: [30, 30, 30, 30, 17, 30, 30, 30, 30, 30],
                    md: "4A5",
                    _lane: 2,
                    mismatchStart: 104,
                    mismatchEnd: 105,
                    readOffset: 4,
                    base: "T",
                    refBase: "A",
                    baseQuality: 17,
                },
            ]);
        }
    );

    test("reads only the mismatch quality across packed batches", () => {
        // Only the second base is a mismatch. Reading the whole list would touch the first.
        const bases = [31, 42];
        Object.defineProperty(bases, 0, {
            get() {
                throw new Error("Unneeded base");
            },
        });
        const qual = combineColumns(
            [
                listColumn(Uint32Array.of(0, 2), bases),
                listColumn(Uint32Array.of(0, 1), [6]),
            ],
            Uint32Array.of(1, 0),
            Uint32Array.of(0, 0)
        );
        const input = packRows([
            { start: 0, cigar: "1M", seq: "G", md: "0A0" },
            { start: 1, cigar: "2M", seq: "CT", md: "1A0" },
        ]);
        const table = createAlignmentMismatches({ copyFields: [] }).run(
            [
                {
                    key: null,
                    blocks: [{ ...input, columns: { ...input.columns, qual } }],
                },
            ],
            {},
            {}
        );
        const { columns } = table[0].blocks[0];
        expect(columns.baseQuality).toStrictEqual(Uint8Array.of(6, 42));
        expect(columns.base).toHaveProperty("kind", "dictionary");
    });

    test("widens both positions when only the last exclusive end overflows", () => {
        const read = { cigar: "1M", md: "0A0", seq: "T" };
        const rows = transform({ type: "alignmentMismatches" }, [
            { ...read, start: 12 },
            { ...read, start: 0xffffffff },
        ]);
        expect(rows.map((row) => [row.mismatchStart, row.mismatchEnd])).toEqual(
            [
                [12, 13],
                [0xffffffff, 2 ** 32],
            ]
        );
    });

    test("grows columns in selection order without losing precision or unusual bases", () => {
        // Switch to ordinary arrays mid-block, then grow again on a repeated read.
        const length = 261;
        const start = 2 ** 32;
        const block = packRows([
            {
                start,
                cigar: length + "M",
                seq: "T".repeat(length),
                md: "0A".repeat(length) + "0",
                qual: Array.from({ length }, (_, i) => i % 256),
            },
            { start: 1, cigar: "1M", seq: "ω", md: "0Z0", qual: [300.5] },
        ]);
        const selected = { ...block, selection: Uint32Array.of(0, 1, 0) };
        const table = createAlignmentMismatches({ copyFields: ["start"] }).run(
            [{ key: null, blocks: [selected] }],
            {},
            {}
        );
        const rows = readRows(table);
        expect(rows).toHaveLength(2 * length + 1);
        expect(rows[255]).toMatchObject({
            mismatchStart: start + 255,
            start,
            readOffset: 255,
            baseQuality: 255,
            base: "T",
        });
        expect(rows[length]).toMatchObject({
            start: 1,
            base: "ω",
            refBase: "Z",
            baseQuality: 300.5,
        });
        expect(rows.slice(length + 1)).toEqual(rows.slice(0, length));
    });

    test("computes offsets across soft clips, insertions, and deletions", () => {
        /** @type {AlignmentMismatchesParams} */
        const params = { type: "alignmentMismatches" };
        const seq = Array(28).fill("A");
        seq[8] = "T";
        seq[19] = "A";
        seq[24] = "G";
        const qual = Array.from({ length: 28 }, (_, i) => i);
        const data = [
            {
                chrom: "chr1",
                start: 100,
                end: 123,
                name: "read2",
                cigar: "5S10M2I4M3D6M1S",
                seq: seq.join(""),
                qual,
                md: "3A8C1^GTA3T2",
                _lane: 4,
            },
        ];

        expect(transform(params, data)).toEqual([
            {
                chrom: "chr1",
                start: 100,
                end: 123,
                name: "read2",
                cigar: "5S10M2I4M3D6M1S",
                seq: seq.join(""),
                qual,
                md: "3A8C1^GTA3T2",
                _lane: 4,
                mismatchStart: 103,
                mismatchEnd: 104,
                readOffset: 8,
                base: "T",
                refBase: "A",
                baseQuality: 8,
            },
            {
                chrom: "chr1",
                start: 100,
                end: 123,
                name: "read2",
                cigar: "5S10M2I4M3D6M1S",
                seq: seq.join(""),
                qual,
                md: "3A8C1^GTA3T2",
                _lane: 4,
                mismatchStart: 112,
                mismatchEnd: 113,
                readOffset: 19,
                base: "A",
                refBase: "C",
                baseQuality: 19,
            },
            {
                chrom: "chr1",
                start: 100,
                end: 123,
                name: "read2",
                cigar: "5S10M2I4M3D6M1S",
                seq: seq.join(""),
                qual,
                md: "3A8C1^GTA3T2",
                _lane: 4,
                mismatchStart: 120,
                mismatchEnd: 121,
                readOffset: 24,
                base: "G",
                refBase: "T",
                baseQuality: 24,
            },
        ]);
    });

    test("keeps adjacent mismatches across X and M after a deletion", () => {
        const rows = transform(
            { type: "alignmentMismatches", copyFields: [] },
            [{ start: 200, cigar: "1=2D2X1M", seq: "ATGC", md: "1^GT0A0C0T0" }]
        );

        expect(rows).toMatchObject([
            { mismatchStart: 203, readOffset: 1, base: "T", refBase: "A" },
            { mismatchStart: 204, readOffset: 2, base: "G", refBase: "C" },
            { mismatchStart: 205, readOffset: 3, base: "C", refBase: "T" },
        ]);
    });

    test("rejects a gap in the MD mismatches for an X operation", () => {
        expect(() =>
            transform({ type: "alignmentMismatches" }, [
                { start: 0, cigar: "3X", seq: "TTT", md: "0A1C0" },
            ])
        ).toThrow(/MD tag does not provide a reference base/);
    });

    test("maps MD offsets across skipped reference intervals", () => {
        const mismatches = transform(
            { type: "alignmentMismatches", copyFields: [] },
            [
                {
                    start: 100,
                    cigar: "5M100N5M20N2=1X2=",
                    seq: "AATAATAAAAAATAA",
                    md: "2A2C6G2",
                },
            ]
        );

        expect(mismatches).toEqual([
            {
                mismatchStart: 102,
                mismatchEnd: 103,
                readOffset: 2,
                base: "T",
                refBase: "A",
            },
            {
                mismatchStart: 205,
                mismatchEnd: 206,
                readOffset: 5,
                base: "T",
                refBase: "C",
            },
            {
                mismatchStart: 232,
                mismatchEnd: 233,
                readOffset: 12,
                base: "T",
                refBase: "G",
            },
        ]);
    });

    test("uses uncopied source fields while emitting only configured source fields", () => {
        /** @type {AlignmentMismatchesParams} */
        const params = {
            type: "alignmentMismatches",
            copyFields: ["start", "cigar"],
        };
        const data = [
            {
                start: 200,
                cigar: "4M",
                seq: "AAAT",
                qual: [30, 30, 30, 17],
                md: "3A0",
            },
        ];

        expect(transform(params, data)).toEqual([
            {
                start: 200,
                cigar: "4M",
                mismatchStart: 203,
                mismatchEnd: 204,
                readOffset: 3,
                base: "T",
                refBase: "A",
                baseQuality: 17,
            },
        ]);
    });

    test("does not emit rows for MD deletions", () => {
        /** @type {AlignmentMismatchesParams} */
        const params = { type: "alignmentMismatches" };
        const data = [
            {
                start: 10,
                cigar: "5M3D5M",
                seq: "AAAAAAAAAA",
                md: "5^ACG5",
            },
        ];

        expect(transform(params, data)).toEqual([]);
    });

    test("requires sequence only when a mismatch row is emitted", () => {
        /** @type {AlignmentMismatchesParams} */
        const params = { type: "alignmentMismatches" };

        expect(
            transform(params, [{ start: 0, cigar: "10M", md: "10" }])
        ).toEqual([]);
        expect(() =>
            transform(params, [{ start: 0, cigar: "10M", md: "4A5" }])
        ).toThrow(/Invalid field "seq"/);
    });

    test("dense mismatch positions preserve missing and inherited quality scores", () => {
        const read = { cigar: "1M", md: "0A0", baseQuality: 17 };
        const block = packRows([
            { ...read, start: 20, seq: "T" },
            { ...read, start: 21, seq: "C", qual: [0] },
        ]);
        /** @type {import("../block.js").Table} */
        const input = [{ key: null, blocks: [block] }];
        const [facet] = createAlignmentMismatches({ copyFields: [] }).run(
            input,
            {},
            {}
        );
        const output = facet.blocks[0];
        expect(getDenseFlatColumn(output, "mismatchStart")).toStrictEqual(
            Uint32Array.of(20, 21)
        );
        const readQuality = bindField(output, ["baseQuality"]);
        expect(() => readQuality(0)).toThrow(/Invalid field "baseQuality"/);
        expect(readQuality(1)).toBe(0);

        const copied = createAlignmentMismatches({
            copyFields: ["baseQuality"],
        }).run(input, {}, {});
        expect(readRows(copied).map((row) => row.baseQuality)).toEqual([17, 0]);
    });

    test.each([
        ["0M", /Malformed CIGAR/],
        ["1X", /MD tag does not provide a reference base/],
    ])("validates %s even with a match-only MD tag", (cigar, error) => {
        expect(() =>
            transform({ type: "alignmentMismatches" }, [
                { start: 0, cigar, md: "1" },
            ])
        ).toThrow(error);
    });

    test("reports invalid nested quality access on match-only reads", () => {
        expect(() =>
            transform(
                { type: "alignmentMismatches", quality: "metadata.scores" },
                [{ start: 0, cigar: "1M", md: "1", metadata: null }]
            )
        ).toThrow(/Cannot read properties of null/);
    });

    test("fails loudly for missing MD and unavailable CIGARs", () => {
        /** @type {AlignmentMismatchesParams} */
        const params = { type: "alignmentMismatches" };

        expect(() =>
            transform(params, [{ start: 0, cigar: "10M", seq: "AAAAAAAAAA" }])
        ).toThrow(/Invalid field "md"/);
        expect(transform(params, [{ start: 0, cigar: "*" }])).toEqual([]);
    });
});

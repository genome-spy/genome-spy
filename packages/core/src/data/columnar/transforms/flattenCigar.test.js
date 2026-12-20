import { describe, expect, test } from "vitest";
import { getDenseFlatColumn, getDictionaryColumn } from "../fields.js";
import { readRows, runRows } from "../tests/fixtures.js";
import { packRows } from "../fromRows.js";
import { isList, listColumn } from "../nestedColumns.js";
import { createFlattenCigar } from "./flattenCigar.js";

/**
 * @typedef {import("../../../spec/transform.js").FlattenCigarParams} FlattenCigarParams
 */

/**
 * @param {FlattenCigarParams} params
 * @param {any[]} data
 */
function transform(params, data) {
    return runRows(createFlattenCigar(params), data);
}

describe("FlattenCigar transform", () => {
    test("emits one cloned row per CIGAR operation", () => {
        /** @type {FlattenCigarParams} */
        const params = { type: "flattenCigar" };
        const data = [
            {
                chrom: "chr1",
                start: 100,
                end: 123,
                name: "read1",
                cigar: "5S10M2I4M3D6M1S",
                _lane: 2,
            },
        ];

        expect(transform(params, data)).toEqual([
            {
                chrom: "chr1",
                start: 100,
                end: 123,
                name: "read1",
                cigar: "5S10M2I4M3D6M1S",
                _lane: 2,
                cigarOp: "S",
                cigarLength: 5,
                cigarStart: 100,
                cigarEnd: 100,
                readStart: 0,
                readEnd: 5,
                cigarType: "softClip",
            },
            {
                chrom: "chr1",
                start: 100,
                end: 123,
                name: "read1",
                cigar: "5S10M2I4M3D6M1S",
                _lane: 2,
                cigarOp: "M",
                cigarLength: 10,
                cigarStart: 100,
                cigarEnd: 110,
                readStart: 5,
                readEnd: 15,
                cigarType: "aligned",
            },
            {
                chrom: "chr1",
                start: 100,
                end: 123,
                name: "read1",
                cigar: "5S10M2I4M3D6M1S",
                _lane: 2,
                cigarOp: "I",
                cigarLength: 2,
                cigarStart: 110,
                cigarEnd: 110,
                readStart: 15,
                readEnd: 17,
                cigarType: "insertion",
            },
            {
                chrom: "chr1",
                start: 100,
                end: 123,
                name: "read1",
                cigar: "5S10M2I4M3D6M1S",
                _lane: 2,
                cigarOp: "M",
                cigarLength: 4,
                cigarStart: 110,
                cigarEnd: 114,
                readStart: 17,
                readEnd: 21,
                cigarType: "aligned",
            },
            {
                chrom: "chr1",
                start: 100,
                end: 123,
                name: "read1",
                cigar: "5S10M2I4M3D6M1S",
                _lane: 2,
                cigarOp: "D",
                cigarLength: 3,
                cigarStart: 114,
                cigarEnd: 117,
                readStart: 21,
                readEnd: 21,
                cigarType: "deletion",
            },
            {
                chrom: "chr1",
                start: 100,
                end: 123,
                name: "read1",
                cigar: "5S10M2I4M3D6M1S",
                _lane: 2,
                cigarOp: "M",
                cigarLength: 6,
                cigarStart: 117,
                cigarEnd: 123,
                readStart: 21,
                readEnd: 27,
                cigarType: "aligned",
            },
            {
                chrom: "chr1",
                start: 100,
                end: 123,
                name: "read1",
                cigar: "5S10M2I4M3D6M1S",
                _lane: 2,
                cigarOp: "S",
                cigarLength: 1,
                cigarStart: 123,
                cigarEnd: 123,
                readStart: 27,
                readEnd: 28,
                cigarType: "softClip",
            },
        ]);
    });

    test("uses configured start and CIGAR fields", () => {
        /** @type {FlattenCigarParams} */
        const params = {
            type: "flattenCigar",
            start: "alignmentStart",
            cigar: "alignmentCigar",
        };
        const data = [
            {
                alignmentStart: 50,
                alignmentCigar: "8M100N12M",
                id: "read2",
            },
        ];

        expect(transform(params, data)).toEqual([
            {
                alignmentStart: 50,
                alignmentCigar: "8M100N12M",
                id: "read2",
                cigarOp: "M",
                cigarLength: 8,
                cigarStart: 50,
                cigarEnd: 58,
                readStart: 0,
                readEnd: 8,
                cigarType: "aligned",
            },
            {
                alignmentStart: 50,
                alignmentCigar: "8M100N12M",
                id: "read2",
                cigarOp: "N",
                cigarLength: 100,
                cigarStart: 58,
                cigarEnd: 158,
                readStart: 8,
                readEnd: 8,
                cigarType: "skip",
            },
            {
                alignmentStart: 50,
                alignmentCigar: "8M100N12M",
                id: "read2",
                cigarOp: "M",
                cigarLength: 12,
                cigarStart: 158,
                cigarEnd: 170,
                readStart: 8,
                readEnd: 20,
                cigarType: "aligned",
            },
        ]);
    });

    test("expands selected reads into typed columns in logical order", () => {
        const start = 2 ** 32;
        const block = {
            length: 4,
            columns: {
                start: [10, start, 30, 40],
                cigar: ["1M", "2=1X", "*", "invalid"],
                lane: Uint32Array.of(3, 7, 8, 9),
            },
            selection: Uint32Array.of(1, 2, 0, 1),
        };
        const flatten = createFlattenCigar({ copyFields: ["lane"] });
        const [facet] = flatten.run([{ key: null, blocks: [block] }], {}, {});
        const [output] = facet.blocks;
        expect(output.columns.lane).toStrictEqual(
            Uint32Array.of(7, 7, 3, 7, 7)
        );
        expect(output.columns.cigarStart).toStrictEqual(
            Float64Array.of(start, start + 2, 10, start, start + 2)
        );
        expect(getDictionaryColumn(output, "cigarOp")).toBeDefined();
        expect(getDictionaryColumn(output, "cigarType")).toBeDefined();
        expect(
            readRows([facet]).map(({ cigarOp, cigarType }) => [
                cigarOp,
                cigarType,
            ])
        ).toEqual(["=", "X", "M", "=", "X"].map((op) => [op, "aligned"]));
    });

    test("keeps ordinary blocks compact and preserves exceptional coordinates", () => {
        const blocks = [
            packRows([{ start: 100, cigar: "2M1I" }]),
            packRows([{ start: 0xffffffff, cigar: "1M" }]),
            packRows([{ start: 0, cigar: "4294967295I1I" }]),
            packRows([{ start: -0.5, cigar: "1M" }]),
        ];
        const [facet] = createFlattenCigar().run(
            [{ key: null, blocks }],
            {},
            {}
        );
        const [ordinary, reference, query, fractional] = facet.blocks;
        expect(ordinary.columns.cigarStart).toStrictEqual(
            Uint32Array.of(100, 102)
        );
        expect(ordinary.columns.readEnd).toStrictEqual(Uint32Array.of(2, 3));
        expect(reference.columns.cigarEnd[0]).toBe(2 ** 32);
        expect(query.columns.readEnd[1]).toBe(2 ** 32);
        expect(fractional.columns.cigarStart[0]).toBe(-0.5);
    });

    test("copies only configured source fields to emitted rows", () => {
        /** @type {FlattenCigarParams} */
        const params = {
            type: "flattenCigar",
            copyFields: ["start", "end", "cigar"],
        };
        const data = [
            {
                start: 10,
                end: 15,
                cigar: "5M",
                seq: "AAAAA",
                qual: [30, 30, 30, 30, 30],
            },
        ];

        expect(transform(params, data)).toEqual([
            {
                start: 10,
                end: 15,
                cigar: "5M",
                cigarOp: "M",
                cigarLength: 5,
                cigarStart: 10,
                cigarEnd: 15,
                readStart: 0,
                readEnd: 5,
                cigarType: "aligned",
            },
        ]);
    });

    test("refreshes cloned source fields between batches", () => {
        const flatten = createFlattenCigar({});
        const blocks = [
            packRows([{ start: 0, cigar: "1M" }], {
                type: "file",
                url: "first",
            }),
            packRows([{ start: 10, end: 11, cigar: "1M" }], {
                type: "file",
                url: "second",
            }),
        ];

        expect(readRows(flatten.run([{ key: null, blocks }], {}, {}))).toEqual([
            {
                start: 0,
                cigar: "1M",
                cigarOp: "M",
                cigarLength: 1,
                cigarStart: 0,
                cigarEnd: 1,
                readStart: 0,
                readEnd: 1,
                cigarType: "aligned",
            },
            {
                start: 10,
                end: 11,
                cigar: "1M",
                cigarOp: "M",
                cigarLength: 1,
                cigarStart: 10,
                cigarEnd: 11,
                readStart: 0,
                readEnd: 1,
                cigarType: "aligned",
            },
        ]);
    });

    test("shares inherited packed qualities and fills missing fields within a file", () => {
        const file = { type: "file", url: "reads" };
        const first = packRows([{ start: 0, cigar: "1M1I" }], file);
        const second = packRows([{ start: 10, cigar: "1M" }], file);
        const qual = listColumn(Uint32Array.of(0, 2), Uint8Array.of(30, 31));
        const blocks = [
            { ...first, columns: { ...first.columns, qual } },
            second,
        ];
        const output = createFlattenCigar({}).run(
            [{ key: null, blocks }],
            {},
            {}
        );
        expect(getDenseFlatColumn(output[0].blocks[0], "start")).toEqual([
            0, 0,
        ]);
        const repeated = output[0].blocks[0].columns.qual;
        if (!isList(repeated))
            throw new Error("Expected packed output qualities.");
        expect(repeated.values).toBe(qual.values);
        expect(
            readRows(output).map(
                (row) => Object.hasOwn(row, "qual") && row.qual
            )
        ).toStrictEqual([[30, 31], [30, 31], undefined]);
    });

    test("emits no rows for unavailable CIGARs", () => {
        /** @type {FlattenCigarParams} */
        const params = { type: "flattenCigar" };

        expect(
            transform(params, [{ chrom: "chr1", start: 100, cigar: "*" }])
        ).toEqual([]);
    });

    test("fails loudly for malformed CIGARs and invalid starts", () => {
        /** @type {FlattenCigarParams} */
        const params = { type: "flattenCigar" };

        expect(() => transform(params, [{ start: 0, cigar: "10Q" }])).toThrow(
            /Malformed CIGAR/
        );
        expect(() => transform(params, [{ start: NaN, cigar: "10M" }])).toThrow(
            /Invalid CIGAR start/
        );
    });
});

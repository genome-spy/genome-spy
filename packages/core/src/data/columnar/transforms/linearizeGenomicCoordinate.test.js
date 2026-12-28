import { expect, test } from "vitest";
import {
    allocateDictionaryColumn,
    dictionaryColumn,
} from "../dictionaryColumn.js";
import { packRows } from "../fromRows.js";
import { readRows } from "../tests/fixtures.js";
import { createLinearizeGenomicCoordinate } from "./linearizeGenomicCoordinate.js";

const assembly = {
    totalSize: 20,
    chromosomeOffsets: new Map([
        ["chr1", 0],
        ["chr2", 10],
    ]),
};

const linearizePosition = createLinearizeGenomicCoordinate({
    chrom: "chrom",
    pos: "pos",
    as: "x",
});

/** @param {import("../table.js").Block[]} blocks */
function positions(blocks) {
    const result = linearizePosition.run(
        [{ key: null, blocks }],
        { assembly },
        {}
    );
    return readRows(result).map((row) => row.x);
}

test("resolves each block's chromosome in selected row order", () => {
    /** @param {string} label @param {number[]} selection */
    const block = (label, selection) => ({
        length: 2,
        columns: { chrom: allocateDictionaryColumn(2, [label]), pos: [2, 5] },
        selection: Uint32Array.from(selection),
    });
    const blocks = [
        block("chr2", [1, 0, 1]),
        block("unknown", []),
        block("chr1", [0]),
    ];
    expect(positions(blocks)).toEqual([15, 12, 15, 2]);
});

test("validates only selected chromosomes in a mixed dictionary", () => {
    const chrom = dictionaryColumn(Uint8Array.of(0, 1, 0, 2, 1, 0, 1), [
        "chr2",
        "chr1",
        "unknown",
    ]);
    const block = {
        length: chrom.length,
        columns: { chrom, pos: Uint32Array.of(1, 2, 3, 4, 5, 6, 7) },
    };
    const selection = Uint32Array.of(6, 2, 1, 0, 5, 2);
    expect(positions([{ ...block, selection }])).toEqual([
        7, 13, 2, 11, 16, 13,
    ]);
    expect(() => positions([block])).toThrow(
        'Unknown chromosome/contig "unknown".'
    );
});

test("a single chromosome label does not mask a null chromosome", () => {
    const chrom = dictionaryColumn(
        new Uint8Array(2),
        ["chr1"],
        Uint8Array.of(1)
    );
    const block = { length: 2, columns: { chrom, pos: [2, 5] } };
    expect(() => positions([block])).toThrow(
        'Unknown chromosome/contig "null".'
    );
});

test("widens a dense column only when the overflowing row is selected", () => {
    const linearize = createLinearizeGenomicCoordinate({
        chrom: "chrom",
        pos: ["start", "end"],
        as: ["left", "right"],
        offset: [1, 0],
    });
    const block = {
        length: 3,
        columns: {
            chrom: allocateDictionaryColumn(3, ["chr2"]),
            start: Uint32Array.of(1, 2, 3),
            end: Uint32Array.of(2, 0xffffffff, 4),
        },
    };
    const blocks = [block, { ...block, selection: Uint32Array.of(2, 0, 2) }];
    const [facet] = linearize.run([{ key: null, blocks }], { assembly }, {});
    const { left, right } = facet.blocks[0].columns;
    expect(left).toEqual(Uint32Array.of(10, 11, 12));
    expect(right).toEqual(Float64Array.of(12, 0xffffffff + 10, 14));

    const selected = facet.blocks[1];
    expect(selected.columns.right).toBeInstanceOf(Uint32Array);
    expect(
        readRows([{ key: null, blocks: [selected] }]).map(({ left, right }) => [
            left,
            right,
        ])
    ).toEqual([
        [12, 14],
        [10, 12],
        [12, 14],
    ]);
});

test("validates only selected positions in a dense column", () => {
    const block = {
        length: 3,
        columns: {
            chrom: allocateDictionaryColumn(3, ["chr2"]),
            pos: Float64Array.of(0, NaN, 2),
        },
    };
    const selection = Uint32Array.of(2, 0, 2);
    expect(positions([{ ...block, selection }])).toEqual([12, 10, 12]);
    expect(() => positions([block])).toThrow(/pos.*chr2.*NaN/);
    expect(() =>
        positions([{ ...block, selection: Uint32Array.of(1) }])
    ).toThrow(/NaN/);
});

test.each([null, undefined, "", "invalid", Infinity])(
    "rejects %s even after widening a coordinate column",
    (pos) => {
        const block = packRows([
            { chrom: "chr1", pos: 1.5 },
            { chrom: "chr2", pos },
        ]);
        expect(() => positions([block])).toThrow(/finite.*pos.*chr2/);
    }
);

test.each([3.5, -1, 2 ** 32])(
    "preserves %s by widening only the affected coordinate column",
    (end) => {
        const linearize = createLinearizeGenomicCoordinate({
            chrom: "chrom",
            pos: ["start", "end"],
            as: ["linearStart", "linearEnd"],
            offset: [1, 0],
        });
        const input = packRows([
            { chrom: "chr1", start: 1, end: 10 },
            { chrom: "chr1", start: 2, end },
            { chrom: "chr2", start: 3, end: 1 },
        ]);

        const [facet] = linearize.run(
            [{ key: null, blocks: [input] }],
            { assembly },
            {}
        );

        expect(facet.blocks[0].columns.linearStart).toEqual(
            Uint32Array.of(0, 1, 12)
        );
        expect(facet.blocks[0].columns.linearEnd).toEqual(
            Float64Array.of(10, end, 11)
        );
    }
);

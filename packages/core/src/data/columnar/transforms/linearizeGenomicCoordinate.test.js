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
    const result = linearizePosition.run(
        [{ key: null, blocks }],
        { assembly },
        {}
    );
    expect(readRows(result).map((row) => row.x)).toEqual([15, 12, 15, 2]);
});

test("a single chromosome label does not mask a null chromosome", () => {
    const chrom = dictionaryColumn(
        new Uint8Array(2),
        ["chr1"],
        Uint8Array.of(1)
    );
    const block = { length: 2, columns: { chrom, pos: [2, 5] } };
    expect(() =>
        linearizePosition.run(
            [{ key: null, blocks: [block] }],
            { assembly },
            {}
        )
    ).toThrow('Unknown chromosome/contig "null".');
});

test.each([3.5, -1, 2 ** 32, NaN])(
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

import { expect, test } from "vitest";
import { packRows } from "../fromRows.js";
import { readRows, runRows } from "../tests/fixtures.js";
import { createPileup } from "./pileup.js";

const reads = [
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
].map((d) => ({
    start: d[0],
    end: d[1],
}));

const lanes = [0, 1, 2, 1, 0, 0, 1, 2, 0, 1, 2];

/** @type {import("../../../spec/transform.js").PileupParams} */
const params = {
    type: "pileup",
    start: "start",
    end: "end",
};

test.each([false, true])(
    "isolates facets while sharing lanes across physical files (preferences: %s)",
    (preferences) => {
        const pileup = createPileup({
            ...params,
            ...(preferences
                ? { preference: "strand", preferredOrder: ["+", "-"] }
                : {}),
        });
        const row = { start: 0, end: 10, strand: "-" };
        const table = [
            {
                key: ["A"],
                blocks: [packRows([row], "first"), packRows([row], "second")],
            },
            { key: ["B"], blocks: [packRows([row], "third")] },
        ];
        const output = pileup.run(table, {}, {});

        expect(
            output.map((facet) => readRows([facet]).map(({ lane }) => lane))
        ).toEqual(preferences ? [[1, 0], [1]] : [[0, 1], [0]]);
    }
);

test("Pileup transform produces correct pileup", () => {
    const piledUp = lanes.map((d, i) => ({
        ...reads[i],
        lane: d,
    }));

    expect(runRows(createPileup(params), reads)).toEqual(piledUp);
});

test("Pileup transform produces correct pileup with consecutive contigs", () => {
    // Simulate data having multiple chromosomes, sorted by [chrom, pos].
    // Piling should handle suddenly decreasing start positions by freeing all
    // reserved lanes.

    const repeatedReads = [...reads, ...reads];
    const repeatedLanes = [...lanes, ...lanes];

    const piledUp = repeatedLanes.map((d, i) => ({
        ...repeatedReads[i],
        lane: d,
    }));

    expect(runRows(createPileup(params), repeatedReads)).toEqual(piledUp);
});

test.each([0, 1])(
    "preferred and fallback lanes allow exactly %i spacing",
    (spacing) => {
        const pileup = createPileup({
            ...params,
            spacing,
            preference: "strand",
            preferredOrder: ["+", "-"],
        });
        const first = { start: 0, end: 3, strand: "-" };
        const next = { start: 3 + spacing, end: 6, strand: "-" };
        const result = runRows(pileup, [first, first, next, next]);
        expect(result.map(({ lane }) => lane)).toEqual([1, 0, 1, 0]);
    }
);

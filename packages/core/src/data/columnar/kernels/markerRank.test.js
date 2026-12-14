import { expect, test } from "vitest";
import { markerRankScale, markerRuns } from "./markerRank.js";

test("crossing a marker at the edge preserves the position of an interior marker", () => {
    const rank = markerRankScale([20, 200, 300, 600, 800], 0, 1000);
    const layout = (/** @type {number} */ left) => {
        const right = left + 650;
        return markerRuns(left, right, rank(left), rank(right)).flatMap(
            ({ first, dimension: { origin, count, step } }) =>
                Array.from({ length: count }, (_, i) => ({
                    index: first + i,
                    x: origin + (i + 0.5) * step - left,
                    width: step,
                }))
        );
    };
    const before = layout(199);
    const after = layout(201);
    expect(before[0].index).toBe(1);
    expect(before[0].width).toBeLessThan(4);
    expect(after[0].index).toBe(2);
    expect(Math.abs(after[0].x - before[1].x)).toBeLessThan(4);
    expect(layout(199)).toEqual(before);
});

test("one marker has a centered edge cell and a marker-free interval is empty", () => {
    const rank = markerRankScale([99], 0, 199);
    const [cell] = markerRuns(49, 150, rank(49), rank(150));
    expect(cell.first).toBe(0);
    expect(cell.dimension.count).toBe(1);
    expect(cell.dimension.origin + cell.dimension.step / 2).toBe(99.5);
    expect(markerRuns(120, 150, rank(120), rank(150))).toEqual([]);
});

test("a typed base remains visible between very unevenly spaced neighbors", () => {
    const rank = markerRankScale([10, 11, 900], 0, 1000);
    expect(markerRuns(11, 12, rank(11), rank(12))).toEqual([
        { first: 1, dimension: { origin: 11, step: 1, count: 1 } },
    ]);
});

test("two markers in one base retain distinct slots at base and chromosome resolution", () => {
    const rank = markerRankScale([0, 25, 25, 75], 0, 100);
    expect(markerRuns(25, 26, rank(25), rank(26))).toEqual([
        { first: 1, dimension: { origin: 25, step: 0.5, count: 2 } },
    ]);
    expect(markerRuns(0, 100, rank(0), rank(100))).toEqual([
        { first: 0, dimension: { origin: 0, step: 25, count: 4 } },
    ]);
});

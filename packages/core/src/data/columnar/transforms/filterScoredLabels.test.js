import { expect, test } from "vitest";
import { snapshot } from "../collector.js";
import { packRows } from "../fromRows.js";
import { createFilterScoredLabels } from "./filterScoredLabels.js";

/** @typedef {import("../block.js").Table} Table */

test("recomputes midpoints for each viewport and reads replacement blocks", () => {
    const operator = createFilterScoredLabels({
        type: "filterScoredLabels",
        pos: "start",
        pos2: "end",
        score: "score",
        width: "width",
        asMidpoint: "midpoint",
    });
    /** @param {Table} input @param {number} start */
    const run = (input, start) => {
        const scale = Object.assign(
            (/** @type {number} */ x) => (x - start) / 30,
            {
                type: "linear",
                domain: () => [start, start + 30],
                invert: (/** @type {number} */ x) => start + x * 30,
            }
        );
        return snapshot(
            operator.run(
                input,
                { axisGeometry: { scale, axisLength: 100 } },
                {}
            ),
            1
        );
    };
    /** @type {Table} */
    const input = [
        {
            key: null,
            blocks: [packRows([{ start: 0, end: 100, score: 1, width: 20 }])],
        },
    ];
    // The two viewports clip opposite ends of the same wide interval.
    const before = run(input, 0);
    const after = run(input, 70);
    expect(before.readRow(0).midpoint).toBeCloseTo(27);
    expect(after.readRow(0).midpoint).toBeCloseTo(73);

    /** @type {Table} */
    const replacement = [
        {
            key: null,
            blocks: [packRows([{ start: 75, end: 98, score: 1, width: 20 }])],
        },
    ];
    expect(run(replacement, 70).readRow(0)).toMatchObject({
        start: 75,
        midpoint: 86.5,
    });
});

import { expect, test } from "vitest";
import { snapshot } from "../collector.js";
import { packRows } from "../fromRows.js";
import { createFilterScoredLabels } from "./filterScoredLabels.js";

/** @typedef {import("../table.js").Table} Table */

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

    // More than the candidate limit of higher-scoring labels fit inside the
    // wide interval but fall entirely outside the second viewport.
    const nested = packRows(
        Array.from({ length: 71 }, (_, i) => ({
            start: 1,
            end: 10,
            score: i + 2,
            width: 10,
        }))
    );
    const visible = run(
        [{ key: null, blocks: [...input[0].blocks, nested] }],
        70
    );
    expect(visible.rowCount).toBe(1);
    expect(visible.readRow(0).midpoint).toBeCloseTo(73);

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

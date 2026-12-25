import { expect, test } from "vitest";
import { compare } from "./compare.js";

test("only reads tie breakers when needed and defaults each omitted order to ascending", () => {
    const rows = [["A", 2], ["B"], ["A", 1]];
    const cmp = compare(
        [
            (i) => rows[i][0],
            (i) => {
                if (i === 1) throw Error("Unexpected secondary read");
                return rows[i][1];
            },
        ],
        "descending"
    );
    expect([0, 1, 2].sort(cmp)).toEqual([1, 2, 0]);
});

test("uses each field direction through the last tie breaker", () => {
    const rows = [
        ["A", 1, 0],
        ["A", 2, 1],
        ["A", 2, 3],
        ["B", 3, 0],
    ];
    const cmp = compare(
        [0, 1, 2].map((field) => (row) => rows[row][field]),
        ["ascending", "descending", "descending"]
    );
    expect([0, 1, 2, 3].sort(cmp)).toEqual([2, 1, 0, 3]);
});

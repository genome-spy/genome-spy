import { expect, test } from "vitest";
import { packRows } from "../fromRows.js";
import { readRows } from "../tests/fixtures.js";
import { createSample } from "./sample.js";

test("samples independently per facet and preserves selected rows and files", () => {
    const first = packRows([{ v: 1 }, { v: 2 }], "first");
    const second = packRows([{ v: 3, extra: 9 }], "second");
    const third = packRows([{ v: 10 }, { v: 11 }, { v: 12 }], "third");
    const sample = createSample({ size: 2 }, () => 0.5);
    const result = sample.run(
        [
            { key: ["A"], blocks: [first, second] },
            { key: ["B"], blocks: [third] },
        ],
        {},
        {}
    );

    expect(readRows([result[0]])).toEqual([{ v: 1 }, { v: 3, extra: 9 }]);
    expect(result[0].blocks.map(({ file }) => file)).toEqual([
        "first",
        "second",
    ]);
    expect(readRows([result[1]])).toEqual([{ v: 10 }, { v: 12 }]);
});

import { expect, test } from "vitest";
import { composeColumns, readCell } from "./nestedColumns.js";

test("composition reuses leaf identities through interleaving and padding", () => {
    const a = [1, 2];
    const b = [1, 2];
    const inner = composeColumns([a, b], [0, 1, 0], [1, 0, -1]);
    const result = composeColumns([inner, a], [0, 1, 0, 0], [1, 0, 0, 2]);

    expect(result.sources).toHaveLength(3);
    expect(result.sources[0]).toBe(b);
    expect(result.sources[1]).toBe(a);
    expect(Array.from(result.rows, (_, i) => readCell(result, i))).toEqual([
        1,
        1,
        2,
        null,
    ]);
});

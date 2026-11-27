import { expect, test } from "vitest";
import { snapshot } from "../collector.js";
import { packRows } from "../fromRows.js";
import { createWindow } from "./window.js";

test.each([
    [
        [1, 2, 3],
        [2, 3, null],
        [null, 1, 2],
    ],
    [
        [3, 1, 2],
        [null, 2, 3],
        [2, null, 1],
    ],
])(
    "publishes neighbors in the original row order for %j",
    (input, lead, lag) => {
        const window = createWindow({
            type: "window",
            sort: { field: "pos" },
            ops: ["lead", "lag"],
            fields: ["pos", "pos"],
            as: ["pos", "previous"],
        });
        const block = packRows(
            input.map((pos) => ({ pos })),
            "positions"
        );
        const table = window.run([{ key: null, blocks: [block] }], {}, {});
        const result = snapshot(table, 1);

        expect(
            Array.from({ length: result.rowCount }, (_, i) => result.readRow(i))
        ).toEqual(lead.map((pos, i) => ({ pos, previous: lag[i] })));
        expect(block.columns.pos).toEqual(input);
        expect(table[0].blocks[0].file).toBe("positions");
    }
);

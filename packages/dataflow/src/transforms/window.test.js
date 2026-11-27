import { expect, test } from "vitest";
import { snapshot } from "../collector.js";
import { bindField } from "../fields.js";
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

test("keeps holes in columns written over a selection", () => {
    const window = createWindow({
        type: "window",
        ops: ["lead"],
        fields: ["pos"],
        as: ["next"],
    });
    const input = {
        ...packRows([{ pos: 1 }, { pos: 2 }, { pos: 3 }]),
        selection: Uint32Array.of(0, 2),
    };
    const [facet] = window.run([{ key: null, blocks: [input] }], {}, {});
    const read = bindField(facet.blocks[0], ["next"]);
    expect([read(0), read(2)]).toEqual([3, null]);
    expect(() => read(1)).toThrow('Invalid field "next"');
});

test("writes distinct results for repeated occurrences of a block", () => {
    const window = createWindow({
        type: "window",
        ops: ["row_number"],
        as: ["row"],
    });
    const block = packRows([{ pos: 7 }, { pos: 8 }], "source");
    const table = window.run([{ key: null, blocks: [block, block] }], {}, {});
    const result = snapshot(table, 1);

    expect(
        Array.from({ length: result.rowCount }, (_, i) => result.readRow(i).row)
    ).toEqual([1, 2, 3, 4]);
    expect(table[0].blocks.map(({ file }) => file)).toEqual([
        "source",
        "source",
    ]);
});

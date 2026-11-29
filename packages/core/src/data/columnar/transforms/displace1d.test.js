import { expect, test } from "vitest";
import { snapshot } from "../collector.js";
import { packRows } from "../fromRows.js";
import { createDisplace1D } from "./displace1d.js";

test("solves selected and dense blocks together using per-row lengths", () => {
    const selected = {
        ...packRows(
            [
                { pos: 99, length: 4 },
                { pos: 1, length: 4 },
            ],
            "first"
        ),
        selection: Uint32Array.of(1),
    };
    const dense = packRows([{ pos: 2, length: 4 }], "second");
    const displace = createDisplace1D({
        type: "displace1d",
        pos: "pos",
        length: "length",
    });

    const result = snapshot(
        displace.run([{ key: null, blocks: [selected, dense] }], {}, {}),
        1
    );
    expect(result.readRow(0).displacement).toBe(-1.5);
    expect(result.readRow(1).displacement).toBe(1.5);
});

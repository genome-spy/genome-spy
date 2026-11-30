import { expect, test } from "vitest";
import { createProject } from "./project.js";
import { packRows } from "../fromRows.js";
import { snapshot } from "../collector.js";

test("shares direct columns and projects nested and escaped fields", () => {
    const block = packRows(
        [{ id: 2, region: { start: 42 }, "value.dotted": 5 }],
        "file"
    );
    const project = createProject({
        fields: ["id", "region.start", "value\\.dotted"],
    });
    const output = project.run([{ key: ["A"], blocks: [block] }], {}, {});
    expect(output[0].blocks[0].columns.id).toBe(block.columns.id);
    expect(snapshot(output, 1).readRow(0)).toEqual({
        id: 2,
        "region.start": 42,
        "value.dotted": 5,
    });
    expect(() => createProject({ fields: ["id"], as: [] })).toThrow(
        /unequal lengths/
    );
});

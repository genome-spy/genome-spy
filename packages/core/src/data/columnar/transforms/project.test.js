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

test("excludes literal column names and preserves selected rows and buffers", () => {
    const block = {
        ...packRows(
            [{ id: 1 }, { id: 2, sample: { af: 0.3 }, "sample.af": 7 }],
            "file"
        ),
        selection: Uint32Array.of(1),
    };
    const input = [{ key: ["A"], blocks: [block] }];
    const project = createProject({ exclude: ["sample.af", "absent"] });
    const output = project.run(input, {}, {});

    expect(output[0].blocks[0]).toMatchObject({
        file: "file",
        selection: block.selection,
    });
    expect(output[0].blocks[0].columns.id).toBe(block.columns.id);
    expect(snapshot(output, 1).readRow(0)).toEqual({
        id: 2,
        sample: { af: 0.3 },
    });
    expect(snapshot(input, 1).readRow(0)["sample.af"]).toBe(7);
});

test("rejects mixing exclusion with selection or renaming", () => {
    expect(() => createProject({ fields: [], exclude: [] })).toThrow(/exclude/);
    expect(() => createProject({ exclude: [], as: [] })).toThrow(/exclude/);
    expect(() => createProject({})).toThrow(/requires either/);
});

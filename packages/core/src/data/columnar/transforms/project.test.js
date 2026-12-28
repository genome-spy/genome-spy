import { expect, test } from "vitest";
import { structColumn } from "../nestedColumns.js";
import { createCollect } from "./collect.js";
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

test("bounds nested output storage across interleaved file runs", () => {
    const blocks = [0, 1].map((offset) =>
        packRows(
            Array.from({ length: 16 }, (_, i) => ({
                x: i * 2 + offset,
                meta: { score: i },
            })),
            String(offset)
        )
    );
    const sorted = createCollect({ sort: { field: "x" } }).run(
        [{ key: null, blocks }],
        {},
        {}
    );
    const direct = createProject({ fields: ["x"] }).run(sorted, {}, {});
    expect(direct[0].blocks[0].columns.x).toBe(blocks[0].columns.x);
    const result = createProject({
        fields: ["x", "meta.score"],
        as: ["x", "score"],
    }).run(sorted, {}, {});
    const slots = result[0].blocks.reduce(
        (n, block) => n + block.columns.score.length,
        0
    );
    expect(slots).toBe(32);
    expect(snapshot(result, 1).readRow(13)).toEqual({ x: 13, score: 6 });
});

test("borrows a packed child even for a sparse selection", () => {
    const score = new Uint32Array(512);
    const block = {
        columns: { info: structColumn(512, { score }) },
        length: 512,
        selection: Uint32Array.of(42),
    };
    const [facet] = createProject({ fields: ["info.score"] }).run(
        [{ key: null, blocks: [block] }],
        {},
        {}
    );
    expect(facet.blocks[0].columns["info.score"]).toBe(score);
});

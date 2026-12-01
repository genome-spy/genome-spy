import {
    Column,
    tableFromArrays,
    tableFromColumns,
    tableToIPC,
} from "@uwdata/flechette";
import { assert, expect, test } from "vitest";
import arrow from "./arrow.js";
import { makeReplacementDictionaryStream } from "./arrow.test.fixture.js";
import { materializeRow, materializeRows } from "../columnar/block.js";
import { isDictionaryColumn } from "../columnar/dictionaryColumn.js";
import { createProject } from "../columnar/transforms/project.js";
import { createMergeFacets } from "../columnar/transforms/mergeFacets.js";

const columns = {
    sample: ["S1", "S2", "S3"],
    value: [1.5, null, 3.5],
    selected: [true, false, true],
};

test.each(/** @type {("file" | "stream")[]} */ (["file", "stream"]))(
    "parses Arrow IPC %s data",
    async (format) => {
        const ipc = tableToIPC(tableFromArrays(columns), { format });

        expect(await arrow(ipc)).toEqual([
            { sample: "S1", value: 1.5, selected: true },
            { sample: "S2", value: null, selected: false },
            { sample: "S3", value: 3.5, selected: true },
        ]);
    }
);

test("publishes Arrow batches as typed columns with row-equivalent nested values", async () => {
    const first = tableFromArrays({
        position: Int32Array.of(4, 7),
        bands: [[1, 3], null],
    });
    const second = tableFromArrays({
        position: Int32Array.of(10),
        bands: [[5]],
    });
    const ipc = tableToIPC(
        tableFromColumns(
            first.names.map((name, index) => [
                name,
                new Column([
                    ...first.getChildAt(index).data,
                    ...second.getChildAt(index).data,
                ]),
            ])
        ),
        { format: "file" }
    );
    const block = await arrow.readColumns(Uint8Array.from(ipc).buffer);
    assert(!Array.isArray(block));

    expect(block.columns.position).toEqual(Int32Array.of(4, 7, 10));
    expect(
        Array.from({ length: block.length }, (_, i) => materializeRow(block, i))
    ).toEqual(await arrow(ipc));
});

test("preserves replacement dictionaries across IPC batches and logical reads", async () => {
    const ipc = makeReplacementDictionaryStream();
    const blocks = await arrow.readColumns(ipc.buffer);
    assert(Array.isArray(blocks));
    assert(blocks.every(({ columns }) => isDictionaryColumn(columns.label)));
    expect(Array.from(materializeRows(blocks))).toEqual(await arrow(ipc));

    const project = createProject({ fields: ["label"], as: ["alias"] });
    const selected = { ...blocks[0], selection: Uint32Array.of(2, 1, 0) };
    const [
        {
            blocks: [projected],
        },
    ] = project.run([{ key: null, blocks: [selected] }], {}, {});
    expect(projected.columns.alias).toBe(blocks[0].columns.label);
    expect(Array.from(materializeRows([projected]))).toEqual([
        { alias: "a" },
        { alias: null },
        { alias: "b" },
    ]);

    const merge = createMergeFacets({ field: "position" });
    const [merged] = merge.run(
        blocks.map((block, i) => ({ key: [i], blocks: [block] })),
        {
            groups: [{ key: ["merged"], members: [[0], [1]] }],
        },
        {}
    );
    expect(
        Array.from(materializeRows(merged.blocks), ({ label }) => label)
    ).toEqual(["b", "a", null, "c", "a"]);
});

test("materializes mutable, enumerable row objects", async () => {
    const ipc = tableToIPC(tableFromArrays(columns), { format: "file" });
    const [row] = await arrow(ipc);

    row.derived = 42;

    expect(Object.keys(row)).toEqual([
        "sample",
        "value",
        "selected",
        "derived",
    ]);
    expect(structuredClone(row)).toEqual({
        sample: "S1",
        value: 1.5,
        selected: true,
        derived: 42,
    });
});

test("reads only the addressed bytes of an offset view", async () => {
    const ipc = tableToIPC(tableFromArrays(columns), { format: "file" });
    const padding = 13;
    const padded = new Uint8Array(padding + ipc.byteLength + padding);
    padded.set(ipc, padding);

    expect(
        await arrow(new Uint8Array(padded.buffer, padding, ipc.byteLength))
    ).toEqual([
        { sample: "S1", value: 1.5, selected: true },
        { sample: "S2", value: null, selected: false },
        { sample: "S3", value: 3.5, selected: true },
    ]);
});

test("requests binary response data", () => {
    expect(arrow.responseType).toBe("arrayBuffer");
});

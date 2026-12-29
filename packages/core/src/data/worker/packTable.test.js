import { assert, expect, test } from "vitest";
import { dictionaryColumn } from "../columnar/dictionaryColumn.js";
import { materializeRows } from "../columnar/block.js";
import {
    gatherLazyStrings,
    lazyStringColumn,
} from "../columnar/lazyStringColumn.js";
import { createAggregate } from "../columnar/transforms/aggregate.js";
import { createCollect } from "../columnar/transforms/collect.js";
import { createFlattenSequence } from "../columnar/transforms/flattenSequence.js";
import { createTablePacker } from "./packTable.js";
import { createTableProcessor } from "./tableRunner.js";

/** Exercise the real clone boundary across successive requests.
 * @param {number[]} outputs */
function workerReplies(outputs) {
    const run = createTableProcessor();
    /** @param {Partial<import("./tableRunner.js").TableInput>} input */
    return (input) => {
        const { outcome, transfer } = run({
            parameterUpdates: new Map(),
            sides: [],
            accepted: [],
            outputIndices: outputs,
            ...input,
        });
        expect(transfer.length).toBeGreaterThan(0);
        const wire = structuredClone(outcome, { transfer });
        assert(Array.isArray(wire));
        return wire.map((result) => {
            assert(result.status === "ready");
            return result.table[0].blocks[0];
        });
    };
}

test("worker replies compact shared typed views without detaching cached inputs", () => {
    const buffer = new ArrayBuffer(16 * 1024 * 1024);
    const x = new Uint32Array(buffer, 64, 512).fill(0xffffffff);
    const codes = new Uint8Array(buffer, 4096, x.length).fill(1);
    const validity = new Uint8Array(buffer, 8192, x.length / 8).fill(255);
    validity[0] = 0xfe;
    const label = dictionaryColumn(codes, ["A", "B"], validity);
    const block = { length: x.length, columns: { x, label } };
    const send = workerReplies([0, 1]);
    const [raw, derived] = send({
        parameterUpdates: new Map([[0, 1]]),
        table: [{ key: null, blocks: [block] }],
        recipe: {
            sideCount: 0,
            parameterCount: 1,
            outputs: [0, 1],
            steps: [
                {
                    parent: 0,
                    sides: {},
                    parameters: { delta: 0 },
                    operation: {
                        type: "formula",
                        expr: "datum.x + delta",
                        as: "y",
                    },
                },
            ],
        },
    });
    expect(derived.columns.x).toBe(raw.columns.x);
    assert(derived.columns.x instanceof Uint32Array);
    expect(derived.columns.x.buffer.byteLength).toBe(x.byteLength);
    assert(raw.columns.label.kind === "dictionary");
    expect(raw.columns.label.codes.buffer.byteLength).toBe(codes.byteLength);
    expect(raw.columns.label.validity.buffer.byteLength).toBe(
        validity.byteLength
    );
    expect(Array.from(materializeRows([derived]).take(2))).toEqual([
        { x: 0xffffffff, label: null, y: 2 ** 32 },
        { x: 0xffffffff, label: "B", y: 2 ** 32 },
    ]);
    const [, replay] = send({ parameterUpdates: new Map([[0, 2]]) });
    expect(materializeRows([replay]).next().value).toMatchObject({
        y: 2 ** 32 + 1,
    });
    expect(buffer.byteLength).toBe(16 * 1024 * 1024);
});

test("a partial set of interleaved runs keeps one shared selection buffer", () => {
    const order = new Uint32Array(65536);
    const columns = { x: [1] };
    const blocks = Array.from({ length: 1024 }, (_, i) => ({
        columns,
        length: 1,
        selection: order.subarray(i, i + 1),
    }));
    const { pack, transfer, finish } = createTablePacker();
    const [facet] = pack([{ key: null, blocks }]);
    finish();
    const wire = structuredClone(facet.blocks, { transfer });
    expect(new Set(wire.map((b) => b.selection.buffer)).size).toBe(1);
});

test("a wide sibling keeps one shared backing across exports", () => {
    const full = new Uint32Array(65536);
    const x = full.subarray(8, 10);
    const facets = [x, full].map((values) => [
        { length: values.length, columns: { values } },
    ]);
    const { pack, transfer, finish } = createTablePacker();
    const tables = facets.map((blocks) => pack([{ key: null, blocks }]));
    finish();
    const [small, large] = structuredClone(tables, { transfer }).map(
        ([facet]) => facet.blocks[0].columns.values
    );
    assert(small instanceof Uint32Array && large instanceof Uint32Array);
    expect(small.buffer).toBe(large.buffer);
    expect(small.byteOffset).toBe(x.byteOffset);
});

test("a worker reply keeps sequence storage and per-block position widths", () => {
    const sequence = "ACTG".repeat(256);
    const blocks = [0, 0.5].map((start) => ({
        length: 1,
        columns: { sequence: [sequence], start: [start] },
    }));
    const flatten = createFlattenSequence({
        start: "start",
        as: ["pos", "base"],
    });
    const expanded = flatten.run([{ key: null, blocks }], {}, {});
    const { pack, transfer } = createTablePacker();
    const [facet] = structuredClone(pack(expanded), { transfer });
    const [compact, wide] = facet.blocks;
    expect(compact.columns.pos).toBeInstanceOf(Uint32Array);
    expect(wide.columns.pos).toBeInstanceOf(Float64Array);
    expect(compact.columns.sequence).toMatchObject({
        dictionary: [sequence],
        codes: expect.any(Uint8Array),
    });
});

test("packed strings widen beyond 256 levels and still group in selection order", () => {
    const length = 8192;
    const labels = Array.from({ length: 300 }, (_, i) =>
        i ? "sample" + i : null
    );
    const sample = Array.from({ length }, (_, i) => labels[i % labels.length]);
    // Compact the reversed selection before assigning codes.
    const selection = Uint32Array.from({ length: 3000 }, (_, i) => 2999 - i);
    const block = { length, columns: { sample }, selection };
    const { pack, transfer } = createTablePacker();
    const wire = structuredClone(pack([{ key: null, blocks: [block] }]), {
        transfer,
    });
    expect(wire[0].blocks[0].columns.sample).toMatchObject({
        codes: expect.any(Uint16Array),
    });

    const count = createAggregate({ groupby: ["sample"] });
    const [result] = count.run(wire, {}, {});
    expect(Array.from(materializeRows(result.blocks))).toEqual(
        labels.toReversed().map((sample) => ({ sample, count: 10 }))
    );
});

test("skips dictionaries when the codes would outweigh the repeated text", () => {
    const length = 4096;
    const label = Array.from({ length }, (_, i) =>
        i < 300 ? "sample" + i : ""
    );
    // A lone boolean must not override the byte budget for the entire column.
    const mixed = [false, ...label.slice(1)];
    const block = { length, columns: { label, mixed } };
    const [facet] = createTablePacker().pack([{ key: null, blocks: [block] }]);
    expect(facet.blocks[0].columns.label).toBe(label);
    expect(facet.blocks[0].columns.mixed).toBe(mixed);
});

test("keeps sparse, signed-zero and high-cardinality optional numbers plain", () => {
    const length = 4096;
    const values = Array.from({ length }, (_, i) => (i % 2 ? 0 : undefined));
    const sparse = values.slice();
    delete sparse[100];
    const signed = values.with(700, -0);
    const unique = values.map((v, i) => (v === undefined ? v : i));
    const columns = { sparse, signed, unique };
    const [facet] = createTablePacker().pack([
        { key: null, blocks: [{ length, columns }] },
    ]);
    for (const [name, values] of Object.entries(columns))
        expect(facet.blocks[0].columns[name]).toBe(values);
});

test("a packed reply preserves logical rows and leaves the worker's cached columns reusable", () => {
    const length = 4096;
    const values = Array.from({ length }, (_, i) => i + 0.25);
    const sparse = values.slice();
    delete sparse[8];
    // The narrower selection excludes the only value that needs Float64.
    const positions = values.map((_, i) => 0xffffffff - i);
    positions[800] = -0;
    const label = lazyStringColumn(2, {
        read: (i) => ["A", "B"][i],
        decodeAll: () => ["A", "B"],
    });
    const columns = {
        x: values,
        positions,
        quality: Uint8Array.from(values),
        group: values.map((_, i) => (i % 2 ? "left" : null)),
        optional: values.map((_, i) => [undefined, null, 7, -0.5][i % 4]),
        active: values.map((_, i) => [null, true, false][i % 3]),
        label: gatherLazyStrings(
            label,
            values.map((_, i) => (i % 3) - 1)
        ),
        sparse,
    };
    // Two branches share a selection, the third narrows it. Include a repeated row.
    const selection = Uint32Array.from(
        { length: 1025 },
        (_, i) => (1024 - i) % 1024
    );
    const block = { length, columns, selection, file: { name: "one" } };
    const expected = Array.from(materializeRows([block]));
    const send = workerReplies([0, 1, 2]);

    const [all, alias, filtered] = send({
        table: [{ key: null, blocks: [block] }],
        recipe: {
            parameterCount: 0,
            sideCount: 0,
            outputs: [0, 1, 2],
            steps: [
                {
                    parent: 0,
                    parameters: {},
                    sides: {},
                    operation: { type: "project", fields: ["x"] },
                },
                {
                    parent: 0,
                    parameters: {},
                    sides: {},
                    operation: { type: "filter", expr: "datum.x < 600" },
                },
            ],
        },
    });
    expect(all.length).toBe(selection.length);
    expect(all.columns.positions).toBeInstanceOf(Float64Array);
    expect(filtered.columns.positions).toBeInstanceOf(Uint32Array);
    expect(all.columns.quality).toBeInstanceOf(Uint8Array);
    expect(all.columns.optional.kind).toBe("dictionary");
    expect(all.columns.active.kind).toBe("dictionary");
    expect(all.file).toEqual(block.file);
    expect(all.columns.x).toBe(alias.columns.x);
    expect(Array.from(materializeRows([all]))).toStrictEqual(expected);
    expect(Array.from(materializeRows([filtered]))).toStrictEqual(
        expected.filter((row) => Number(row.x) < 600)
    );

    // A discarded reply can require the same exports again without fresh input.
    const [retry] = send({});
    expect(Array.from(materializeRows([retry]))).toStrictEqual(expected);
});

test("projection skips lazy decoding and preserves sparse rows and summary keys", () => {
    const length = 2048;
    const unused = lazyStringColumn(length, {
        read: () => {
            throw Error("Unexpected read");
        },
        decodeAll: () => {
            throw Error("Unexpected decode");
        },
    });
    const x = Uint32Array.from({ length }, (_, i) => i);
    const columns = { x, end: x.map((i) => i + 1), unused };
    const selection = Uint32Array.from({ length: 600 }, (_, i) => 2 * i);
    const { pack, domains, indexes, transfer } = createTablePacker();
    const table = pack(
        [{ key: null, blocks: [{ length, columns, selection }] }],
        {
            domains: [{ field: "x", type: "quantitative", finite: true }],
            index: { x: "x", x2: "end", domain: [0, length] },
            projection: { named: false, fields: new Set(["x", "end"]) },
        }
    );
    // Small blocks bypass compaction, including when no columns survive.
    const small = {
        length: 2,
        columns: { unused: gatherLazyStrings(unused, [0, 1]) },
    };
    const empty = pack([{ key: null, blocks: [small] }], {
        domains: [],
        projection: { named: false, fields: new Set() },
    });
    const wire = globalThis.structuredClone(
        { table, domains, indexes, empty },
        { transfer }
    );
    const blocks = wire.table[0].blocks;
    expect(wire.domains.get(wire.table)[0].values).toEqual([0, 1198]);
    expect(wire.indexes.get(blocks).bins.bounds.length).toBeGreaterThan(0);
    expect(blocks[0].columns.x).toEqual(selection);
    expect(Array.from(materializeRows(wire.empty[0].blocks))).toEqual([{}, {}]);
    expect(x.length).toBe(length);
});

test("only runs with missing logical cells need diagnostic columns", () => {
    const columns = { label: ["a", "b"], extra: [1, 2, 3] };
    const blocks = [[0, 1], [2]].map((rows) => ({
        length: 3,
        columns,
        selection: new Uint32Array(rows),
    }));
    const [facet] = createTablePacker().pack([{ key: null, blocks }], {
        domains: [],
        projection: { named: false, fields: new Set(["label"]) },
    });
    expect(facet.blocks[0].columns).not.toHaveProperty("extra");
    expect(facet.blocks[1].columns).toHaveProperty("extra");
});

test("sorting interleaved files shares packed columns across runs", () => {
    const length = 1024;
    const blocks = [0, 1].map((file) => ({
        file,
        length,
        columns: {
            x: Uint32Array.from({ length }, (_, i) => 2 * i + file),
            label: new Array(length).fill("file" + file),
            _extra: new Array(length).fill("drop"),
        },
    }));
    const sort = createCollect({ sort: { field: "x" } });
    const sorted = sort.run([{ key: null, blocks }], {}, {});
    const { pack, transfer } = createTablePacker();
    const [facet] = globalThis.structuredClone(
        pack(sorted, {
            domains: [],
            projection: { named: true, fields: new Set() },
        }),
        { transfer }
    );

    // Each run has one row. Sending each field separately would create
    // thousands of transfers and lose sharing between runs of the same file.
    expect(transfer.length).toBeLessThanOrEqual(4);
    expect(new Set(facet.blocks.map((b) => b.columns)).size).toBe(2);
    expect(facet.blocks.map((b) => b.file)).toEqual(
        Array.from({ length: 2 * length }, (_, i) => i % 2)
    );
    expect(Array.from(materializeRows(facet.blocks))).toEqual(
        Array.from(materializeRows(sorted[0].blocks), ({ x, label }) => ({
            x,
            label,
        }))
    );
});

test("sparse worker replies read only selected labels and preserve aliases", () => {
    const length = 4096;
    const values = Array.from({ length }, (_, i) => "feature-" + i);
    const label = lazyStringColumn(length, {
        read: (i) => values[i],
        decodeAll: () => {
            throw Error("unexpected full decode");
        },
    });
    const validity = new Uint8Array(length / 8).fill(255);
    validity[0] = 0xfd;
    const dictionary = dictionaryColumn(
        Uint16Array.from(values, (_, i) => i),
        values,
        validity
    );
    const selection = Uint32Array.of(42, 1, 42);
    const source = {
        length,
        columns: { label, alias: label, dictionary },
        selection,
    };
    const small = {
        length: 2,
        columns: { label: gatherLazyStrings(label, [3, -1]) },
    };
    const { pack, finish, transfer } = createTablePacker();
    const table = pack([{ key: null, blocks: [source, small] }]);
    finish();
    const [first, second] = structuredClone(table, { transfer })[0].blocks;
    expect(first.columns.alias).toBe(first.columns.label);
    const { label: sent, dictionary: encoded } = first.columns;
    assert(sent.kind === "lazyString" && encoded.kind === "dictionary");
    expect(encoded.dictionary).toEqual(["feature-42"]);
    expect(sent.backing.length).toBe(4);
    expect(Array.from(materializeRows([first, second]))).toEqual(
        Array.from(materializeRows([source, small]))
    );
    expect(label.backing.data).toHaveProperty("read");
});

test("a dense export keeps its shared string backing in the same reply", () => {
    const length = 2048;
    const label = lazyStringColumn(length, new Array(length).fill("value"));
    const { pack, finish, transfer } = createTablePacker();
    const tables = [Uint32Array.of(42), undefined].map((selection) =>
        pack([
            { key: null, blocks: [{ length, columns: { label }, selection }] },
        ])
    );
    finish();
    const [small, full] = structuredClone(tables, { transfer }).map(
        ([facet]) => facet.blocks[0].columns.label
    );
    assert(small.kind === "lazyString" && full.kind === "lazyString");
    expect(small.backing).toBe(full.backing);
});

import { expect, test } from "vitest";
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

test.each([0, 0.5])(
    "a worker reply keeps sequence storage and positions starting at %d",
    (start) => {
        const sequence = "ACTG".repeat(256);
        const block = {
            length: 1,
            columns: { sequence: [sequence], start: [start] },
        };
        const flatten = createFlattenSequence({
            start: "start",
            as: ["pos", "base"],
        });
        const expanded = flatten.run([{ key: null, blocks: [block] }], {}, {});
        const { pack, transfer } = createTablePacker();
        const [facet] = structuredClone(pack(expanded), { transfer });
        expect(facet.blocks[0].columns.pos).toBeInstanceOf(
            start === 0 ? Uint32Array : Float64Array
        );
        expect(facet.blocks[0].columns.sequence).toMatchObject({
            dictionary: [sequence],
            codes: expect.any(Uint8Array),
        });
    }
);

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
    const block = { length, columns: { label } };
    const [facet] = createTablePacker().pack([{ key: null, blocks: [block] }]);
    expect(facet.blocks[0].columns.label).toBe(label);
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
    const run = createTableProcessor();
    /** @param {Partial<import("./tableRunner.js").TableInput>} input */
    function send(input) {
        const { outcome, transfer } = run({
            parameterUpdates: new Map(),
            sides: [],
            accepted: [],
            outputIndices: [0, 1, 2],
            ...input,
        });
        expect(transfer.length).toBeGreaterThan(0);
        const wire = globalThis.structuredClone(outcome, { transfer });
        if (!Array.isArray(wire)) throw Error("Expected table outputs");
        return wire.map((result) => {
            if (result.status !== "ready")
                throw Error("Expected a ready table");
            return result.table[0].blocks[0];
        });
    }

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

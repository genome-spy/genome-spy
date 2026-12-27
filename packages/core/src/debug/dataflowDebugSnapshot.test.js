import { describe, expect, onTestFinished, test, vi } from "vitest";
import { dictionaryColumn } from "../data/columnar/dictionaryColumn.js";
import * as block from "../data/columnar/block.js";
import * as nested from "../data/columnar/nestedColumns.js";
import "../data/formats/parquet.js";
import { createTestEmbed } from "../view/embedTestUtils.js";
import { createDataflowDebugSnapshot } from "./dataflowDebugSnapshot.js";

/**
 * @param {import("../view/view.js").default} view
 */
function inspectDataflow(view) {
    const ids = new Map();
    return createDataflowDebugSnapshot(view.context.dataFlow, {
        getDebugId: (object) => {
            if (!ids.has(object)) ids.set(object, String(ids.size));
            return ids.get(object);
        },
        rootView: view,
    });
}

describe("createDataflowDebugSnapshot", () => {
    test("counts shared typed views once per field without reading lazy values", () => {
        const x = Uint32Array.of(10, 20);
        const decoder = { read: vi.fn(), decodeAll: vi.fn() };
        const lazy = {
            kind: "lazyString",
            length: 2,
            backing: { data: decoder },
        };
        // Separate wrappers can reference the same slice of a larger buffer.
        const codes = new Uint8Array(64).subarray(0, 2);
        const blocks = [1, 0].map((row) => ({
            length: 2,
            columns: { x, label: lazy, ref: dictionaryColumn(codes, ["A"]) },
            selection: Uint32Array.of(row),
        }));
        const wide = { length: 1, columns: { x: Float64Array.of(0.5) } };
        const columnarBinding = {
            *debugNodes() {
                yield {
                    handle: Symbol("test"),
                    kind: "transform",
                    identity: {},
                    domainSensitiveScaleChannels: ["x"],
                    table: [{ key: ["group"], blocks: [...blocks, wide] }],
                };
            },
        };
        const { nodes } = createDataflowDebugSnapshot(undefined, {
            rootView: /** @type {any} */ ({ context: { columnarBinding } }),
            getDebugId: () => "test",
            includeValues: false,
        });
        expect(nodes[0].fields.storage).toEqual([
            { field: "x", type: "Uint32Array", bytes: 8 },
            { field: "x", type: "Float64Array", bytes: 8 },
            { field: "label", type: "lazyString" },
            { field: "ref", type: "Uint8Array codes", bytes: 2 },
        ]);
        expect(decoder.read).not.toHaveBeenCalled();
        expect(decoder.decodeAll).not.toHaveBeenCalled();
    });

    test("summarizes columnar dataflow nodes and publications", async () => {
        const { root: view } = await createTestEmbed({
            data: { values: [{ x: 1 }, { x: 2 }] },
            transform: [{ type: "filter", expr: "datum.x > 1" }],
            mark: "point",
            encoding: {
                x: { field: "x", type: "quantitative" },
            },
        });

        const snapshot = inspectDataflow(view);

        const source = snapshot.nodes.find(
            (node) => node.id === snapshot.sourceIds[0]
        );
        const filter = snapshot.nodes.find((node) => node.label === "filter");
        const collector = snapshot.nodes.find(
            (node) => node.label === "collect"
        );
        expect(snapshot.collectorCount).toBe(1);
        expect(filter).toMatchObject({
            parentId: source.id,
            viewPath: "viewRoot",
            params: { expr: "datum.x > 1" },
            count: 1,
            first: { x: 2 },
            completed: true,
        });
        expect(collector).toMatchObject({
            viewPath: "viewRoot",
            completed: true,
        });
    });

    test("reports the footer and Project aliases for a zero-row publication", async () => {
        // A Parquet file with the integer fields x and y and no row groups.
        const parquet = Uint8Array.from(
            atob(
                "UEFSMRUCGTw1ABgNZHVja2RiX3NjaGVtYRUEABUCJQIYAXglIgAVAiUCGAF5JSIAFgAZDCgoRHVja0RCIHZlcnNpb24gdjEuNS4wIChidWlsZCAzYTM5NjdhYTgxKRksHAAAHAAAAGMAAABQQVIx"
            ),
            (character) => character.charCodeAt(0)
        );
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => new Response(parquet))
        );
        onTestFinished(() => {
            vi.unstubAllGlobals();
        });
        const { root } = await createTestEmbed({
            data: { url: "https://example.test/empty.parquet" },
            transform: [{ type: "project", fields: ["x"], as: ["ordinate"] }],
            mark: "point",
            encoding: { x: { field: "ordinate", type: "quantitative" } },
        });

        let nextId = 0;
        const snapshot = createDataflowDebugSnapshot(root.context.dataFlow, {
            rootView: root,
            getDebugId: () => String(++nextId),
            includeValues: false,
        });
        const source = snapshot.nodes.find(
            (node) => node.id === snapshot.sourceIds[0]
        );
        const project = snapshot.nodes.find((node) => node.label === "project");
        expect(source).toMatchObject({
            completed: true,
            count: 0,
            fields: {
                available: ["x", "y"],
                loaded: [],
                complete: true,
                requested: [["x"]],
                files: [{ declared: ["x", "y"], loaded: [] }],
            },
        });
        expect(project.fields).toMatchObject({
            available: ["ordinate"],
            complete: true,
        });
    });

    test("reports only guaranteed fields before any blocks arrive", async () => {
        await createTestEmbed(
            {
                data: { values: [] },
                transform: [
                    { type: "alignmentMismatches", copyFields: [] },
                    { type: "fold", fields: ["base", "refBase"] },
                    { type: "aggregate", groupby: ["key"] },
                ],
                mark: "point",
            },
            {
                onDataFlowBuilt(flow) {
                    const { nodes } = inspectDataflow(flow.dataSources[0].view);
                    /** @param {string} label */
                    const fields = (label) =>
                        nodes.find((node) => node.label === label).fields;
                    const { available } = fields("alignmentMismatches");
                    expect(available).toContain("base");
                    expect(available).not.toContain("baseQuality");
                    expect(fields("fold")).toMatchObject({
                        available: ["key", "value"],
                        complete: false,
                    });
                    expect(fields("aggregate")).toMatchObject({
                        available: ["key", "count"],
                        complete: true,
                    });
                },
            }
        );
    });

    test("inspects published columns without materializing first rows", async () => {
        const { root } = await createTestEmbed({
            data: { values: [{ x: 1 }, { x: 2, extra: "later" }] },
            layer: [
                {
                    transform: [{ type: "project", fields: ["x"] }],
                    mark: "point",
                    encoding: { x: { field: "x", type: "quantitative" } },
                },
            ],
        });
        const materialize = vi.spyOn(block, "materializeRow");
        onTestFinished(() => materialize.mockRestore());
        let nextId = 0;
        const snapshot = createDataflowDebugSnapshot(root.context.dataFlow, {
            rootView: root,
            getDebugId: () => String(++nextId),
            includeValues: false,
        });
        const source = snapshot.nodes.find(
            (node) => node.id === snapshot.sourceIds[0]
        );
        expect(source.fields).toMatchObject({
            available: ["x", "extra"],
            loaded: ["x", "extra"],
            complete: false,
            requested: null,
        });
        expect(source.first).toBeNull();
        expect(source.params).toBeUndefined();
        expect(materialize).not.toHaveBeenCalled();
    });

    test("previews a prefix of a list row before fieldless flatten", async () => {
        const rows = Array.from({ length: 10 }, (_, x) => ({ x: x + 1 }));
        const { root: view } = await createTestEmbed({
            data: { values: [rows, [{ x: 11 }]] },
            transform: [{ type: "flatten" }],
            mark: "point",
            encoding: {
                x: { field: "x", type: "quantitative" },
            },
        });

        const readCell = vi.spyOn(nested, "readCell");
        onTestFinished(() => readCell.mockRestore());

        const snapshot = inspectDataflow(view);
        expect(
            snapshot.nodes.find((node) => node.id === snapshot.sourceIds[0])
        ).toMatchObject({
            first: [...rows.slice(0, 8), "... 2 more items"],
            count: 2,
        });
        expect(readCell).not.toHaveBeenCalledWith(
            expect.objectContaining({ kind: "list" }),
            expect.any(Number)
        );
        expect(
            snapshot.nodes.find((node) => node.label === "flatten")
        ).toMatchObject({ first: { x: 1 }, count: 11 });
    });
});

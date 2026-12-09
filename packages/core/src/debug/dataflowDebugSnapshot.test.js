import { describe, expect, onTestFinished, test, vi } from "vitest";
import * as block from "../data/columnar/block.js";
import "../data/formats/parquet.js";
import { createTestEmbed } from "../view/embedTestUtils.js";
import { createDataflowDebugSnapshot } from "./dataflowDebugSnapshot.js";

describe("createDataflowDebugSnapshot", () => {
    test("summarizes columnar dataflow nodes and publications", async () => {
        const { root: view } = await createTestEmbed({
            data: { values: [{ x: 1 }, { x: 2 }] },
            transform: [{ type: "filter", expr: "datum.x > 1" }],
            mark: "point",
            encoding: {
                x: { field: "x", type: "quantitative" },
            },
        });

        const ids = new WeakMap();
        let nextId = 0;
        const snapshot = createDataflowDebugSnapshot(view.context.dataFlow, {
            getDebugId: (object) => {
                if (!ids.has(object)) {
                    nextId += 1;
                    ids.set(object, "d" + String(nextId));
                }
                return ids.get(object);
            },
            rootView: view,
        });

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
});

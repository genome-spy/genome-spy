import { describe, expect, test } from "vitest";
import { createTestEmbed } from "../view/embedTestUtils.js";
import { createDataflowDebugSnapshot } from "./dataflowDebugSnapshot.js";

describe("createDataflowDebugSnapshot", () => {
    test.each([false, true])(
        "summarizes dataflow nodes and publications (columnar=%s)",
        async (columnar) => {
            const { root: view } = await createTestEmbed(
                {
                    data: { values: [{ x: 1 }, { x: 2 }] },
                    transform: [{ type: "filter", expr: "datum.x > 1" }],
                    mark: "point",
                    encoding: {
                        x: { field: "x", type: "quantitative" },
                    },
                },
                { columnar }
            );

            const ids = new WeakMap();
            let nextId = 0;
            const snapshot = createDataflowDebugSnapshot(
                view.context.dataFlow,
                {
                    getDebugId: (object) => {
                        if (!ids.has(object)) {
                            nextId += 1;
                            ids.set(object, "d" + String(nextId));
                        }
                        return ids.get(object);
                    },
                    rootView: view,
                }
            );

            const source = snapshot.nodes.find(
                (node) => node.id === snapshot.sourceIds[0]
            );
            const filter = snapshot.nodes.find(
                (node) => node.label === "filter"
            );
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
        }
    );
});

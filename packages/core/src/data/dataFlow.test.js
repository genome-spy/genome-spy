import { expect, test } from "vitest";
import DataFlow from "./dataFlow.js";
import DataSource from "./sources/dataSource.js";
import FlowNode from "./flowNode.js";

test("removes a loader and disposes its publication sink", () => {
    const flow = new DataFlow();
    const source = new DataSource(/** @type {any} */ ({}));
    const sink = new FlowNode();
    const sibling = new DataSource(/** @type {any} */ ({}));
    source.addChild(sink);
    flow.addDataSource(source);
    flow.addDataSource(sibling);

    flow.removeDataSource(source);

    expect(source.disposed).toBe(true);
    expect(sink.disposed).toBe(true);
    expect(sibling.disposed).toBe(false);
    expect(flow.dataSources).toEqual([sibling]);
});

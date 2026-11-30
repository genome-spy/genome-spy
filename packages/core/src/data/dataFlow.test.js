import { expect, test, vi } from "vitest";
import DataFlow from "./dataFlow.js";
import DataSource from "./sources/dataSource.js";

test("removes a loader, releases its resources, and disconnects publication", () => {
    const flow = new DataFlow();
    const source = new DataSource(/** @type {any} */ ({}));
    const observe = vi.fn();
    const dispose = vi.fn();
    const sibling = new DataSource(/** @type {any} */ ({}));
    source.connectPublication(observe);
    source.registerDisposer(dispose);
    source.complete();
    expect(observe).toHaveBeenCalledOnce();
    flow.addDataSource(source);
    flow.addDataSource(sibling);

    flow.removeDataSource(source);

    expect(source.disposed).toBe(true);
    expect(dispose).toHaveBeenCalledOnce();
    source.complete();
    expect(observe).toHaveBeenCalledOnce();
    expect(sibling.disposed).toBe(false);
    expect(flow.dataSources).toEqual([sibling]);
});

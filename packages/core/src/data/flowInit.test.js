import { expect, test, vi } from "vitest";
import { loadDataSourceOnce } from "./flowInit.js";
import { createTestEmbed } from "../view/embedTestUtils.js";

test("deduplicates concurrent loads of a shared source", async () => {
    const { root, context } = await createTestEmbed({
        datasets: { points: [{ value: 1 }] },
        hconcat: [
            { data: { name: "points" }, mark: "point" },
            { data: { name: "points" }, mark: "rect" },
        ],
    });
    const [source] = context.dataFlow.dataSources;
    const load = vi.spyOn(source, "load");
    expect(context.dataFlow.dataSources).toHaveLength(1);

    await Promise.all([loadDataSourceOnce(source), loadDataSourceOnce(source)]);

    expect(load).toHaveBeenCalledOnce();
    expect(
        root.getDescendants().filter((view) => view.getDataSource() === source)
    ).toHaveLength(2);
});

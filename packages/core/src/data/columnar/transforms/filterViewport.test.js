import { expect, onTestFinished, test } from "vitest";
import { createHeadlessEngine } from "../../../genomeSpy/headlessBootstrap.js";
import { getRequiredScaleResolution } from "../../../scales/scaleResolutionTestUtils.js";
import { packRows } from "../fromRows.js";
import { readRows } from "../tests/fixtures.js";
import { createFilterViewport, windowInput } from "./filterViewport.js";

test("keeps overlapping intervals in logical order across exact edges", () => {
    const operator = createFilterViewport({
        type: "filterViewport",
        windowSize: 10,
        start: "a",
        end: "b",
    });
    const block = packRows(
        [
            { a: 20, b: 25 },
            { a: 1, b: 30 },
            { a: 3, b: 10 },
            { a: 18, b: 23 },
        ],
        "file"
    );
    const selection = Uint32Array.of(3, 0, 1, 2, 3);
    const input = [{ key: ["facet"], blocks: [{ ...block, selection }] }];
    const values = { [windowInput]: [10, 20] };
    const output = operator.run(input, values, {});
    expect(readRows(output).map((row) => row.a)).toEqual([18, 1, 18]);
    expect(output[0].key).toEqual(["facet"]);
    expect(output[0].blocks[0].file).toBe("file");
});

test("reuses aligned windows until the viewport leaves or the size changes", async () => {
    const values = [9, 10, 19, 20, 39, 40, 49, 50].map((pos) => ({ pos }));
    const { view } = await createHeadlessEngine({
        params: [{ name: "size", value: 10 }],
        data: { values },
        transform: [
            {
                type: "filterViewport",
                start: "pos",
                windowSize: { expr: "size" },
            },
        ],
        mark: "point",
        encoding: {
            x: {
                field: "pos",
                type: "index",
                scale: { domain: [0, 99], reverse: true },
            },
        },
    });
    onTestFinished(() => view.disposeSubtree());

    const x = getRequiredScaleResolution(view, "x");
    const rows = () =>
        Array.from(view.getDataReadout().getData(), (row) => row.pos);

    expect(rows()).toEqual([]);
    await x.zoomTo([20, 29]);
    expect(rows()).toEqual([20]);
    await x.zoomTo([22, 31]);
    expect(rows()).toEqual([20, 39]);
    await x.zoomTo([30, 31]);
    expect(rows()).toEqual([20, 39]);

    view.paramRuntime.setValue("size", NaN);
    view.paramRuntime.flushNow();
    expect(rows()).toEqual([]);
    view.paramRuntime.setValue("size", 10);
    view.paramRuntime.flushNow();
    expect(rows()).toEqual([39]);

    view.paramRuntime.setValue("size", 5);
    view.paramRuntime.flushNow();
    expect(rows()).toEqual([]);
    const source =
        /** @type {import("../../sources/inlineSource.js").default} */ (
            view.getDataSource()
        );
    source.updateDynamicData([{ pos: 31 }, { pos: 35 }]);
    expect(rows()).toEqual([31]);
    await x.zoomTo([0, 99]);
    expect(rows()).toEqual([]);
    expect(x.getDomain()).toEqual([0, 100]);
});

test.each(
    /** @type {import("../../../spec/scale.js").Scale[]} */ ([
        {},
        { domain: [0, { expr: "99" }] },
        { domain: [0, 99], zoom: { extent: "data" } },
    ])
)(
    "rejects a nonliteral domain or data-derived navigation with %o",
    async (scale) => {
        await expect(
            createHeadlessEngine({
                data: { values: [{ pos: 1 }] },
                transform: [
                    { type: "filterViewport", start: "pos", windowSize: 10 },
                ],
                mark: "point",
                encoding: { x: { field: "pos", type: "index", scale } },
            })
        ).rejects.toThrow(/independent scale domain/);
    }
);

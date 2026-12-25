import { expect, onTestFinished, test } from "vitest";
import { createHeadlessEngine } from "../../../genomeSpy/headlessBootstrap.js";
import { compileExpression } from "../../../paramRuntime/expressionCompiler.js";
import { packRows } from "../fromRows.js";
import { readRows, runRows } from "../tests/fixtures.js";
import { createSample } from "./sample.js";

test("samples independently per facet and preserves selected rows and files", () => {
    const first = packRows([{ v: 1 }, { v: 2 }], "first");
    const second = packRows([{ v: 3, extra: 9 }], "second");
    const third = packRows([{ v: 10 }, { v: 11 }, { v: 12 }], "third");
    const sample = createSample({ size: 2 }, undefined, () => 0.5);
    const result = sample.run(
        [
            { key: ["A"], blocks: [first, second] },
            { key: ["B"], blocks: [third] },
        ],
        {},
        {}
    );

    expect(readRows([result[0]])).toEqual([{ v: 1 }, { v: 3, extra: 9 }]);
    expect(result[0].blocks.map(({ file }) => file)).toEqual([
        "first",
        "second",
    ]);
    expect(readRows([result[1]])).toEqual([{ v: 10 }, { v: 12 }]);
});

test("resamples when a size expression's parameter changes", async () => {
    const { view } = await createHeadlessEngine({
        params: [{ name: "limit", value: 1 }],
        data: { values: [{ v: 1 }, { v: 2 }, { v: 3 }, { v: 4 }] },
        transform: [{ type: "sample", size: { expr: "limit + 1" } }],
        mark: "point",
    });
    onTestFinished(() => view.disposeSubtree());
    const rows = () =>
        Array.from(view.getDataReadout().getData(), ({ v }) => v);
    expect(rows()).toHaveLength(2);

    view.paramRuntime.setValue("limit", 2);
    await view.paramRuntime.whenPropagated();
    expect(rows()).toHaveLength(3);

    view.paramRuntime.setValue("limit", 4);
    await view.paramRuntime.whenPropagated();
    expect(rows()).toEqual([1, 2, 3, 4]);
});

test("defaults to 500 rows only when size is omitted", () => {
    const rows = Array.from({ length: 501 }, (_, v) => ({ v }));
    expect(runRows(createSample(), rows)).toHaveLength(500);

    for (const size of [0, { expr: "0" }]) {
        const sample = createSample({ size }, compileExpression);
        expect(() => runRows(sample, rows)).toThrow(
            "Sample size must be a positive integer."
        );
    }
});

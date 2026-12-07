import { expect, test, vi } from "vitest";
import { bindField, getDenseFlatColumn } from "./fields.js";
import { lazyStringColumn } from "./lazyStringColumn.js";
import { gatherColumn, hasCell } from "./nestedColumns.js";
import { createCollect } from "./transforms/collect.js";
import { createFormula } from "./transforms/formula.js";
import { compileExpression } from "../../paramRuntime/expressionCompiler.js";

test("decodes selected sort keys once and shares the decoded backing after a full sort", () => {
    const values = ["last", null, "first", "middle"];
    const decodeAll = vi.fn(() => values);
    const decode = vi.fn((row) => values[row]);
    const label = lazyStringColumn(values.length, { read: decode, decodeAll });
    const block = { length: values.length, columns: { label } };
    /** @type {import("./block.js").Table} */
    const input = [{ key: null, blocks: [block] }];
    const gather = gatherColumn(label, [2, -1, 2, 1]);
    const bound = bindField(
        { length: gather.length, columns: { label: gather } },
        ["label"]
    );
    const sort = createCollect({ sort: { field: "label", numeric: false } });
    const [selected] = sort.run(
        [
            {
                key: null,
                blocks: [{ ...block, selection: Uint32Array.of(2, 0, 2) }],
            },
        ],
        {},
        {}
    );
    expect(Array.from(selected.blocks[0].selection)).toEqual([2, 2, 0]);
    expect(decode.mock.calls.flat().sort()).toEqual([0, 2]);
    expect(decodeAll).not.toHaveBeenCalled();
    expect(getDenseFlatColumn(block, "label")).toBeUndefined();
    expect(hasCell(gather, 1)).toBe(true);

    sort.run(input, {}, {});
    expect(decodeAll).toHaveBeenCalledTimes(1);
    expect(getDenseFlatColumn(block, "label")).toBe(values);
    decode.mockClear();
    expect([bound(0), bound(1), bound(2), bound(3)]).toEqual([
        "first",
        null,
        "first",
        null,
    ]);
    expect(decode).not.toHaveBeenCalled();
});

test("expressions evaluate against both lazy and materialized strings", () => {
    const values = ["Ä", null, "汉"];
    const decodeAll = vi.fn(() => values);
    const label = lazyStringColumn(values.length, {
        read: (row) => values[row],
        decodeAll,
    });
    const block = { length: values.length, columns: { label } };
    /** @type {import("./block.js").Table} */
    const input = [{ key: null, blocks: [block] }];
    const formula = createFormula(
        { expr: "datum.label === null ? 0 : length(datum.label)", as: "size" },
        compileExpression
    );
    const evaluate = () => {
        const [facet] = formula.run(input, {}, {});
        return Array.from(facet.blocks[0].columns.size);
    };

    expect(evaluate()).toEqual([1, 0, 1]);
    expect(decodeAll).not.toHaveBeenCalled();
    createCollect({ sort: { field: "label", numeric: false } }).run(
        input,
        {},
        {}
    );
    expect(evaluate()).toEqual([1, 0, 1]);
});

test("sorting keeps property access on secondary keys inside the comparator", () => {
    const label = lazyStringColumn(2, {
        read: () => null,
        decodeAll: () => [null, null],
    });
    const block = {
        length: 2,
        columns: { rank: Uint32Array.of(2, 1), label },
    };
    const sort = createCollect({ sort: { field: ["rank", "label.length"] } });
    const [facet] = sort.run([{ key: null, blocks: [block] }], {}, {});

    expect(Array.from(facet.blocks[0].selection)).toEqual([1, 0]);
});

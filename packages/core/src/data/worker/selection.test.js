import { expect, test } from "vitest";
import { materializeRows } from "../columnar/block.js";
import { createFilter } from "../columnar/transforms/filter.js";
import { compileExpression } from "../../paramRuntime/expressionCompiler.js";
import { applySelection, packSelection } from "./selection.js";

test("transferring a filter result preserves physical row order and leaves the input reusable", () => {
    /** @type {import("../columnar/table.js").Table} */
    const base = [
        {
            key: null,
            blocks: [
                {
                    length: 4,
                    columns: { x: Float64Array.of(1, 2, 3, 4) },
                    selection: Uint32Array.of(3, 0, 2),
                },
                { length: 3, columns: { x: Float64Array.of(6, 1, 7) } },
            ],
        },
    ];
    const filter = createFilter(
        { expr: "datum.x >= limit" },
        compileExpression
    );
    function roundTrip(/** @type {number} */ limit) {
        const selected = filter.run(base, { limit }, {});
        /** @type {ArrayBuffer[]} */
        const transfer = [];
        const selections = packSelection(base, selected, transfer);
        const bytes = transfer.reduce((n, buffer) => n + buffer.byteLength, 0);
        const wire = globalThis.structuredClone(selections, { transfer });
        const received = applySelection(base, wire);
        const values = [...materializeRows(received[0].blocks)].map(
            (row) => row.x
        );
        return { values, bytes };
    }

    expect(roundTrip(3)).toEqual({ values: [4, 3, 6, 7], bytes: 16 });
    expect(roundTrip(8)).toEqual({ values: [], bytes: 0 });
    // A whole block without an upstream selection needs no indices.
    expect(roundTrip(0)).toEqual({ values: [4, 1, 3, 6, 1, 7], bytes: 12 });
    expect(roundTrip(4).values).toEqual([4, 6, 7]);
});

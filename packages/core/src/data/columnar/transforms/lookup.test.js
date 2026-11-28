import { expect, test } from "vitest";
import { snapshot } from "../collector.js";
import { bindField } from "../fields.js";
import { packRows } from "../fromRows.js";
import { createLookup } from "./lookup.js";

test("scopes self lookup by file and supports forward references", () => {
    const records = (/** @type {number} */ length) => [
        { id: "a", target: "b", length: 1 },
        { id: "b", target: "missing", length },
    ];
    /** @type {import("../block.js").Table} */
    const table = [
        {
            key: null,
            blocks: [packRows(records(3), "A"), packRows(records(7), "B")],
        },
    ];
    const lookup = createLookup(
        { key: "id", fields: "target", values: ["length"], as: ["match"] },
        { self: true }
    );
    const output = snapshot(lookup.run(table, {}, {}), 1);
    expect(
        Array.from(
            { length: output.rowCount },
            (_, i) => output.readRow(i).match
        )
    ).toEqual([3, null, 7, null]);
});

test("reads single-key matches across side blocks in selected order", () => {
    const lookup = createLookup({
        key: "id",
        values: ["length"],
        default: -1,
    });
    const input = {
        ...packRows([
            { id: "a" },
            { id: "b" },
            { id: "missing" },
            { id: "unused" },
        ]),
        selection: Uint32Array.of(1, 0, 2, 1),
    };
    /** @type {import("../block.js").Table} */
    const table = [{ key: null, blocks: [input] }];
    /** @param {number} length */
    function run(length) {
        /** @type {import("../block.js").Table} */
        const side = [
            {
                key: null,
                blocks: [
                    packRows([{ id: "a", length: 3 }]),
                    packRows([{ id: "b", length }, { id: "unmatched" }]),
                ],
            },
        ];
        return snapshot(lookup.run(table, {}, { lookup: side }), 1);
    }
    const old = run(7);
    const next = run(9);
    expect(
        Array.from({ length: next.rowCount }, (_, i) => next.readRow(i).length)
    ).toEqual([9, 3, -1, 9]);
    expect(old.readRow(0).length).toBe(7);
    expect(() => bindField(next.facets[0].blocks[0], ["length"])(3)).toThrow(
        'Invalid field "length"'
    );

    const duplicate = packRows([{ id: "b" }, { id: "b" }]);
    expect(() =>
        lookup.run(table, {}, { lookup: [{ key: null, blocks: [duplicate] }] })
    ).toThrow('Duplicate lookup key ["b"].');
});

test("distinguishes tuple keys with a shared first component", () => {
    const lookup = createLookup({ key: ["chrom", "pos"], values: ["score"] });
    const primary = packRows([
        { chrom: "chr1", pos: 2 },
        { chrom: "chr1", pos: 1 },
    ]);
    const foreign = packRows([
        { chrom: "chr1", pos: 1, score: 10 },
        { chrom: "chr1", pos: 2, score: 20 },
    ]);
    const output = snapshot(
        lookup.run(
            [{ key: null, blocks: [primary] }],
            {},
            {
                lookup: [{ key: null, blocks: [foreign] }],
            }
        ),
        1
    );
    expect([output.readRow(0).score, output.readRow(1).score]).toEqual([
        20, 10,
    ]);
});

test("indexes physical positions in a selected foreign block", () => {
    const lookup = createLookup({
        key: "id",
        values: ["score"],
        default: 99,
    });
    const primary = packRows([
        { id: "first" },
        { id: "last" },
        { id: "omitted" },
    ]);
    const foreign = {
        ...packRows([
            { id: "first", score: 10 },
            { id: "omitted" },
            { id: "last", score: 30 },
        ]),
        selection: Uint32Array.of(2, 0),
    };
    const output = snapshot(
        lookup.run(
            [{ key: null, blocks: [primary] }],
            {},
            {
                lookup: [{ key: null, blocks: [foreign] }],
            }
        ),
        1
    );

    expect(
        Array.from(
            { length: output.rowCount },
            (_, i) => output.readRow(i).score
        )
    ).toEqual([10, 30, 99]);
});

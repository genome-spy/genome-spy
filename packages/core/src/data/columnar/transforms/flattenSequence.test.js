import { expect, test } from "vitest";
import { materializeRows } from "../block.js";
import { runRows } from "../tests/fixtures.js";
import { createFlattenSequence } from "./flattenSequence.js";

/**
 * @param {import("../../../spec/transform.js").FlattenSequenceParams} params
 * @param {any[]} data
 */
function transform(params, data) {
    return runRows(createFlattenSequence(params), data);
}

test("expands each sequence in input order", () => {
    expect(
        transform(
            {
                type: "flattenSequence",
                field: "seq",
                as: ["p", "seq"],
            },
            [
                { identifier: "A", seq: "TCG" },
                { identifier: "B", seq: "AAT" },
            ]
        )
    ).toEqual([
        { identifier: "A", seq: "T", p: 0 },
        { identifier: "A", seq: "C", p: 1 },
        { identifier: "A", seq: "G", p: 2 },
        { identifier: "B", seq: "A", p: 0 },
        { identifier: "B", seq: "A", p: 1 },
        { identifier: "B", seq: "T", p: 2 },
    ]);
});

test("projects the chunk origin and emits typed positions and case-sensitive bases", () => {
    const flatten = createFlattenSequence({
        start: "begin",
        as: ["pos", "base"],
    });
    expect(
        flatten.collectorProjection.inputFields(new Set(["pos", "base"]))
    ).toEqual(new Set(["sequence", "begin"]));

    const block = {
        length: 3,
        columns: { begin: [4000000000, 12, 100], sequence: ["A", "", "aCG"] },
        selection: new Uint32Array([2, 1, 0]),
    };
    const [facet] = flatten.run([{ key: null, blocks: [block] }], {}, {});
    const { columns } = facet.blocks[0];
    expect(columns.pos).toEqual(new Uint32Array([100, 101, 102, 4000000000]));
    expect(columns.base).toMatchObject({ codes: expect.any(Uint8Array) });
    expect(
        Array.from(materializeRows(facet.blocks), (row) => row.base)
    ).toEqual(["a", "C", "G", "A"]);
});

test.each([0xfffffffe, 0xffffffff, -1, 0.5])(
    "preserves both bases starting at %d",
    (start) => {
        const op = createFlattenSequence({ start: "start" });
        const block = {
            // A late overflow keeps the previous base. Ignore the unselected -5.
            length: 3,
            columns: { start: [7, start, -5], sequence: ["T", "AC", "T"] },
            selection: Uint32Array.of(0, 1),
        };
        const [facet] = op.run([{ key: null, blocks: [block] }], {}, {});
        const Storage = start === 0xfffffffe ? Uint32Array : Float64Array;
        expect(facet.blocks[0].columns.pos).toEqual(
            Storage.of(7, start, start + 1)
        );
    }
);

test("preserves characters beyond a one-byte dictionary", () => {
    const sequence = Array.from({ length: 257 }, (_, i) =>
        String.fromCharCode(i)
    ).join("");
    const rows = transform({ type: "flattenSequence" }, [{ sequence }]);
    expect(rows.map((row) => row.sequence).join("")).toBe(sequence);
});

test("rejects a non-string sequence before it corrupts the block length", () => {
    expect(() =>
        transform({ type: "flattenSequence" }, [
            { sequence: 202 },
            { sequence: "AA" },
        ])
    ).toThrow('Expected a string in field "sequence"');
});

test("rejects a string start instead of concatenating offsets", () => {
    expect(() =>
        transform({ type: "flattenSequence", start: "start" }, [
            { start: "100", sequence: "aCG" },
        ])
    ).toThrow("Invalid sequence start coordinate");
});

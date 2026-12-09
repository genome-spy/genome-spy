import { expect, test } from "vitest";
import { snapshot } from "../collector.js";
import { bindField } from "../fields.js";
import { packRows } from "../fromRows.js";
import { readRows } from "../tests/fixtures.js";
import { createLookup } from "./lookup.js";

test("scopes self lookup by contiguous file run and supports forward references", () => {
    const records = (/** @type {number} */ length) => [
        { id: "a", target: "b", length: 1 },
        { id: "b", target: "missing", length },
    ];
    /** @type {import("../block.js").Table} */
    const table = [
        {
            key: null,
            blocks: [
                ...records(3).map((row) => packRows([row], "A")),
                packRows(records(7), "B"),
                packRows(records(11), "A"),
            ],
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
    ).toEqual([3, null, 7, null, 11, null]);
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

/** @param {Record<string, unknown>[]} rows @returns {import("../block.js").Table} */
function relation(rows) {
    return [{ key: null, blocks: [packRows(rows)] }];
}

/** @param {Parameters<typeof createLookup>[0]} spec @param {import("../block.js").Table} [foreign] */
function prepareLookup(spec, foreign) {
    const operator = createLookup(spec, { self: !foreign });
    return (/** @type {Record<string, unknown>[]} */ rows) =>
        readRows(
            operator.run(relation(rows), {}, foreign ? { lookup: foreign } : {})
        );
}

test("copies matching lookup values and applies defaults", () => {
    const lookup = prepareLookup(
        {
            key: "codon",
            fields: ["codon"],
            values: ["aminoAcid"],
            as: ["aminoAcid"],
            default: "?",
        },
        relation([
            { codon: "ATG", aminoAcid: "M" },
            { codon: "TGG", aminoAcid: "W" },
        ])
    );

    expect(lookup([{ codon: "ATG" }, { codon: "NNN" }])).toEqual([
        { codon: "ATG", aminoAcid: "M" },
        { codon: "NNN", aminoAcid: "?" },
    ]);
});

test("matches composite keys without conflating key value types", () => {
    const lookup = prepareLookup(
        {
            key: ["sample", "codon"],
            fields: ["sample", "codon"],
            values: ["label"],
            as: ["label"],
        },
        relation([
            { sample: 1, codon: "2", label: "number-string" },
            { sample: "1", codon: 2, label: "string-number" },
        ])
    );

    expect(
        lookup([
            { sample: 1, codon: "2" },
            { sample: "1", codon: 2 },
        ])
    ).toEqual([
        { sample: 1, codon: "2", label: "number-string" },
        { sample: "1", codon: 2, label: "string-number" },
    ]);
});

test("defaults fields to the foreign key and copies non-key table fields", () => {
    const lookup = prepareLookup(
        {
            key: "codon",
        },
        relation([{ codon: "ATG", aminoAcid: "M", category: "start" }])
    );

    expect(lookup([{ codon: "ATG" }])).toEqual([
        { codon: "ATG", aminoAcid: "M", category: "start" },
    ]);
});

test("matches differently named single key fields", () => {
    const lookup = prepareLookup(
        {
            key: "id",
            fields: "codon",
            values: ["aminoAcid"],
        },
        relation([{ id: "ATG", aminoAcid: "M" }])
    );

    expect(lookup([{ codon: "ATG" }])).toEqual([
        { codon: "ATG", aminoAcid: "M" },
    ]);
});

test("matches forward and backward references within the same input batch", () => {
    const lookup = prepareLookup({
        key: "ID[0]",
        fields: "INFO.MATE_ID[0]",
        values: ["CHROM", "POS"],
        as: ["mateChrom", "matePos"],
    });
    const input = [
        {
            ID: ["bnd-a"],
            CHROM: "chr1",
            POS: 101,
            INFO: { MATE_ID: ["bnd-b"] },
        },
        {
            ID: ["bnd-b"],
            CHROM: "chr2",
            POS: 202,
            INFO: { MATE_ID: ["bnd-a"] },
        },
    ];

    const output = lookup(input);

    expect(output).toEqual([
        { ...input[0], mateChrom: "chr2", matePos: 202 },
        { ...input[1], mateChrom: "chr1", matePos: 101 },
    ]);
});

test("applies explicit defaults to missing self-input keys", () => {
    const lookup = prepareLookup({
        key: "id",
        fields: "mate",
        values: ["label"],
        as: ["mateLabel"],
        default: "missing",
    });

    expect(
        lookup([
            { id: "a", mate: "b", label: "Alpha" },
            { id: "b", mate: "outside", label: "Beta" },
        ])
    ).toEqual([
        { id: "a", mate: "b", label: "Alpha", mateLabel: "Beta" },
        { id: "b", mate: "outside", label: "Beta", mateLabel: "missing" },
    ]);
});

test("supports implicit values in a self-input lookup", () => {
    const lookup = prepareLookup({
        key: "id",
        fields: "mate",
    });

    expect(
        lookup([
            { id: "a", mate: "b", label: "Alpha" },
            { id: "b", mate: "a", label: "Beta" },
        ])
    ).toEqual([
        { id: "a", mate: "a", label: "Beta" },
        { id: "b", mate: "b", label: "Alpha" },
    ]);
});

test("matches composite self-input keys", () => {
    const lookup = prepareLookup({
        key: ["sample", "id"],
        fields: ["sample", "mate"],
        values: ["label"],
        as: ["mateLabel"],
    });

    expect(
        lookup([
            { sample: "s1", id: 1, mate: 2, label: "first" },
            { sample: "s1", id: 2, mate: 1, label: "second" },
        ])
    ).toEqual([
        {
            sample: "s1",
            id: 1,
            mate: 2,
            label: "first",
            mateLabel: "second",
        },
        {
            sample: "s1",
            id: 2,
            mate: 1,
            label: "second",
            mateLabel: "first",
        },
    ]);
});

test("rejects duplicate self-input keys within a batch", () => {
    const lookup = prepareLookup({
        key: "id",
        fields: "mate",
        values: ["label"],
        as: ["mateLabel"],
    });

    expect(() =>
        lookup([
            { id: "duplicate", mate: "duplicate", label: "first" },
            { id: "duplicate", mate: "duplicate", label: "second" },
        ])
    ).toThrow(/Duplicate lookup key/);
});

test("requires aligned primary and foreign key fields", () => {
    expect(() =>
        prepareLookup(
            {
                key: ["sample", "codon"],
                fields: "sample",
                values: ["aminoAcid"],
            },
            relation([])
        )
    ).toThrow(/same nonzero number of fields/);
});

test("requires explicit values when using as", () => {
    expect(() =>
        prepareLookup(
            {
                key: "codon",
                as: ["aminoAcid"],
            },
            relation([])
        )
    ).toThrow(/explicit, nonempty "values"/);
});

test("rejects empty explicit lookup values", () => {
    expect(() =>
        prepareLookup(
            {
                key: "codon",
                values: [],
            },
            relation([])
        )
    ).toThrow(/nonempty "values"/);
});

test("requires top-level lookup keys when values are implicit", () => {
    const lookup = prepareLookup(
        {
            key: "sample.id",
            fields: "sampleId",
        },
        relation([{ sample: { id: "A" }, label: "Sample A" }])
    );

    expect(() => lookup([{ sampleId: "A" }])).toThrow(
        /requires top-level lookup key fields/
    );
});

test("rejects lookup output fields that collide with primary data", () => {
    const lookup = prepareLookup(
        {
            key: "codon",
        },
        relation([{ codon: "ATG", aminoAcid: "M" }])
    );

    expect(() => lookup([{ codon: "ATG", aminoAcid: "unknown" }])).toThrow(
        /already exists in primary data/
    );
});

test("uses as to avoid lookup output field collisions", () => {
    const lookup = prepareLookup(
        {
            key: "codon",
            values: ["aminoAcid"],
            as: ["translatedAminoAcid"],
        },
        relation([{ codon: "ATG", aminoAcid: "M" }])
    );

    expect(lookup([{ codon: "ATG", aminoAcid: "unknown" }])).toEqual([
        {
            codon: "ATG",
            aminoAcid: "unknown",
            translatedAminoAcid: "M",
        },
    ]);
});

test("rejects duplicate foreign keys", () => {
    const lookup = prepareLookup(
        {
            key: "codon",
            fields: ["codon"],
            values: ["aminoAcid"],
        },
        relation([
            { codon: "ATG", aminoAcid: "M" },
            { codon: "ATG", aminoAcid: "Start" },
        ])
    );

    expect(() => lookup([{ codon: "ATG" }])).toThrow(/Duplicate lookup key/);
});

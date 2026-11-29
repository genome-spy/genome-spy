import { expect, test } from "vitest";
import { snapshot } from "../collector.js";
import { packRows } from "../fromRows.js";
import { listColumn, rootListBlock, structColumn } from "../nestedColumns.js";
import { readRows as rows } from "../tests/fixtures.js";
import { createFlatten } from "./flatten.js";
import { createProject } from "./project.js";

test("rejects mismatched field and output names", () => {
    expect(() => createFlatten({ fields: ["a", "b"], as: ["x"] })).toThrow();
});

test("expands packed lists and ordinary arrays in selected parent order with null padding", () => {
    const raw = packRows([
        { id: "A", items: [{ name: "a" }], labels: ["first", "ignored"] },
        { id: "B", items: [], labels: [] },
        { id: "C", items: [{ name: "c" }, { name: "d" }], labels: ["second"] },
    ]);
    const packed = {
        ...raw,
        columns: {
            id: raw.columns.id,
            items: listColumn(
                Uint32Array.of(0, 1, 1, 3),
                structColumn(3, { name: ["a", "c", "d"] })
            ),
            labels: listColumn(Uint32Array.of(0, 2, 2, 3), [
                "first",
                "ignored",
                "second",
            ]),
        },
    };
    const flatten = createFlatten({
        fields: ["items", "labels"],
        index: "index",
    });
    const project = createProject({
        fields: ["id", "items.name", "labels", "index"],
        as: ["id", "item", "label", "index"],
    });
    for (const block of [raw, packed]) {
        /** @type {import("../block.js").Table} */
        const input = [
            {
                key: ["facet"],
                blocks: [{ ...block, selection: Uint32Array.of(2, 1, 0) }],
            },
        ];
        expect(rows(project.run(flatten.run(input, {}, {}), {}, {}))).toEqual([
            { id: "C", item: "c", label: "second", index: 0 },
            { id: "C", item: "d", label: null, index: 1 },
            { id: "A", item: "a", label: "first", index: 0 },
        ]);
        expect(snapshot(input, 1).readRow(0).items).toEqual([
            { name: "c" },
            { name: "d" },
        ]);
    }
});

test("root and named flatten preserve shared GFF3-like child occurrences", () => {
    const attrs = structColumn(2, { gene_name: ["G1", "G2"] });
    const children = structColumn(1, {
        id: ["shared"],
        attributes: structColumn(1, { tag: [["basic"]] }),
    });
    const parents = structColumn(2, {
        attributes: attrs,
        child_features: listColumn(Uint32Array.of(0, 1, 2), children, {
            indices: Uint32Array.of(0, 0),
        }),
    });
    /** @type {import("../block.js").Table} */
    const input = [
        {
            key: null,
            blocks: [
                rootListBlock(listColumn(Uint32Array.of(0, 1, 2), parents)),
            ],
        },
    ];
    const root = createFlatten({}).run(input, {}, {});
    const named = createFlatten({ fields: "child_features", as: "child" }).run(
        root,
        {},
        {}
    );
    const project = createProject({
        fields: ["attributes.gene_name", "child.id", "child.attributes.tag"],
        as: ["gene", "child", "tag"],
    });
    expect(rows(project.run(named, {}, {}))).toEqual([
        { gene: "G1", child: "shared", tag: ["basic"] },
        { gene: "G2", child: "shared", tag: ["basic"] },
    ]);
});

test("projects nested children in selected order and keeps absent leaf values", () => {
    const flatten = createFlatten({ fields: "items", as: "item" });
    const project = createProject({
        fields: ["item.attributes.label"],
        as: ["label"],
    });
    /** @type {import("../block.js").Table} */
    const input = [
        {
            key: null,
            blocks: [
                packRows([
                    {
                        items: [
                            { attributes: { label: "A" } },
                            { attributes: null },
                            { attributes: {} },
                            { attributes: { label: null } },
                        ],
                    },
                ]),
            ],
        },
    ];
    const [facet] = flatten.run(input, {}, {});
    const [block] = facet.blocks;
    const selected = [
        {
            ...facet,
            blocks: [{ ...block, selection: Uint32Array.of(3, 2, 0) }],
        },
    ];

    expect(rows(project.run(selected, {}, {}))).toStrictEqual([
        { label: null },
        { label: undefined },
        { label: "A" },
    ]);
    expect(() => project.run([facet], {}, {})).toThrow(TypeError);
});

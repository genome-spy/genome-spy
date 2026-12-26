import { expect, test } from "vitest";
import { snapshot } from "../collector.js";
import { packRows } from "../fromRows.js";
import {
    gatherColumn,
    isList,
    isStruct,
    listColumn,
    readFields,
    rootListBlock,
    structColumn,
} from "../nestedColumns.js";
import { readRows as rows, runRows } from "../tests/fixtures.js";
import { createCollect } from "./collect.js";
import { createDisplace1D } from "./displace1d.js";
import { createFlatten } from "./flatten.js";
import { createProject } from "./project.js";

test("rejects mismatched field and output names", () => {
    expect(() => createFlatten({ fields: ["a", "b"], as: ["x"] })).toThrow();
});

test("flatten after sorting preserves holes in both ordinary and packed lists", () => {
    const file = {};
    const presence = new Array(2);
    presence[0] = true;
    const blocks = [0, 1].map((offset) => ({
        file,
        length: 2,
        columns: {
            x: [offset, offset + 2],
            items: listColumn(Uint32Array.of(0, 2, 2), [offset, offset + 2], {
                presence,
            }),
            meta: structColumn(2, {
                labels: offset
                    ? [new Array(2), []]
                    : listColumn(Uint32Array.of(0, 2, 2), new Array(2)),
            }),
        },
    }));
    const sorted = createCollect({ sort: { field: "x" } }).run(
        [{ key: null, blocks }],
        {},
        {}
    );
    const result = createFlatten({
        fields: ["items", "meta.labels"],
        as: ["item", "label"],
    }).run(sorted, {}, {});
    expect(rows(result)).toStrictEqual([
        { x: 0, items: [0, 2], meta: { labels: new Array(2) }, item: 0 },
        { x: 0, items: [0, 2], meta: { labels: new Array(2) }, item: 2 },
        { x: 1, items: [1, 3], meta: { labels: new Array(2) }, item: 1 },
        { x: 1, items: [1, 3], meta: { labels: new Array(2) }, item: 3 },
    ]);
});

test("expands packed lists and ordinary arrays in selected parent order with null padding", () => {
    const presence = new Array(3);
    presence[0] = presence[2] = true;
    const raw = packRows([
        { id: "A", items: [{ name: "a" }], labels: [undefined, "ignored"] },
        { id: "B", labels: [] },
        { id: "C", items: [{ name: "c" }, { name: "d" }], labels: ["second"] },
    ]);
    const packed = {
        ...raw,
        columns: {
            id: raw.columns.id,
            items: listColumn(
                Uint32Array.of(0, 1, 1, 3),
                structColumn(3, { name: ["a", "c", "d"] }),
                { presence }
            ),
            labels: listColumn(Uint32Array.of(0, 2, 2, 3), [
                undefined,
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
        /** @type {import("../table.js").Table} */
        const input = [
            {
                key: ["facet"],
                blocks: [{ ...block, selection: Uint32Array.of(2, 1, 0) }],
            },
        ];
        expect(
            rows(project.run(flatten.run(input, {}, {}), {}, {}))
        ).toStrictEqual([
            { id: "C", item: "c", label: "second", index: 0 },
            { id: "C", item: "d", label: null, index: 1 },
            { id: "A", item: "a", label: undefined, index: 0 },
        ]);
        expect(snapshot(input, 1).readRow(0).items).toEqual([
            { name: "c" },
            { name: "d" },
        ]);
    }
});

test("keeps a hole distinct from an explicitly undefined child", () => {
    const items = new Array(2);
    items[0] = undefined;
    const flatten = createFlatten({ fields: "items" });
    const project = createProject({ fields: ["items"] });

    for (const column of [[items], listColumn(Uint32Array.of(0, 2), items)]) {
        const block = { length: 1, columns: { items: column } };
        const result = flatten.run([{ key: null, blocks: [block] }], {}, {});
        expect(rows(result)).toStrictEqual([{ items: undefined }, {}]);
        expect(() => project.run(result, {}, {})).toThrow(
            'Invalid field "items"'
        );
    }
});

test("rejects negative lengths before allocating output rows", () => {
    const flatten = createFlatten({ fields: "items" });
    expect(() => runRows(flatten, [{ items: { length: -1 } }])).toThrow(
        "Invalid Flatten list length"
    );
});

test("reports a missing list column", () => {
    const flatten = createFlatten({ fields: "itmes" });
    expect(() => runRows(flatten, [{ items: [1] }])).toThrow(
        /Invalid field "itmes".*items/
    );
});

test("root lists follow sparse and repeated rows through layout", () => {
    const root = listColumn(Uint32Array.of(0, 1, 2, 3), [
        { id: "a" },
        { id: "b" },
        { id: "c" },
    ]);
    const layout = createDisplace1D({
        type: "displace1d",
        pos: "pos",
        length: 1,
    });
    const flatten = createFlatten({});
    for (const selection of [Uint32Array.of(2), Uint32Array.of(2, 2)]) {
        const block = {
            ...rootListBlock(root),
            columns: { pos: [1, 2, 3] },
            selection,
        };
        const output = layout.run([{ key: null, blocks: [block] }], {}, {});
        expect(rows(flatten.run(output, {}, {}))).toEqual(
            Array.from(selection, () => ({ id: "c" }))
        );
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
    /** @type {import("../table.js").Table} */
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

test("gathering typed values preserves padding and absent cells", () => {
    const values = Uint8Array.of(4, 0);
    const order = [1, -1, 2, 0];
    const expected = [0, null, undefined, 4];
    expect(gatherColumn(values, order, true)).toStrictEqual(expected);
    delete expected[2];
    expect(gatherColumn(values, order)).toStrictEqual(expected);
});

test("composes reordered packed lists that share their backing children", () => {
    /** @type {(true | null | undefined)[]} */
    const presence = [true, true, undefined, undefined, null, true];
    // The third parent has no field. The fourth explicitly stores undefined.
    delete presence[2];
    const scores = listColumn(
        Uint32Array.of(0, 2, 2, 2, 2, 2, 4),
        Uint8Array.of(4, 5, 6, 7),
        {
            indices: Uint32Array.of(1, 0, 0, 2),
            presence,
        }
    );
    const input = structColumn(6, { scores });
    const first = gatherColumn(input, [5, -1, 0, 1, 2, 3, 4, 0]);
    const second = gatherColumn(first, [7, 4, 5, 6, 3, 1, 0, 0, 2]);
    if (!isStruct(second) || !isList(second.fields.scores))
        throw new Error("Expected a packed list inside the gathered struct.");
    const output = second.fields.scores;
    expect(output.offsets).toBe(scores.offsets);
    expect(output.indices).toBe(scores.indices);
    expect(output.values).toBe(scores.values);
    expect(output.selection?.byteLength).toBe(second.length * 4);
    const entries = Object.entries(second.fields);
    expect(
        Array.from({ length: second.length }, (_, row) =>
            readFields(entries, row)
        )
    ).toStrictEqual([
        { scores: [5, 4] },
        {},
        { scores: undefined },
        { scores: null },
        { scores: [] },
        { scores: null },
        { scores: [4, 6] },
        { scores: [4, 6] },
        { scores: [5, 4] },
    ]);
});

test("projects nested children in selected order and keeps absent leaf values", () => {
    const flatten = createFlatten({ fields: "items", as: "item" });
    const project = createProject({
        fields: ["item.attributes.label"],
        as: ["label"],
    });
    /** @type {import("../table.js").Table} */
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

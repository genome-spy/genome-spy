import { getSpecErrorLocation } from "../utils/specError.js";
import { afterEach, expect, test, vi } from "vitest";
import { createTestEmbed } from "../view/embedTestUtils.js";
import { isDictionaryColumn } from "./columnar/dictionaryColumn.js";
import { workerFixture } from "./columnar/tests/sourceFixtures.js";

afterEach(() => vi.unstubAllGlobals());

const read = {
    chrom: "chr1",
    start: 1,
    cigar: "2M1I3M",
    seq: "ACTGTA",
    mapq: 12,
    weight: 2,
    rank: 1,
    tags: { id: 5 },
};
const data = { values: [read] };

/** @param {import("../types/viewContext.js").default} context @param {string} name */
function expanded(context, name) {
    return context.columnarBinding
        .debugNodes()
        .find((n) => n.operator?.name === name).table[0].blocks[0].columns;
}
const all = { scope: /** @type {const} */ ("all"), limit: 10 };

test("generic expansions keep their inputs while dropping unused parent fields", async () => {
    const { context, views } = await createTestEmbed({
        data: { values: [{ start: 10, exons: "1,3;5,2", spare: 42 }] },
        transform: [
            { type: "flattenDelimited", field: "exons", separator: ";" },
            { type: "flattenCompressedExons" },
            { type: "project", fields: ["exonStart"] },
        ],
        mark: "point",
    });

    expect(views.root().data.read(all).rows).toEqual([
        { exonStart: 11 },
        { exonStart: 15 },
    ]);
    expect(expanded(context, "flattenDelimited")).not.toHaveProperty("spare");
    expect(expanded(context, "flattenCompressedExons")).not.toHaveProperty(
        "exons"
    );
});

test("layout transforms keep their inputs while flatten skips unused columns", async () => {
    // Give each transform a distinct read so a missing input cannot hide behind another.
    const shared = {
        label: "Gene",
        caption: "Title",
        sample: "B",
        base: "A",
        group: 1,
        spare: 42,
    };
    const values = [
        { ...shared, pos: [1], end: 1, rank: 2, count: 2 },
        { ...shared, pos: [2], end: 2, rank: 1, count: 1 },
    ];
    const { context, views } = await createTestEmbed(
        {
            data: { values },
            transform: [
                { type: "flatten", fields: ["pos"] },
                {
                    type: "truncateText",
                    field: "label",
                    as: "short",
                    fontSize: 10,
                    limit: 100,
                },
                {
                    type: "measureText",
                    field: "caption",
                    as: "width",
                    fontSize: 10,
                },
                {
                    type: "pileup",
                    start: "pos",
                    end: "end",
                    preference: "sample",
                    preferredOrder: ["A", "B"],
                },
                {
                    type: "stack",
                    groupby: ["group"],
                    sort: { field: "rank" },
                    field: "count",
                    baseField: "base",
                    as: ["bottom", "count"],
                },
            ],
            mark: "point",
            encoding: { retain: [{ field: "lane" }, { field: "count" }] },
        },
        { contextOptions: encodedContext("main") }
    );
    expect(expanded(context, "flatten")).not.toHaveProperty("spare");
    expect(views.root().data.read(all).rows).toEqual([
        { lane: 1, count: 1 },
        { lane: 1, count: 3 },
    ]);
});

test("projected output aliases overwrite own fields even for __proto__", async () => {
    const { views } = await createTestEmbed({
        data: { values: [{ data: "a,b", ["__proto__"]: "old" }] },
        transform: [
            {
                type: "flattenDelimited",
                field: "data",
                separator: ",",
                as: "__proto__",
            },
            { type: "project", fields: ["__proto__"], as: ["value"] },
        ],
        mark: "point",
    });
    expect(views.root().data.read(all).rows).toEqual([
        { value: "a" },
        { value: "b" },
    ]);
});

test("shared CIGAR readers widen through a filter only on new demand", async () => {
    const { context, views } = await createTestEmbed({
        data,
        transform: [
            { type: "flattenCigar" },
            { type: "filter", expr: "datum.cigarLength > 0" },
        ],
        layer: [
            {
                name: "depth",
                transform: [
                    { type: "filter", expr: "datum.cigarType == 'aligned'" },
                    {
                        type: "collect",
                        sort: { field: ["rank", "cigarStart"] },
                    },
                    {
                        type: "coverage",
                        chrom: "chrom",
                        start: "cigarStart",
                        end: "cigarEnd",
                        weight: "weight",
                    },
                ],
                mark: "rect",
            },
            {
                name: "counts",
                transform: [
                    { type: "filter", expr: "datum.tags.id == 5" },
                    { type: "aggregate", groupby: ["cigarType"] },
                ],
                mark: "point",
            },
            { name: "later", visible: false, mark: "point" },
        ],
    });
    const depth = views.get({ scope: [], view: "depth" });
    const original = depth.data.read(all).rows;
    expect(original).toMatchObject([{ chrom: "chr1", coverage: 2 }]);
    // All current readers are summaries. A hidden reader has not attached yet.
    const initial = expanded(context, "flattenCigar");
    expect(initial).toHaveProperty("rank");
    expect(initial).toHaveProperty("tags");
    expect(initial).not.toHaveProperty("seq");
    expect(initial).not.toHaveProperty("mapq");

    const parent = views.root();
    await views.insert(parent, {
        mark: "point",
        transform: [{ type: "aggregate", groupby: ["chrom"] }],
    });
    expect(expanded(context, "flattenCigar")).toBe(initial);
    const scores = await views.insert(parent, {
        mark: "point",
        transform: [{ type: "project", fields: ["mapq"], as: ["q"] }],
    });
    expect(scores.data.read(all).rows).toEqual([
        { q: 12 },
        { q: 12 },
        { q: 12 },
    ]);
    expect(expanded(context, "flattenCigar")).not.toHaveProperty("seq");
    await views.remove(scores);

    const later = views.get({ scope: [], view: "later" });
    await later.visibility.setOverride(true);
    expect(later.data.read(all).rows[0]).toMatchObject(read);
    expect(depth.data.read(all).rows).toEqual(original);
});

test.each(/** @type {const} */ (["main", "worker"]))(
    "computed filter reads follow parameter changes (%s)",
    async (execution) => {
        const { views } = await createTestEmbed(
            {
                execution,
                data,
                params: [{ name: "keyName", value: "weight" }],
                transform: [
                    { type: "flattenCigar" },
                    { type: "filter", expr: "datum[keyName] > 4" },
                    { type: "aggregate", groupby: ["cigarType"] },
                ],
                mark: "point",
            },
            { contextOptions: executionContext(execution) }
        );
        const root = views.root();
        expect(root.data.read(all).rows).toEqual([]);
        root.params.get("keyName").setValue("mapq");
        await vi.waitFor(() =>
            expect(root.data.read(all).rows).toHaveLength(2)
        );
    }
);

test("missing-field diagnostics respect the logical expansion schema", async () => {
    /** @param {string} field @param {string[]} [copyFields] */
    const check = (field, copyFields) =>
        createTestEmbed(
            {
                data,
                transform: [
                    { type: "flattenCigar", copyFields },
                    { type: "filter", expr: "datum." + field + " > 0" },
                    { type: "aggregate", groupby: ["chrom"] },
                ],
                mark: "point",
            },
            { contextOptions: { reportError: vi.fn() } }
        );
    await expect(check("mapqq")).rejects.toThrow(
        /Invalid field "mapqq".*mapq,/
    );
    await expect(check("mapq", ["chrom"])).rejects.toThrow(
        /Invalid field "mapq".*chrom, cigarOp/
    );
});

test("nested flatten keeps list roots and widens both expansions for a new reader", async () => {
    const { context, views } = await createTestEmbed({
        data: { values: [{ gene: "a", extra: 7, items: [[1, 2], [3]] }] },
        transform: [
            { type: "flatten", fields: ["items"] },
            { type: "flatten", fields: ["items"], as: ["item"], index: "i" },
        ],
        layer: [
            {
                name: "items",
                transform: [{ type: "project", fields: ["gene", "item", "i"] }],
                mark: "point",
            },
        ],
    });
    const items = views.get({ scope: [], view: "items" });
    expect(items.data.read(all).rows).toEqual([
        { gene: "a", item: 1, i: 0 },
        { gene: "a", item: 2, i: 1 },
        { gene: "a", item: 3, i: 0 },
    ]);
    expect(expanded(context, "flatten")).not.toHaveProperty("extra");
    const detail = await views.insert(views.root(), {
        mark: "point",
        transform: [{ type: "project", fields: ["extra", "items"] }],
    });
    expect(detail.data.read(all).rows[2]).toEqual({ extra: 7, items: [3] });
});

test.each([true, false])(
    "mismatch scores preserve optional inherited quality (present: %s)",
    async (inherit) => {
        const input = { start: 1, cigar: "1M", seq: ["T"], md: "0A0" };
        const score = inherit ? { baseQuality: 17 } : { qual: [17] };
        const values = [
            { ...input, ...score },
            { ...input, qual: [0] },
        ];
        const { context, views } = await createTestEmbed(
            {
                data: { values },
                transform: [
                    // A score can be generated even if the input schema excludes it.
                    {
                        type: "project",
                        exclude: inherit ? [] : ["baseQuality"],
                    },
                    { type: "flatten", fields: ["seq"] },
                    { type: "alignmentMismatches" },
                ],
                mark: "point",
                encoding: {
                    retain: [{ field: "base" }, { field: "baseQuality" }],
                },
            },
            { contextOptions: encodedContext("main") }
        );
        expect(views.root().data.read(all).rows).toEqual([
            { base: "T", baseQuality: 17 },
            { base: "T", baseQuality: 0 },
        ]);
        expect(expanded(context, "alignmentMismatches")).not.toHaveProperty(
            "seq"
        );
    }
);

test("missing mismatch quality keeps inherited fields in diagnostics", async () => {
    const values = [{ start: 1, cigar: "1M", seq: "T", md: "0A0", mapq: 12 }];
    const contextOptions = { ...encodedContext("main"), reportError: vi.fn() };
    await expect(
        createTestEmbed(
            {
                data: { values },
                transform: [{ type: "alignmentMismatches" }],
                mark: "point",
                encoding: { x: { field: "baseQuality", type: "quantitative" } },
            },
            { contextOptions }
        )
    ).rejects.toThrow(/Invalid field "baseQuality".*mapq.*mismatchStart/);
});

test("regexFold discovers samples before projecting through regexExtract", async () => {
    const { context, views } = await createTestEmbed({
        data: { values: [{ a_x: 1, b_y: 2, locus: "chr1:7", pos: "stale" }] },
        transform: [
            {
                type: "regexFold",
                columnRegex: ["^(.*)_x$", "^(.*)_y$"],
                asValue: ["x", "y"],
            },
        ],
        layer: [
            {
                name: "scores",
                transform: [
                    {
                        type: "regexExtract",
                        field: "locus",
                        regex: ":(.*)$",
                        as: "pos",
                        skipInvalidInput: true,
                    },
                    { type: "project", fields: ["sample", "pos", "y"] },
                ],
                mark: "point",
            },
        ],
    });
    const scores = views.get({ scope: [], view: "scores" });
    expect(scores.data.read(all).rows).toEqual([
        { sample: "a", pos: "7", y: undefined },
        { sample: "b", pos: "7", y: 2 },
    ]);
    const columns = expanded(context, "regexFold");
    expect(columns).not.toHaveProperty("pos");
    expect(columns).not.toHaveProperty("x");
    const detail = await views.insert(views.root(), {
        mark: "point",
        transform: [{ type: "project", fields: ["sample", "x"] }],
    });
    expect(detail.data.read(all).rows[0]).toEqual({ sample: "a", x: 1 });
});

/** @param {"main" | "worker"} execution */
function executionContext(execution) {
    return {
        dataflowWorkerFactory:
            execution === "worker" ? workerFixture().factory : undefined,
    };
}

/** @param {"main" | "worker"} execution */
function encodedContext(execution) {
    return {
        ...executionContext(execution),
        publicFieldPolicy: /** @type {const} */ ("encoded"),
    };
}

test.each(/** @type {const} */ (["main", "worker"]))(
    "encoded sequence readers retain formula, locus and private mark inputs (%s)",
    async (execution) => {
        const { root, context, views } = await createTestEmbed(
            {
                execution,
                data,
                transform: [
                    {
                        type: "flattenSequence",
                        field: "seq",
                        as: ["i", "base"],
                    },
                    {
                        type: "formula",
                        expr: "datum.start + datum.i",
                        as: "start",
                    },
                ],
                mark: "point",
                encoding: {
                    x: {
                        type: "locus",
                        chrom: "chrom",
                        pos: "start",
                        axis: null,
                    },
                    y: {
                        type: "quantitative",
                        expr: "datum.weight + datum.i",
                        axis: null,
                    },
                    retain: { field: "tags.id" },
                },
            },
            { contextOptions: encodedContext(execution) }
        );
        expect(
            Array.from(root.getScaleResolution("y").getDataDomain())
        ).toEqual([2, 7]);
        const rows = views.root().data.read(all).rows;
        expect(rows[0]).toMatchObject({ tags: { id: 5 } });
        expect(rows[0]).not.toHaveProperty("weight");
        expect(Object.values(rows[5])).toContain(6);
        if (execution === "main") {
            const columns = expanded(context, "flattenSequence");
            expect(columns).not.toHaveProperty("seq");
            expect(columns).not.toHaveProperty("mapq");
        }
    }
);

test("plans encoding for an inherited grouping key while pruning expansion columns", async () => {
    const values = Array.from({ length: 256 }, (_, i) => ({
        sequence: "AC",
        sample: i % 2 ? "b" : "a",
        spare: "unused",
    }));
    const { context, views } = await createTestEmbed(
        {
            data: { values },
            transform: [
                { type: "flattenSequence" },
                { type: "aggregate", groupby: ["sample"] },
            ],
            mark: "point",
            encoding: { retain: [{ field: "sample" }, { field: "count" }] },
        },
        { contextOptions: encodedContext("main") }
    );
    const columns = expanded(context, "flattenSequence");
    expect(isDictionaryColumn(columns.sample)).toBe(true);
    expect(columns).not.toHaveProperty("spare");
    expect(views.root().data.read(all).rows).toMatchObject([
        { sample: "a", count: 256 },
        { sample: "b", count: 256 },
    ]);
});

test("a facet can regroup expanded rows after the last unit is removed", async () => {
    const { context, root, views } = await createTestEmbed(
        {
            data: { values: [{ sequence: "AC", patient: "P1" }] },
            transform: [{ type: "flattenSequence" }],
            vconcat: [{ name: "bases", mark: "point" }],
        },
        { contextOptions: { publicFieldPolicy: "encoded" } }
    );
    expect(expanded(context, "flattenSequence")).not.toHaveProperty("patient");
    await views.remove(views.get({ scope: [], view: "bases" }));

    // Only the facet requests data until its child becomes visible.
    await views.insert(views.root(), {
        name: "patients",
        facet: { field: "patient", header: null },
        spec: { mark: "point", visible: false },
    });
    const facet = root
        .getDescendants()
        .find((view) => view.name === "patients");
    expect(Array.from(facet.getDataReadout().getFacetIds())).toEqual([["P1"]]);
});

test("a later encoded sibling widens a shared sequence expansion", async () => {
    const { context, views } = await createTestEmbed(
        {
            data,
            transform: [{ type: "flattenSequence", field: "seq" }],
            layer: [
                {
                    name: "first",
                    mark: "point",
                    encoding: { key: { field: "rank" } },
                },
            ],
        },
        { contextOptions: { publicFieldPolicy: "encoded" } }
    );
    expect(expanded(context, "flattenSequence")).not.toHaveProperty("seq");
    const detail = await views.insert(views.root(), {
        mark: "point",
        encoding: { retain: "*" },
    });
    expect(detail.data.read(all).rows[0]).toMatchObject(read);
    expect(
        views.get({ scope: [], view: "first" }).data.read(all).rows[0]
    ).toEqual({ rank: 1 });
});

test.each(/** @type {const} */ (["baseline", "main", "worker"]))(
    "missing mark fields keep row-specific alternatives and location (%s)",
    async (mode) => {
        const execution = mode === "baseline" ? "main" : mode;
        const x = /** @type {const} */ ({
            field: "score",
            type: "quantitative",
        });
        const reportError = vi.fn();
        const values = [
            { seq: "A", score: 1, first: 1 },
            { seq: "T", second: 2 },
        ];
        const embed = createTestEmbed(
            {
                execution,
                data: { values },
                transform: [{ type: "flattenSequence", field: "seq" }],
                mark: "point",
                encoding: { x },
            },
            {
                contextOptions: {
                    ...(mode === "baseline" ? {} : encodedContext(execution)),
                    reportError,
                    getSpecOrigin: (fragment) =>
                        fragment === x ? "x" : undefined,
                },
            }
        );
        // Initial worker failures are reported through the host.
        if (execution === "worker") await embed;
        else await expect(embed).rejects.toThrow();
        const [[error]] = reportError.mock.calls;
        expect(error.message).toContain(
            'Invalid field "score". Available fields or properties: seq, second, pos, sequence'
        );
        expect(getSpecErrorLocation(error)).toEqual({
            origin: "x",
            path: ["field"],
        });
    }
);

/** @returns {import("../spec/transform.js").LookupParams} */
function prices() {
    return {
        type: "lookup",
        from: { values: [{ sku: 1, cost: 8 }] },
        key: "sku",
        fields: "product.id",
        values: ["cost"],
        as: ["price"],
    };
}

test("retain accepts a field inferred from a foreign table", async () => {
    const { from, key, fields } = prices();
    const { views } = await createTestEmbed({
        data: { values: [{ product: { id: 1 } }] },
        transform: [
            { type: "project", fields: ["product"] },
            { type: "lookup", from, key, fields },
        ],
        mark: "point",
        encoding: { retain: { field: "cost" } },
    });
    expect(views.root().data.read(all).rows).toMatchObject([{ cost: 8 }]);
});

test("retain checks lookup aliases and inherited fields on an empty primary table", async () => {
    const retain = ["product", "price", "cost"].map((field) => ({ field }));
    await expect(
        createTestEmbed({
            data: { values: [] },
            transform: [{ type: "project", fields: ["product"] }, prices()],
            mark: "point",
            encoding: { retain },
        })
    ).rejects.toThrow(/encoding channel "retain".*Invalid field "cost"/);
});

test.each(/** @type {const} */ (["main", "worker"]))(
    "window reads and lookup keys survive expansion (%s)",
    async (execution) => {
        const shared = { product: { id: 1 }, group: "a", spare: 42 };
        const values = [
            { ...shared, sort: 2, amount: 7, items: [1] },
            { ...shared, sort: 1, amount: 3, items: [2] },
            // A conflicting value on a filtered row must not fail the lookup.
            { ...shared, sort: 3, amount: 0, items: [0], price: 42 },
        ];
        const { context, views } = await createTestEmbed(
            {
                execution,
                data: { values },
                transform: [
                    { type: "flatten", fields: ["items"] },
                    { type: "filter", expr: "datum.items > 0" },
                    {
                        type: "window",
                        groupby: ["group"],
                        sort: { field: "sort" },
                        ops: ["lag"],
                        fields: ["amount"],
                        as: ["amount"],
                    },
                    prices(),
                ],
                mark: "point",
                encoding: { retain: [{ field: "price" }, { field: "amount" }] },
            },
            { contextOptions: encodedContext(execution) }
        );
        expect(views.root().data.read(all).rows).toEqual([
            { price: 8, amount: 3 },
            { price: 8, amount: null },
        ]);
        if (execution === "main")
            expect(expanded(context, "flatten")).not.toHaveProperty("spare");
    }
);

test.each(/** @type {const} */ (["main", "worker"]))(
    "an unused lookup output still detects a collision after a filter (%s)",
    async (execution) => {
        const values = [
            { product: { id: 1 }, items: [0] },
            { product: { id: 1 }, items: [1], price: 42 },
        ];
        const reportError = vi.fn();
        const embed = createTestEmbed(
            {
                execution,
                data: { values },
                transform: [
                    { type: "flatten", fields: ["items"] },
                    { type: "filter", expr: "datum.items > 0" },
                    prices(),
                ],
                mark: "point",
                encoding: { retain: { field: "items" } },
            },
            { contextOptions: { ...encodedContext(execution), reportError } }
        );
        if (execution === "worker") await embed;
        else await expect(embed).rejects.toThrow();
        expect(reportError.mock.calls[0][0].message).toContain(
            'Lookup output field "price" already exists'
        );
    }
);

test("a later reader can require a field previously checked only for collisions", async () => {
    const values = [{ product: { id: 1 }, items: [2], spare: 42 }];
    const { context, views } = await createTestEmbed(
        {
            data: { values },
            transform: [{ type: "flatten", fields: ["items"] }],
            layer: [
                {
                    transform: [prices()],
                    mark: "point",
                    encoding: { retain: { field: "price" } },
                },
            ],
        },
        { contextOptions: { ...encodedContext("main"), reportError: vi.fn() } }
    );
    expect(expanded(context, "flatten")).not.toHaveProperty("spare");
    // The retained names are unchanged, but price is now a required input.
    await expect(
        views.insert(views.root(), {
            mark: "point",
            encoding: { retain: { field: "price" } },
        })
    ).rejects.toThrow(/Invalid field "price".*spare/);
});

test.each(/** @type {const} */ (["main", "worker"]))(
    "fold follows field order and keeps original strand values (%s)",
    async (execution) => {
        const { views } = await createTestEmbed(
            {
                execution,
                data: {
                    values: [
                        { reverse: "H", forward: "M", pos: 1 },
                        { reverse: "X", forward: "X", pos: 2 },
                        { reverse: "F", forward: "K", pos: 3 },
                    ],
                },
                transform: [
                    { type: "filter", expr: "datum.pos != 2" },
                    {
                        type: "fold",
                        fields: ["forward", "reverse"],
                        as: ["strand", "aa"],
                    },
                    {
                        type: "formula",
                        expr: "datum.aa == datum.forward",
                        as: "match",
                    },
                ],
                mark: "point",
            },
            { contextOptions: executionContext(execution) }
        );
        expect(views.root().data.read(all).rows).toMatchObject([
            { pos: 1, strand: "forward", aa: "M", match: true, reverse: "H" },
            { pos: 1, strand: "reverse", aa: "H", match: false },
            { pos: 3, strand: "forward", aa: "K", match: true },
            { pos: 3, strand: "reverse", aa: "F", match: false },
        ]);
    }
);

test.each(/** @type {const} */ (["main", "worker"]))(
    "fold retains nested inputs and groups repeated labels once (%s)",
    async (execution) => {
        const { views } = await createTestEmbed(
            {
                execution,
                data: {
                    values: Array.from({ length: 64 }, () => ({
                        seq: "A",
                        tags: { score: 2 },
                        "tags.score": 3,
                    })),
                },
                transform: [
                    { type: "flattenSequence", field: "seq" },
                    {
                        type: "fold",
                        fields: ["tags.score", "tags\\.score"],
                    },
                    {
                        type: "aggregate",
                        groupby: ["key"],
                        fields: ["value"],
                        ops: ["sum"],
                        as: ["total"],
                    },
                ],
                mark: "point",
                encoding: { retain: [{ field: "key" }, { field: "total" }] },
            },
            { contextOptions: encodedContext(execution) }
        );
        expect(views.root().data.read(all).rows).toEqual([
            { key: "tags.score", total: 320 },
        ]);
    }
);

test("project narrows fold until a sibling needs an original column", async () => {
    const { context, views } = await createTestEmbed({
        data: { values: [{ a: 1, b: 2, extra: 3 }] },
        transform: [{ type: "fold", fields: ["a", "b"] }],
        layer: [
            {
                name: "pairs",
                transform: [{ type: "project", fields: ["key", "value"] }],
                mark: "point",
            },
        ],
    });
    expect(views.get({ scope: [], view: "pairs" }).data.read(all).rows).toEqual(
        [
            { key: "a", value: 1 },
            { key: "b", value: 2 },
        ]
    );
    expect(expanded(context, "fold")).not.toHaveProperty("a");
    const detail = await views.insert(views.root(), {
        mark: "point",
        transform: [{ type: "project", fields: ["a"] }],
    });
    expect(detail.data.read(all).rows).toEqual([{ a: 1 }, { a: 1 }]);
    expect(expanded(context, "fold")).not.toHaveProperty("extra");
});

test("encoded fold preserves sparse inputs without widening the preceding expansion", async () => {
    const { context, views } = await createTestEmbed(
        {
            data: {
                values: [
                    { seq: "A", score: 5, extra: 1 },
                    { seq: "T", extra: 2 },
                ],
            },
            transform: [
                { type: "flattenSequence", field: "seq" },
                { type: "fold", fields: ["score", "sequence"] },
            ],
            mark: "point",
            encoding: { retain: { field: "value" } },
        },
        { contextOptions: encodedContext("main") }
    );
    const { rows } = views.root().data.read(all);
    expect(rows.map((row) => row.value)).toEqual([5, "A", undefined, "T"]);
    expect(expanded(context, "flattenSequence")).not.toHaveProperty("extra");
    expect(expanded(context, "fold")).not.toHaveProperty("score");
});

test("retain traces inherited fields through empty expansions", async () => {
    const outputs = ["sample", "i", "seq", "pos", "key", "value"];
    /** @param {string} field */
    const bind = (field) =>
        createTestEmbed({
            data: { values: [] },
            transform: [
                { type: "project", fields: ["reads", "sample"] },
                { type: "flatten", fields: ["reads"], index: "i" },
                {
                    type: "flattenDelimited",
                    field: "reads",
                    separator: ",",
                    as: "seq",
                },
                { type: "flattenSequence", field: "seq", as: ["pos", "base"] },
                { type: "fold", fields: ["base"] },
            ],
            mark: "point",
            encoding: {
                retain: [...outputs, field].map((field) => ({ field })),
            },
        });
    await bind("base");
    await expect(bind("typo")).rejects.toThrow(/Invalid field "typo"/);
});

import { afterEach, expect, test, vi } from "vitest";
import { createTestEmbed } from "../view/embedTestUtils.js";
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
            {
                contextOptions: {
                    dataflowWorkerFactory:
                        execution === "worker"
                            ? workerFixture().factory
                            : undefined,
                },
            }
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
        const { context, views } = await createTestEmbed({
            data: {
                values: [
                    {
                        ...input,
                        ...(inherit ? { baseQuality: 17 } : { qual: [17] }),
                    },
                    { ...input, qual: [0] },
                ],
            },
            transform: [
                { type: "flatten", fields: ["seq"] },
                { type: "alignmentMismatches" },
                { type: "project", fields: ["base", "baseQuality"] },
            ],
            mark: "point",
        });
        expect(views.root().data.read(all).rows).toEqual([
            { base: "T", baseQuality: 17 },
            { base: "T", baseQuality: 0 },
        ]);
        expect(expanded(context, "alignmentMismatches")).not.toHaveProperty(
            "seq"
        );
    }
);

test("regexFold discovers samples from unused measures before projecting", async () => {
    const { context, views } = await createTestEmbed({
        data: { values: [{ a_x: 1, b_y: 2, locus: "chr1:7", extra: 42 }] },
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
    expect(columns).not.toHaveProperty("extra");
    expect(columns).not.toHaveProperty("x");
    const detail = await views.insert(views.root(), {
        mark: "point",
        transform: [{ type: "project", fields: ["sample", "x"] }],
    });
    expect(detail.data.read(all).rows[0]).toEqual({ sample: "a", x: 1 });
});

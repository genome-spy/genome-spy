import { afterEach, assert, expect, onTestFinished, test, vi } from "vitest";
import * as delimited from "../formats/delimitedRead.js";
import ColumnarReadout from "../columnarReadout.js";
import { createHeadlessEngine } from "../../genomeSpy/headlessBootstrap.js";
import { createViewMutationApi } from "../../view/viewMutationApi.js";

const data = { url: "input.tsv" };
const fold = /** @type {const} */ ({
    type: "regexFold",
    columnRegex: "^(.*)_AF$",
    asValue: "af",
});
const project =
    /** @type {import("../../spec/transform.js").ProjectParams} */ ({
        type: "project",
        fields: ["sample", "af"],
    });
const folded = {
    data,
    transform: [fold, project],
    mark: /** @type {const} */ ("point"),
};

afterEach(() => vi.unstubAllGlobals());

test.each([
    { late: false, requests: 1, data },
    { late: true, requests: 2, data },
    // An explicit parse map already keeps the whole input available.
    {
        late: true,
        requests: 1,
        data: {
            ...data,
            format: { parse: { A_AF: /** @type {const} */ ("number") } },
        },
    },
])(
    "keeps all fields for another reader (late = $late, requests = $requests)",
    async ({ late, requests, data }) => {
        const fetch = vi.fn(async () => new Response("A_AF\tother\n0.1\tleft"));
        vi.stubGlobal("fetch", fetch);
        const whole = {
            name: "whole",
            data,
            mark: /** @type {const} */ ("point"),
        };
        const { view } = await createHeadlessEngine({
            layer: late ? [{ ...folded, data }] : [{ ...folded, data }, whole],
        });
        onTestFinished(() => view.disposeSubtree());
        if (late) {
            const views = createViewMutationApi({ viewRoot: view });
            await views.insert("root", whole);
            await views.insert("root", { ...whole, name: "again" });
        }
        const child = view.getDescendants().find((v) => v.name === "whole");
        expect(Array.from(child.getDataReadout().getData())).toMatchObject([
            { other: "left" },
        ]);
        expect(fetch).toHaveBeenCalledTimes(requests);
    }
);

test("a lookup can reuse the primary URL in the same view", async () => {
    const fetch = vi.fn(
        async () => new Response("A_AF\tid\tother\n0.1\tA\tleft")
    );
    vi.stubGlobal("fetch", fetch);
    const { view } = await createHeadlessEngine({
        ...folded,
        transform: [
            ...folded.transform,
            {
                type: "lookup",
                from: data,
                key: "id",
                fields: "sample",
                values: ["other"],
            },
        ],
    });
    onTestFinished(() => view.disposeSubtree());
    expect(Array.from(view.getDataReadout().getData())).toMatchObject([
        { sample: "A", other: "left" },
    ]);
    expect(fetch).toHaveBeenCalledTimes(1);
});

test("folds aliases in measure order after a dynamic filter", async () => {
    vi.stubGlobal(
        "fetch",
        async () => new Response("first\tsecond\tunused\n4\t0.5\tx")
    );
    const read = vi.spyOn(delimited, "readDelimitedColumns");
    onTestFinished(() => read.mockRestore());
    const { view } = await createHeadlessEngine({
        ...folded,
        params: [{ name: "key", value: "B_DP" }],
        transform: [
            {
                type: "project",
                fields: ["first", "second"],
                as: ["B_DP", "A_AF"],
            },
            { type: "filter", expr: "datum[key] > 0" },
            {
                type: "regexFold",
                columnRegex: ["^(.*)_AF$", "^(.*)_DP$"],
                asValue: ["af", "dp"],
            },
            project,
        ],
    });
    onTestFinished(() => view.disposeSubtree());
    expect(Object.keys(read.mock.results[0].value.columns)).toEqual([
        "first",
        "second",
    ]);
    expect(Array.from(view.getDataReadout().getData())).toMatchObject([
        { sample: "A", af: 0.5 },
        { sample: "B", af: undefined },
    ]);
});

test("distinguishes an empty file from an empty table with declared columns", async () => {
    const encoding = { retain: [{ field: "parsed" }, { field: "typo" }] };
    const mark = /** @type {const} */ ("point");
    const format = { type: /** @type {const} */ ("csv") };
    const { view } = await createHeadlessEngine({
        data: { values: "", format },
        mark,
        encoding,
    });
    onTestFinished(() => view.disposeSubtree());
    expect(view.getDataReadout().getItemCount()).toBe(0);
    await expect(
        createHeadlessEngine({
            data: {
                values: "",
                format: {
                    ...format,
                    columns: ["pos"],
                    parse: { parsed: "number" },
                },
            },
            mark,
            encoding,
        })
    ).rejects.toThrow(/Invalid field "typo".*pos, parsed/);
});

test("preserves attached fields and empty files when folding CSV", async () => {
    vi.stubGlobal(
        "fetch",
        async (/** @type {string} */ url) =>
            new Response(
                url.endsWith("a.csv") ? "A_AF,other\n0.1,left" : "B_AF,other\n"
            )
    );
    const { view } = await createHeadlessEngine({
        ...folded,
        data: {
            url: {
                template: "{patient}.csv",
                values: ["a", "b"],
                field: "patient",
            },
        },
        transform: [
            fold,
            { type: "project", fields: ["patient", "sample", "af"] },
        ],
    });
    onTestFinished(() => view.disposeSubtree());
    expect(Array.from(view.getDataReadout().getData())).toMatchObject([
        { patient: "a", sample: "A", af: 0.1 },
    ]);
});

test.each(["typo", "A_AF", "skipped"])(
    "keeps Project diagnostics for %s",
    async (field) => {
        vi.stubGlobal(
            "fetch",
            async () => new Response("A_AF\tother\tskipped\n0.1\tleft\t0")
        );
        vi.spyOn(console, "error").mockImplementation(() => {});
        const { view } = await createHeadlessEngine({
            ...folded,
            transform: [
                { ...fold, skipRegex: "^skipped$" },
                { type: "project", fields: [field] },
            ],
        });
        onTestFinished(() => view.disposeSubtree());
        const readout = view.getDataReadout();
        assert(readout instanceof ColumnarReadout);
        assert(readout.failure.error instanceof Error);
        expect(readout.failure.error.message).toContain(
            `Invalid field "${field}". Available fields or properties: other, sample, af`
        );
    }
);

test("keeps category filter inputs without a static field mapping", async () => {
    vi.stubGlobal(
        "fetch",
        async () => new Response("A_AF\tgroup\n0.1\tA\n0.2\tB")
    );
    const { view } = await createHeadlessEngine({
        ...folded,
        params: [
            {
                name: "focus",
                select: { type: "point", encodings: ["color"] },
                value: [{ color: "A" }],
            },
        ],
        transform: [
            { type: "filter", param: "focus", fields: { color: "group" } },
            ...folded.transform,
        ],
        encoding: {
            color: {
                field: "sample",
                type: "nominal",
                scale: { domain: ["A"] },
            },
        },
    });
    onTestFinished(() => view.disposeSubtree());
    expect(Array.from(view.getDataReadout().getData())).toMatchObject([
        { af: 0.1 },
    ]);
});

test("keeps every dynamic filter input across parameter changes", async () => {
    vi.stubGlobal(
        "fetch",
        async () => new Response("A_AF\tq\tx\n0.1\t1\t0\n0.2\t0\t1")
    );
    const { view } = await createHeadlessEngine({
        ...folded,
        params: [{ name: "key", value: "q" }],
        transform: [
            { type: "filter", expr: "datum[key] > 0" },
            ...folded.transform,
        ],
    });
    onTestFinished(() => view.disposeSubtree());
    const rows = () => Array.from(view.getDataReadout().getData());
    expect(rows()).toMatchObject([{ af: 0.1 }]);
    view.paramRuntime.setValue("key", "x");
    await view.paramRuntime.whenPropagated();
    expect(rows()).toMatchObject([{ af: 0.2 }]);
});

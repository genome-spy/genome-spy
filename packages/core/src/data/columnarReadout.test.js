import { expect, test, vi } from "vitest";
import { createCollect } from "./columnar/transforms/collect.js";
import { snapshot } from "./columnar/collector.js";
import { dictionaryColumn } from "./columnar/dictionaryColumn.js";
import { lazyStringColumn } from "./columnar/lazyStringColumn.js";
import { structColumn } from "./columnar/nestedColumns.js";
import { packRows } from "./columnar/fromRows.js";
import { UNIQUE_ID_KEY } from "./columnar/kernels/identifierAllocator.js";
import ColumnarReadout from "./columnarReadout.js";
import { toRegularArray } from "../utils/domainArray.js";
import { createTablePacker } from "./worker/packTable.js";
import { fieldDomain, preparedDomains } from "./fieldDomain.js";
import { createAccessor } from "../encoder/accessor.js";

/** @param {ColumnarReadout} readout @param {Record<string, unknown>[]} rows @param {number} [revision] */
function publish(readout, rows, revision = 1) {
    readout.install({
        status: "ready",
        snapshot: snapshot([{ key: null, blocks: [packRows(rows)] }], revision),
    });
    readout.notify();
}

/** @param {string} field */
function accessor(field) {
    return /** @type {import("../types/encoder.js").Accessor<number>} */ (
        (/** @type {Record<string, number>} */ row) => row[field]
    );
}

test("preserves distinct facets even when JSON representations match", () => {
    const labels = [
        null,
        NaN,
        Infinity,
        undefined,
        "NaN",
        new Date(0),
        new Date(0).toISOString(),
    ];
    const block = packRows(
        [...labels, NaN, new Date(0)].map((label, id) => ({ label, id }))
    );
    const facets = createCollect({ groupby: ["label"] }).run(
        [{ key: null, blocks: [block] }],
        {},
        {}
    );
    const readout = new ColumnarReadout();
    readout.install({ status: "ready", snapshot: snapshot(facets, 1) });

    expect(Array.from(readout.getFacetIds())).toEqual(
        labels.map((label) => [label])
    );
    expect(
        labels.map((label) =>
            Array.from(readout.getFacetRows([label]), (row) => row.id)
        )
    ).toEqual([[0], [1, 7], [2], [3], [4], [5, 8], [6]]);
});

test("nested domains visit selected positions without decoding other columns", () => {
    const readout = new ColumnarReadout();
    const read = vi.fn(() => "unrelated");
    const block = {
        length: 4,
        columns: {
            sample: structColumn(4, {
                score: [9, 3, "1", 6],
                label: lazyStringColumn(4, { read, decodeAll: vi.fn() }),
            }),
        },
        selection: Uint32Array.of(3, 1, 2, 1),
    };
    readout.install({
        status: "ready",
        snapshot: snapshot([{ key: null, blocks: [block] }], 1),
    });
    const score = createAccessor(
        "y",
        { field: "sample.score", type: "quantitative" },
        { createExpression: vi.fn() }
    );
    expect(Array.from(readout.getDomain("quantitative", score))).toEqual([
        3, 6,
    ]);
    expect(read).not.toHaveBeenCalled();
});

test("worker extrema respect selections and leave missing-field diagnostics to the accessor", () => {
    const readout = new ColumnarReadout();
    const columns = { score: [".", 3, Infinity, NaN, 8, 11, "", "12"] };
    const runtime = {
        createExpression: vi.fn(),
        getSpecLocation: () => ({ origin: "test", path: ["field"] }),
    };
    // A secondary channel inherits the type of its scale.
    const score = createAccessor("y2", { field: "score" }, runtime);
    const missing = createAccessor("y", { field: "missing" }, runtime);
    const request = fieldDomain("quantitative", score);
    const index = fieldDomain("index", score);
    const raw = { ...request, finite: false };
    const fields = [fieldDomain("quantitative", missing), request, index, raw];
    const cases = [
        { rows: [0, 1, 2, 3, 4, 6, 7], expected: [3, 8] },
        { rows: [5, 5], expected: [11, 11] },
        { rows: [], expected: [] },
    ];
    for (const [revision, { rows, expected }] of cases.entries()) {
        const block = {
            columns,
            length: columns.score.length,
            selection: Uint32Array.from(rows),
        };
        const { pack, domains } = createTablePacker();
        const table = pack([{ key: null, blocks: [block] }], {
            domains: fields,
        });
        const summaries = domains.get(table);
        expect(summaries).toContainEqual({ ...request, values: expected });

        preparedDomains.set(table, summaries);
        readout.install({
            status: "ready",
            snapshot: snapshot(table, revision),
        });
        const extent = () => readout.getDomain("quantitative", score);
        extent().extend(99);
        expect(Array.from(extent())).toEqual(expected);
        if (revision === 0) {
            expect(summaries).not.toContainEqual(expect.objectContaining(raw));
            expect(summaries).toContainEqual({ ...index, values: [3, 12] });
            expect(Array.from(readout.getDomain("index", score))).toEqual([
                3, 12,
            ]);
            expect(Array.from(readout.getDomain("locus", score))).toEqual([
                3, 12,
            ]);
            expect(() => readout.getDomain("quantitative", missing)).toThrow(
                expect.objectContaining({
                    specLocation: runtime.getSpecLocation(),
                })
            );
        }
    }
});

test("discovers used dictionary labels in logical first-use order", () => {
    const readout = new ColumnarReadout();
    const first = {
        length: 4,
        columns: {
            sample: dictionaryColumn(Uint8Array.of(1, 0, 2, 3), [
                "a",
                "b",
                "a",
                "c",
            ]),
        },
    };
    const second = {
        length: 4,
        columns: {
            sample: dictionaryColumn(
                Uint8Array.of(1, 2, 0, 0),
                ["d", "a", "unused"],
                Uint8Array.of(0b1101)
            ),
        },
    };
    const field = createAccessor(
        "color",
        { field: "sample", type: "nominal" },
        {
            createExpression: vi.fn(),
        }
    );
    /** @param {import("./columnar/table.js").Block[]} blocks */
    const labels = (blocks) => {
        readout.install({
            status: "ready",
            snapshot: snapshot([{ key: null, blocks }], 1),
        });
        return Array.from(readout.getDomain("nominal", field));
    };
    expect(labels([first, second])).toEqual(["b", "a", "c", "d"]);
    expect(
        labels([{ ...first, selection: Uint32Array.of(2, 0, 1) }, second])
    ).toEqual(["a", "b", "d"]);
});

test("enumerates repeated selections in order and preserves absent fields", () => {
    /** @type {Record<string, unknown>} */
    const first = { id: "a", value: undefined };
    const second = { id: "b" };
    const third = { id: "c", ["__proto__"]: 3 };
    const block = {
        ...packRows([first, second, third]),
        selection: Uint32Array.of(1, 2, 0, 1),
    };
    const readout = new ColumnarReadout();
    readout.install({
        status: "ready",
        snapshot: snapshot([{ key: null, blocks: [block] }], 1),
    });

    expect(Array.from(readout.getData())).toStrictEqual([
        second,
        third,
        first,
        second,
    ]);
});

test("reads record fields only for matching rows, in logical facet order", () => {
    const outsidePayload = vi.fn(() => "outside");
    const payload = ["outside", "first", "second"];
    Object.defineProperty(payload, 0, { get: outsidePayload });

    const block = {
        length: 3,
        columns: { pos: Float64Array.of(3, 5, 6), payload },
        selection: Uint32Array.of(2, 0, 1, 2),
    };
    const readout = new ColumnarReadout();
    readout.install({
        status: "ready",
        snapshot: snapshot([{ key: ["sample"], blocks: [block] }], 1),
    });
    const pos = createAccessor(
        "x",
        { field: "pos", type: "quantitative" },
        { createExpression: vi.fn() }
    );
    const visit = vi.fn();
    readout.visitMatchingFacetRows(
        ["sample"],
        pos,
        undefined,
        (value) => (value === 5 || value === 6 ? value - 5 : undefined),
        visit
    );

    expect(visit.mock.calls).toEqual([
        [{ pos: 6, payload: "second" }, 1],
        [{ pos: 5, payload: "first" }, 0],
        [{ pos: 6, payload: "second" }, 1],
    ]);
    expect(outsidePayload).not.toHaveBeenCalled();
});

test("samples numeric scores in logical order without reading other fields", () => {
    const readPayload = vi.fn(() => "unrelated");
    const payload = new Array(3);
    for (let i = 0; i < payload.length; i++) {
        Object.defineProperty(payload, i, { get: readPayload });
    }
    const readout = new ColumnarReadout();
    readout.install({
        status: "ready",
        snapshot: snapshot(
            [
                {
                    key: ["facet"],
                    blocks: [
                        {
                            length: 3,
                            columns: { score: [3, null, 9], payload },
                            selection: Uint32Array.of(2, 1, 2),
                        },
                        { length: 1, columns: { score: Float64Array.of(5) } },
                    ],
                },
            ],
            1
        ),
    });
    const score = createAccessor(
        "semanticScore",
        { field: "score", type: "quantitative" },
        { createExpression: vi.fn() }
    ).asNumberAccessor();

    expect(readout.sampleNumericField(score, 10)).toEqual(
        Float32Array.of(9, NaN, 9, 5)
    );
    expect(readPayload).not.toHaveBeenCalled();
});

test("keeps scalar types distinct in composite keys across publications", () => {
    const readout = new ColumnarReadout();
    const records = [1, "1", true, "true"].map((id) => ({ id, chrom: "chr1" }));
    publish(readout, records);
    const key = ["id", "chrom"];
    for (const record of records) {
        expect(readout.findDatumByKey(key, [record.id, "chr1"])).toEqual(
            record
        );
    }
    expect(readout.findDatumByKey(key, [1, "chr2"])).toBeUndefined();

    publish(readout, [{ id: 1, chrom: "chr1", pos: 30 }], 2);
    expect(readout.findDatumByKey(key, ["1", "chr1"])).toBeUndefined();
    expect(readout.findDatumByKey(key, [1, "chr1"])).toMatchObject({ pos: 30 });
});

test("rejects duplicate and nullish keys in the accepted publication", () => {
    const readout = new ColumnarReadout();
    publish(readout, [
        { id: "a", chrom: "chr1" },
        { id: "a", chrom: "chr1" },
    ]);
    expect(() =>
        readout.findDatumByKey(["id", "chrom"], ["a", "chr1"])
    ).toThrow(/Duplicate key/);

    publish(readout, [{ id: undefined }], 2);
    expect(() => readout.findDatumByKey(["id"], ["a"])).toThrow(/undefined/);
});

test("finds only selected picking IDs and invalidates the last hit on replacement", () => {
    const readout = new ColumnarReadout();
    const first = { id: "first physical row", [UNIQUE_ID_KEY]: 10 };
    const excluded = { id: "excluded", [UNIQUE_ID_KEY]: 11 };
    const firstSelected = { id: "first selected row", [UNIQUE_ID_KEY]: 10 };
    const last = { id: "last", [UNIQUE_ID_KEY]: 12 };
    const block = packRows([
        first,
        excluded,
        firstSelected,
        last,
        { id: "string", [UNIQUE_ID_KEY]: "12" },
    ]);
    /** @param {Uint32Array} selection @param {number} revision */
    const install = (selection, revision) =>
        readout.install({
            status: "ready",
            snapshot: snapshot(
                [{ key: ["facet"], blocks: [{ ...block, selection }] }],
                revision
            ),
        });

    install(Uint32Array.of(2, 0, 4, 3), 1);
    expect(readout.findDatumByUniqueId(10)).toEqual(firstSelected);
    expect(readout.findDatumByUniqueId(11)).toBeUndefined();
    expect(readout.findDatumByUniqueId(12)).toEqual(last);

    install(Uint32Array.of(0, 1), 2);
    expect(readout.findDatumByUniqueId(12)).toBeUndefined();
    expect(readout.findDatumByUniqueId(10)).toEqual(first);
    expect(readout.findDatumByUniqueId(11)).toEqual(excluded);
});

test("finds sparse picking IDs in logical order across blocks and facets", () => {
    const readout = new ColumnarReadout();
    const early = { id: "early", [UNIQUE_ID_KEY]: 2 ** 40 + 20 };
    const late = { id: "late", [UNIQUE_ID_KEY]: 20 };
    readout.install({
        status: "ready",
        snapshot: snapshot(
            [
                {
                    key: ["first"],
                    blocks: [
                        packRows([{ id: "no picking ID" }]),
                        {
                            length: 2,
                            columns: {
                                [UNIQUE_ID_KEY]: Uint32Array.of(
                                    0xffff_fffe,
                                    0x8000_0000
                                ),
                            },
                            selection: Uint32Array.of(1, 0),
                        },
                        packRows([
                            early,
                            { id: "unset", [UNIQUE_ID_KEY]: undefined },
                            { id: "missing" },
                            late,
                        ]),
                    ],
                },
                {
                    key: ["second"],
                    blocks: [packRows([{ ...early, id: "duplicate" }])],
                },
            ],
            1
        ),
    });

    expect(readout.findDatumByUniqueId(early[UNIQUE_ID_KEY])).toEqual(early);
    expect(readout.findDatumByUniqueId(0x8000_0000)).toEqual({
        [UNIQUE_ID_KEY]: 0x8000_0000,
    });
    expect(readout.findDatumByUniqueId(20)).toEqual(late);
    expect(readout.findDatumByUniqueId(21)).toBeUndefined();
});

test("reuses picking lookups across publications that share a block", () => {
    const readUnpickedId = vi.fn(() => 11);
    const ids = [10, 11, 12];
    // Hovering over other IDs must not reread this row, even in a sibling view.
    Object.defineProperty(ids, 1, { get: readUnpickedId });
    const block = { length: ids.length, columns: { [UNIQUE_ID_KEY]: ids } };
    const first = new ColumnarReadout();
    const second = new ColumnarReadout();
    for (const [index, readout] of [first, second].entries()) {
        readout.install({
            status: "ready",
            snapshot: snapshot([{ key: null, blocks: [block] }], index + 1),
        });
    }

    expect(first.findDatumByUniqueId(10)?.[UNIQUE_ID_KEY]).toBe(10);
    readUnpickedId.mockClear();

    expect(first.findDatumByUniqueId(12)?.[UNIQUE_ID_KEY]).toBe(12);
    expect(second.findDatumByUniqueId(12)?.[UNIQUE_ID_KEY]).toBe(12);
    expect(second.findDatumByUniqueId(13)).toBeUndefined();
    expect(readUnpickedId).not.toHaveBeenCalled();
});

test.each([
    { mode: /** @type {const} */ ("intersect"), expected: [20, 30] },
    { mode: /** @type {const} */ ("contain"), expected: [25, 30] },
])(
    "uses exact point and interval boundaries with a reversed viewport in $mode mode",
    ({ mode, expected }) => {
        const readout = new ColumnarReadout();
        publish(readout, [
            { x: 0, x2: 2, y: 10 },
            { x: 2, x2: 4, y: 20 },
            { x: 3, x2: 3, y: 30 },
            { x: 3, x2: 2, y: 25 },
            { x: 4, x2: 5, y: 40 },
            { x: "", x2: 3, y: 50 },
            { x: 2, x2: Infinity, y: 60 },
        ]);
        const domain = readout.getViewportDomain(
            "quantitative",
            accessor("y"),
            [
                {
                    channel: "x",
                    domain: [3, 2],
                    accessor: accessor("x"),
                    accessor2: accessor("x2"),
                    mode,
                },
            ]
        );
        expect(toRegularArray(domain)).toEqual(expected);
    }
);

test("combines viewport constraints across facets", () => {
    const readout = new ColumnarReadout();
    readout.install({
        status: "ready",
        snapshot: snapshot(
            [
                {
                    key: ["a"],
                    blocks: [
                        packRows([
                            { x: 1, y: 10, size: 100 },
                            { x: 2, y: 20, size: 200 },
                        ]),
                    ],
                },
                {
                    key: ["b"],
                    blocks: [
                        packRows([
                            { x: 5, y: 12, size: 500 },
                            { x: 10, y: 12, size: 1000 },
                        ]),
                    ],
                },
            ],
            1
        ),
    });
    const domain = readout.getViewportDomain("quantitative", accessor("size"), [
        { channel: "x", domain: [0, 6], accessor: accessor("x") },
        { channel: "y", domain: [0, 15], accessor: accessor("y") },
    ]);
    expect(toRegularArray(domain)).toEqual([100, 500]);
});

test("caches domains per publication and notifies domain subscribers before data observers", () => {
    const readout = new ColumnarReadout();
    /** @type {string[]} */
    const seen = [];
    readout.subscribeDomainChanges(() => seen.push("domain"));
    readout.observe(() => seen.push("data"));

    const domain = vi.fn(() =>
        readout.getDomain("quantitative", accessor("x"))
    );
    publish(readout, [{ x: 1 }, { x: 3 }]);
    expect(toRegularArray(readout.getCachedDomain("x", domain))).toEqual([
        1, 3,
    ]);
    readout.getCachedDomain("x", domain);
    expect(domain).toHaveBeenCalledOnce();

    publish(readout, [{ x: 10 }, { x: 20 }], 2);
    expect(toRegularArray(readout.getCachedDomain("x", domain))).toEqual([
        10, 20,
    ]);
    expect(domain).toHaveBeenCalledTimes(2);
    expect(seen).toEqual(["domain", "data", "domain", "data"]);
});

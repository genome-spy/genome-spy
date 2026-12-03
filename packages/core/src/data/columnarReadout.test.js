import { expect, test, vi } from "vitest";
import { snapshot } from "./columnar/collector.js";
import { dictionaryColumn } from "./columnar/dictionaryColumn.js";
import { packRows } from "./columnar/fromRows.js";
import { UNIQUE_ID_KEY } from "./columnar/kernels/identifierAllocator.js";
import ColumnarReadout from "./columnarReadout.js";
import { toRegularArray } from "../utils/domainArray.js";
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
    /** @param {import("./columnar/block.js").Block[]} blocks */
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

test("finds composite keys and invalidates the index after a new publication", () => {
    const readout = new ColumnarReadout();
    publish(readout, [
        { id: "a", chrom: "chr1", pos: 10 },
        { id: "a", chrom: "chr2", pos: 20 },
    ]);
    const key = ["id", "chrom"];
    expect(readout.findDatumByKey(key, ["a", "chr2"])).toEqual({
        id: "a",
        chrom: "chr2",
        pos: 20,
    });
    expect(readout.findDatumByKey(key, ["a", "chr3"])).toBeUndefined();

    publish(readout, [{ id: "a", chrom: "chr2", pos: 30 }], 2);
    expect(readout.findDatumByKey(key, ["a", "chr1"])).toBeUndefined();
    expect(readout.findDatumByKey(key, ["a", "chr2"])).toMatchObject({
        pos: 30,
    });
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
    const first = { id: "visible", [UNIQUE_ID_KEY]: 10 };
    const second = { id: "excluded", [UNIQUE_ID_KEY]: 20 };
    readout.install({
        status: "ready",
        snapshot: snapshot(
            [
                {
                    key: ["facet"],
                    blocks: [
                        {
                            ...packRows([first, second]),
                            selection: Uint32Array.of(0),
                        },
                    ],
                },
            ],
            1
        ),
    });

    expect(readout.findDatumByUniqueId(10)).toEqual(first);
    expect(readout.findDatumByUniqueId(20)).toBeUndefined();
    publish(readout, [{ ...second, [UNIQUE_ID_KEY]: 10 }], 2);
    expect(readout.findDatumByUniqueId(10)).toMatchObject({ id: "excluded" });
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

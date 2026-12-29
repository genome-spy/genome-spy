import "../../../scales/scaleResolution.js"; // Register index as a continuous scale.
import { describe, expect, test } from "vitest";
import createIndexer from "../../../utils/indexer.js";
import ColumnarReadout from "../../../data/columnarReadout.js";
import { snapshot } from "../../../data/columnar/collector.js";
import { packRows } from "../../../data/columnar/fromRows.js";
import getMetrics from "../fonts/bmFontMetrics.js";
import latoRegular from "../fonts/Lato-Regular.json" with { type: "json" };
import { createAccessor } from "../../../encoder/accessor.js";
import {
    InstancedStripVertexBuilder,
    PointVertexBuilder,
    QuadVertexBuilder,
    TextVertexBuilder,
} from "./dataToVertices.js";

function makeScale() {
    return /** @type {any} */ ({
        type: "linear",
        domain: () => [0, 100],
    });
}

/**
 * @param {string} field
 */
function makeAccessor(field) {
    /** @param {Record<string, any>} datum */
    const accessor = (datum) => datum[field];
    accessor.constant = false;
    return accessor;
}

/**
 * @param {string} field
 * @param {boolean} [buildIndex=false]
 */
function makeEncoder(field, buildIndex = false) {
    return /** @type {any} */ ({
        branches: [{ accessor: makeAccessor(field) }],
        channelDef: { field, buildIndex },
        constant: false,
        scale: makeScale(),
    });
}

/** @param {import("../../../data/columnar/table.js").Table} facets */
function readyReadout(facets) {
    const readout = new ColumnarReadout();
    readout.install({ status: "ready", snapshot: snapshot(facets, 1) });
    return readout;
}

/**
 * @param {Parameters<typeof packRows>[0]} rows
 * @param {readonly unknown[] | null} [key]
 */
function readoutForRows(rows, key = null) {
    return readyReadout([{ key, blocks: [packRows(rows)] }]);
}

describe("Vertex builders", () => {
    test("reads selected column values across blocks without touching unused columns", () => {
        const encoder = makeEncoder("x");
        encoder.branches[0].accessor = createAccessor(
            "x",
            { field: "x", type: "quantitative" },
            undefined
        );
        const builder = new PointVertexBuilder({
            encoders: { x: encoder },
            attributes: ["x"],
            numItems: 10_001, // Exercise the dense, single-vertex writer.
        });

        // The selected field is sufficient for vertex preparation. Materializing
        // a whole record would touch the unused column and fail this check.
        const block = packRows([{ x: 10 }, { x: "20" }, { x: 30 }]);
        const unused = Array(3);
        Object.defineProperty(unused, 0, {
            get() {
                throw new Error("Unexpected record materialization");
            },
        });
        const readout = readyReadout([
            {
                key: ["A"],
                blocks: [
                    {
                        ...block,
                        columns: { ...block.columns, unused },
                        selection: Uint32Array.of(2, 0, 2, 1),
                    },
                    packRows([{ x: 40 }]),
                ],
            },
            { key: ["empty"], blocks: [] },
        ]);

        builder.addReadout(readout);
        expect(builder.toArrays().arrays.attr_x.data.slice(0, 5)).toEqual(
            Float32Array.of(30, 10, 30, NaN, 40)
        );
        expect(builder.rangeMap.get(["A"])).toMatchObject({
            offset: 0,
            count: 5,
        });
        expect(builder.rangeMap.has(["empty"])).toBe(false);
    });

    test("keeps an accessor's record semantics when it needs multiple fields", () => {
        const encoder = makeEncoder("x");
        const accessor = makeAccessor("x");
        const expression = (/** @type {{x: number, offset: number}} */ row) =>
            row.x + row.offset;
        encoder.branches[0].accessor = Object.assign(expression, {
            ...accessor,
            asNumberAccessor: () => expression,
        });
        const readout = readyReadout([
            {
                key: null,
                blocks: [
                    {
                        ...packRows([
                            { x: 3, offset: 1 },
                            { x: 5, offset: 2 },
                        ]),
                        selection: Uint32Array.of(1, 0),
                    },
                ],
            },
        ]);
        const builder = new InstancedStripVertexBuilder({
            encoders: { x: encoder },
            attributes: ["x"],
            numItems: 2,
        });

        builder.addReadout(readout);
        expect(builder.toArrays().arrays.attr_x).toMatchObject({
            data: Float32Array.of(7, 4),
            divisor: 1,
        });
        expect(builder.rangeMap.get(undefined).count).toBe(2);
    });

    test("reports a missing field in a selected row at the authored encoding", () => {
        const specLocation = { origin: "track.json", path: ["field"] };
        const encoder = makeEncoder("x");
        encoder.branches[0].accessor = createAccessor(
            "x",
            { field: "x", type: "quantitative" },
            {
                createExpression: () => {
                    throw new Error("Unexpected expression");
                },
                getSpecLocation: () => specLocation,
            }
        );
        const builder = new PointVertexBuilder({
            encoders: { x: encoder },
            attributes: ["x"],
            numItems: 1,
        });
        const block = packRows([{ x: 10 }, { label: "second" }]);
        const readout = readyReadout([
            {
                key: null,
                blocks: [{ ...block, selection: Uint32Array.of(1) }],
            },
        ]);

        expect(() => builder.addReadout(readout)).toThrow(
            expect.objectContaining({
                message:
                    'Invalid field "x". Available fields or properties: label',
                specLocation,
            })
        );
    });

    test("direct colors use one RGBA8 word per point", () => {
        const encoder = makeEncoder("paint");
        encoder.scale = { type: "null" };
        const builder = new PointVertexBuilder({
            encoders: { fill: encoder },
            attributes: ["fill"],
            numItems: 2,
        });
        builder.addReadout(readoutForRows([{ paint: "#11336680" }, {}]));

        const attribute = builder.toArrays().arrays.attr_fill;
        expect(attribute.numComponents).toBe(1);
        expect(attribute.data).toEqual(Uint32Array.of(0x80663311, 0));
    });

    test("shares one numeric field only between compatible attributes", () => {
        const index = makeEncoder("n");
        index.scale = { type: "index", domain: () => [0, 10] };
        const builder = new PointVertexBuilder({
            encoders: { x: makeEncoder("n"), y: index, size: makeEncoder("n") },
            attributes: ["x", "y", "size"],
            numItems: 1,
        });
        builder.addReadout(readoutForRows([{ n: 7 }]));

        const { arrays } = builder.toArrays();
        expect(arrays.attr_size_x.data).toEqual(Float32Array.of(7));
        expect(arrays.attr_y.data).toEqual(Uint32Array.of(7));
    });

    test("categorical attributes preserve IDs beyond the 16-bit boundary", () => {
        // Stable IDs can outgrow the active domain after repeated replacement.
        const indexer = createIndexer();
        indexer.addAll(Array.from({ length: 65537 }, (_, i) => "category" + i));
        const encoder = makeEncoder("category");
        encoder.scale = { type: "band", props: { domainIndexer: indexer } };
        const builder = new PointVertexBuilder({
            encoders: { x: encoder },
            attributes: ["x"],
            numItems: 2,
        });
        builder.addReadout(
            readoutForRows([
                { category: "category0" },
                { category: "category65536" },
            ])
        );

        expect(Array.from(builder.toArrays().arrays.attr_x.data)).toEqual([
            0, 65536,
        ]);
    });

    test("keeps label attributes and ranges aligned when spaces and breaks emit no vertices", () => {
        const metrics = getMetrics(latoRegular);
        const text = makeEncoder("label");
        text.scale = undefined;
        text.branches[0].accessor = createAccessor(
            "text",
            { field: "label" },
            undefined
        );
        const x = makeEncoder("x", true);
        x.scale = { type: "index", domain: () => [0, 2 ** 33] };
        const builder = new TextVertexBuilder({
            encoders: { x, text },
            attributes: ["x"],
            numCharacters: 7,
            formatText: String,
            fontMetrics: metrics,
            properties: { multiline: true, ranged: true },
        });

        builder.addReadout(
            readyReadout([
                {
                    key: ["a"],
                    blocks: [
                        packRows([
                            { x: 1, label: "A B\nD" },
                            { x: 2, label: " " },
                        ]),
                    ],
                },
                {
                    key: ["b"],
                    blocks: [packRows([{ x: 2 ** 32 + 3, label: "C" }])],
                },
            ])
        );

        const { arrays, rangeMap, vertexCount } = builder.toArrays();
        expect(vertexCount).toBe(24);
        expect(rangeMap.get(["b"])).toMatchObject({ offset: 18, count: 6 });
        expect(rangeMap.get(["b"]).xIndex(2 ** 32, 2 ** 32 + 4)).toEqual([
            18, 24,
        ]);
        expect(arrays.width.data[35]).toBeCloseTo(1.2);
        expect(arrays.width.data[34]).toBeCloseTo(metrics.measureWidth("A B"));
        expect(
            arrays.vertexCoord.data[12] - arrays.vertexCoord.data[0]
        ).toBeCloseTo(metrics.measureWidth("A "));
        expect(arrays.attr_x.data.slice(44, 48)).toEqual(
            Uint32Array.of(2 ** 20, 3, 2 ** 20, 3)
        );
    });

    test.each([3, 2000])(
        "expands selected intervals and indexes their full vertex ranges at capacity %i",
        (numItems) => {
            const x = makeEncoder("x", true);
            const x2 = makeEncoder("x2");
            x.branches[0].accessor = createAccessor(
                "x",
                { field: "x", type: "quantitative" },
                undefined
            );
            x2.scale = x.scale;
            const builder = new QuadVertexBuilder({
                encoders: { x, x2 },
                attributes: ["x", "x2"],
                numItems,
            });

            // Combine a dense field with a record accessor at a nonzero offset.
            const block = packRows([
                { x: 20, x2: 22 },
                { x: 10, x2: 12 },
            ]);
            builder.addReadout(
                readyReadout([
                    { key: ["a"], blocks: [packRows([{ x: "5", x2: 8 }])] },
                    {
                        key: ["b"],
                        blocks: [{ ...block, selection: Uint32Array.of(1, 0) }],
                    },
                ])
            );

            const { arrays, rangeMap } = builder.toArrays();
            expect(arrays.attr_x.data[5]).toBeNaN();
            expect(Array.from(arrays.attr_x.data.slice(6, 18))).toEqual([
                10, 10, 10, 10, 10, 10, 20, 20, 20, 20, 20, 20,
            ]);
            const range = rangeMap.get(["b"]);
            expect(range.xIndex(11, 13)).toEqual([6, 12]);
            expect(range.xIndex(21, 23)).toEqual([12, 18]);
        }
    );

    test("PointVertexBuilder builds x-indexes from generated vertex buffers", () => {
        const builder = new PointVertexBuilder({
            encoders: {
                x: makeEncoder("x", true),
            },
            attributes: ["x"],
            numItems: 3,
        });

        builder.addReadout(
            readoutForRows([{ x: 0 }, { x: 20 }, { x: 40 }], ["facet"])
        );

        const rangeEntry = builder.rangeMap.get(["facet"]);

        expect(rangeEntry.count).toBe(3);
        expect(rangeEntry.xIndex).toBeTypeOf("function");
        expect(rangeEntry.xIndex(-1, 100)).toEqual([0, 3]);
        expect(rangeEntry.xIndex(19, 21)).toEqual([1, 2]);
    });

    test("InstancedStripVertexBuilder keeps the x-index aligned with instanced vertex ranges", () => {
        const builder = new InstancedStripVertexBuilder({
            encoders: {
                x: makeEncoder("x", true),
            },
            attributes: ["x"],
            numItems: 2,
        });

        builder.addReadout(readoutForRows([{ x: 5 }, { x: 15 }], ["facet"]));

        const rangeEntry = builder.rangeMap.get(["facet"]);

        expect(rangeEntry.count).toBe(2);
        expect(rangeEntry.xIndex).toBeTypeOf("function");
        expect(rangeEntry.xIndex(15.1, 15.9)).toEqual([1, 2]);
    });
});

import { describe, expect, test, vi } from "vitest";

import { packRows } from "../../data/columnar/fromRows.js";
import { snapshot } from "../../data/columnar/collector.js";
import ColumnarReadout from "../../data/columnarReadout.js";
import PlacementSource from "../../view/layout/placementSource.js";
import { getPackedMarkData, getPackedMarkRange } from "./webGpuMarkData.js";

/** @param {number} value */
function constantEncoder(value) {
    return Object.assign(() => value, {
        branches: [],
        channelDef: { value },
        constant: true,
    });
}

/** @param {any} scale @param {string} [field] */
function createXEncoder(scale, field = "x") {
    const accessor = Object.assign(
        (/** @type {Record<string, number>} */ datum) => datum[field],
        {
            asNumberAccessor() {
                return accessor;
            },
            channel: "x",
            channelDef: { field },
            constant: false,
            fields: [field],
            fieldBinding: { field },
        }
    );
    return Object.assign(
        (/** @type {Record<string, number>} */ datum) => scale(accessor(datum)),
        {
            branches: [{ accessor, predicate: () => true }],
            channelDef: { field, buildIndex: true },
            constant: false,
            scale,
        }
    );
}

/** @param {Map<import("../../data/dataReadout.js").FacetId, import("../../data/dataReadout.js").Datum[]>} facetBatches */
function createReadout(facetBatches, dataRevision = 0) {
    const readout = new ColumnarReadout();
    readout.install({
        status: "ready",
        snapshot: snapshot(
            Array.from(facetBatches, ([key, rows]) => ({
                key: key ?? null,
                blocks: [packRows(rows)],
            })),
            dataRevision
        ),
    });
    return readout;
}

/** @param {Map<import("../../data/dataReadout.js").FacetId, import("../../data/dataReadout.js").Datum[]>} facetBatches */
function createIndexedMark(facetBatches) {
    const scale = Object.assign((/** @type {number} */ value) => value, {
        type: "linear",
        domain: () => [0, 100],
        range: () => [0, 1],
    });
    const collector = createReadout(facetBatches);
    const scaleResolution = {
        getAxisLength: () => 100,
        getScale: () => scale,
        zoomExtent: [0, 100],
    };
    const mark = /** @type {any} */ ({
        encoders: {
            size: constantEncoder(0),
            strokeWidth: constantEncoder(0),
            x: createXEncoder(scale),
        },
        getType: () => "point",
        properties: { minPickingSize: 0 },
        unitView: {
            getDataReadout: () => collector,
            getPathString: () => "test",
            getEncodingScaleResolution: () => scaleResolution,
            paramRuntime: { evaluateAndGet: vi.fn() },
        },
    });
    return { collector, mark, scale, scaleResolution };
}

describe("WebGPU mark data", () => {
    test("indexes matching endpoints in logical facet order", () => {
        const firstFacet = ["first"];
        const secondFacet = ["second"];
        const fixture = createIndexedMark(new Map());
        fixture.mark.getType = () => "rect";
        fixture.mark.encoders.x2 = createXEncoder(fixture.scale);
        fixture.collector.install({
            status: "ready",
            snapshot: snapshot(
                [
                    {
                        key: firstFacet,
                        blocks: [packRows([{ x: 10 }, { x: 20 }])],
                    },
                    {
                        key: secondFacet,
                        blocks: [
                            {
                                ...packRows([{ x: 80 }, { x: 70 }]),
                                selection: Uint32Array.of(1, 1, 0),
                            },
                        ],
                    },
                ],
                1
            ),
        });
        const source = new PlacementSource();
        source.replaceTopology([firstFacet, secondFacet], new Float32Array(8));
        const packed = getPackedMarkData(fixture.mark, source);
        const secondRange = getPackedMarkRange(
            { placement: { source, index: 1 } },
            packed
        );
        const target = /** @type {[number, number]} */ ([0, 0]);
        expect(secondRange).toMatchObject({
            firstInstance: 2,
            instanceCount: 3,
        });
        secondRange.xIndex(70, 80, target);
        expect(target).toEqual([2, 4]);
        expect(secondRange.xIndex(85, 90)).toEqual([5, 5]);
    });

    test.each([NaN, 5])("disables a point index with a final x of %s", (x) => {
        const { mark } = createIndexedMark(
            new Map([[undefined, [{ x: 10 }, { x }]]])
        );
        expect(
            getPackedMarkData(mark).ranges.get(undefined)?.xIndex
        ).toBeUndefined();
    });

    test("indexes an interval that overlaps the query from the left", () => {
        const { mark, scale } = createIndexedMark(
            new Map([[undefined, [{ x: 10, end: 80 }]]])
        );
        mark.getType = () => "rect";
        mark.encoders.x2 = createXEncoder(scale, "end");
        const range = getPackedMarkData(mark).ranges.get(undefined);
        expect(range.xIndex(60, 75)).toEqual([0, 1]);
    });

    test.each([
        { start: 40, expected: [3, 3] },
        { start: 50, expected: [2, 3] },
        { start: 10, expected: undefined },
    ])(
        "indexes selected u32 intervals ending at $start",
        ({ start, expected }) => {
            const { collector, mark, scale } = createIndexedMark(new Map());
            mark.getType = () => "rect";
            mark.encoders.x2 = createXEncoder(scale, "end");
            // Draw order spans blocks. A zero-width interval at 50 belongs to bin two.
            collector.install({
                status: "ready",
                snapshot: snapshot(
                    [
                        {
                            key: null,
                            blocks: [
                                {
                                    length: 2,
                                    columns: {
                                        x: Uint32Array.of(20, 15),
                                        end: Uint32Array.of(25, 30),
                                    },
                                    selection: Uint32Array.of(1, 0),
                                },
                                {
                                    length: 1,
                                    columns: {
                                        x: Uint32Array.of(start),
                                        end: Uint32Array.of(start),
                                    },
                                },
                            ],
                        },
                    ],
                    1
                ),
            });
            const range = getPackedMarkData(mark).ranges.get(undefined);
            expect(range.xIndex?.(50, 60)).toEqual(expected);
        }
    );

    test("keeps the binned range for a clamped scale", () => {
        const { mark, scale } = createIndexedMark(
            new Map([[undefined, [{ x: 10 }, { x: 20 }]]])
        );
        Object.assign(scale, { clamp: () => true });
        const range = getPackedMarkData(mark).ranges.get(undefined);
        expect(range.xIndex(30, 40)).toEqual([0, 2]);
    });

    test("rebuilds packed x indexes when encoder identity changes", () => {
        const data = [{ x: 10 }, { x: 20 }];
        const fixture = createIndexedMark(new Map([[undefined, data]]));
        const first = getPackedMarkData(fixture.mark);

        fixture.mark.encoders.x = createXEncoder(fixture.scale);
        const second = getPackedMarkData(fixture.mark);

        expect(second).not.toBe(first);
        expect(second.ranges.get(undefined)?.xIndex).toBeDefined();
    });

    test("rebuilds packed x indexes when the index domain changes", () => {
        const data = [{ x: 10 }, { x: 20 }];
        const fixture = createIndexedMark(new Map([[undefined, data]]));
        const first = getPackedMarkData(fixture.mark);

        fixture.scaleResolution.zoomExtent = [0, 200];
        const second = getPackedMarkData(fixture.mark);

        expect(second).not.toBe(first);
        expect(second.data.publication).toBe(first.data.publication);
        expect(second.xIndexSpec.indexDomain).toEqual([0, 200]);
        expect(getPackedMarkData(fixture.mark)).toBe(second);
    });

    test("resolves x-index state only when the encoder enables indexing", () => {
        const data = [{ x: 10 }, { x: 20 }];
        const fixture = createIndexedMark(new Map([[undefined, data]]));
        fixture.mark.getType = () => "text";
        fixture.mark.encoders.x.channelDef.buildIndex = false;
        fixture.mark.unitView.getEncodingScaleResolution = vi.fn(
            () => fixture.scaleResolution
        );

        const first = getPackedMarkData(fixture.mark);
        expect(first.data.length).toBe(data.length);
        expect(first.xIndexSpec).toBeUndefined();
        expect(getPackedMarkData(fixture.mark)).toBe(first);

        fixture.collector.install({
            status: "ready",
            snapshot: snapshot(fixture.collector.snapshot.facets, 1),
        });
        const refreshed = getPackedMarkData(fixture.mark);
        expect(refreshed).not.toBe(first);
        expect(
            fixture.mark.unitView.getEncodingScaleResolution
        ).not.toHaveBeenCalled();

        fixture.mark.encoders.x = createXEncoder(fixture.scale);
        const indexed = getPackedMarkData(fixture.mark);
        expect(indexed).not.toBe(refreshed);
        expect(indexed.ranges.get(undefined)?.xIndex).toBeDefined();
    });

    test("builds a point index when an initially invalid extent becomes valid", () => {
        const data = [{ x: 10 }, { x: 20 }];
        const fixture = createIndexedMark(new Map([[undefined, data]]));
        fixture.scaleResolution.zoomExtent = [0, 0];
        expect(getPackedMarkData(fixture.mark).xIndexSpec).toBeUndefined();

        fixture.scaleResolution.zoomExtent = [0, 100];
        expect(
            getPackedMarkData(fixture.mark).ranges.get(undefined)?.xIndex
        ).toBeDefined();
    });

    test("packs complete topology independently of active occurrences", () => {
        const firstFacet = ["first"];
        const hiddenFacet = ["hidden"];
        const lastFacet = ["last"];
        const fixture = createIndexedMark(
            new Map([
                [undefined, []],
                [firstFacet, [{ x: 1 }]],
                [lastFacet, [{ x: 2 }, { x: 3 }]],
            ])
        );
        const source = new PlacementSource();
        source.replaceTopology(
            [firstFacet, hiddenFacet, lastFacet],
            new Float32Array(12)
        );

        const packed = getPackedMarkData(fixture.mark, source);
        expect(packed.data.length).toBe(3);
        expect(
            getPackedMarkRange({ placement: { source, index: 1 } }, packed)
        ).toEqual({
            firstInstance: 1,
            instanceCount: 0,
        });
        expect(getPackedMarkRange({ facetId: ["last"] }, packed)).toMatchObject(
            {
                firstInstance: 1,
                instanceCount: 2,
            }
        );
        expect(getPackedMarkData(fixture.mark, source)).toBe(packed);
        source.replaceTopology([lastFacet, firstFacet], new Float32Array(8));
        const reordered = getPackedMarkData(fixture.mark, source);
        expect(reordered.data.publication).not.toBe(packed.data.publication);
        expect(reordered.ranges.get(firstFacet).firstInstance).toBe(2);
    });

    test("packs a ready unfaceted publication across placement topology", () => {
        const fixture = createIndexedMark(new Map());
        const source = new PlacementSource();
        source.replaceTopology([["first"], undefined], new Float32Array(8));
        fixture.collector.install({ status: "pending" });
        expect(getPackedMarkData(fixture.mark, source).data.length).toBe(0);

        fixture.collector.install({
            status: "ready",
            snapshot: snapshot(
                [{ key: null, blocks: [packRows([{ x: 1 }, { x: 2 }])] }],
                1
            ),
        });
        const packed = getPackedMarkData(fixture.mark, source);
        expect(
            getPackedMarkRange({ placement: { source, index: 0 } }, packed)
        ).toMatchObject({ firstInstance: 0, instanceCount: 2 });
        expect(
            getPackedMarkRange({ placement: { source, index: 1 } }, packed)
        ).toMatchObject({ firstInstance: 0, instanceCount: 2 });
    });
});

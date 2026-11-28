import { afterEach, expect, test, vi } from "vitest";
import Collector from "../collector.js";
import { isDataReady } from "../dataReadiness.js";
import { processData } from "../flowTestUtils.js";
import { registerLazyDataSource } from "../sources/dataSourceFactory.js";
import MockLazySource from "../sources/lazy/mockLazySource.js";
import SingleAxisLazySource from "../sources/lazy/singleAxisLazySource.js";
import { createHeadlessEngine } from "../../view/testUtils.js";
import ViewParamRuntime from "../../paramRuntime/viewParamRuntime.js";
import CoordinateLookupTransform from "./coordinateLookup.js";

/** @type {(() => void)[]} */
const unregisters = [];

test.each([true, false])(
    "synchronous side publication processes the primary with batch boundary %s",
    (withBoundary) => {
        const view = { getScaleResolution: () => resolution };
        const resolution = { getDomain: () => [0, 1], getScale: () => ({}) };
        const source = new TestLazySource(view);
        source.requestDataForDomain = () =>
            source.publish([{ pos: 0, score: 8 }]);
        const foreign = new Collector();
        source.addChild(foreign);
        const lookup = new CoordinateLookupTransform(
            {
                type: "coordinateLookup",
                from: {
                    data: { lazy: /** @type {any} */ ({ type: "mockLazy" }) },
                },
                key: "pos",
                values: ["score"],
            },
            foreign,
            source,
            /** @type {any} */ (view)
        );
        const output = new Collector();
        lookup.addChild(output);
        lookup.initializeOnce();
        lookup.reset();
        if (withBoundary) {
            lookup.beginBatch({ type: "file" });
        }
        lookup.handle({ pos: 0 });
        lookup.complete();
        expect(Array.from(output.getData())).toEqual([{ pos: 0, score: 8 }]);
        expect(isDataReady(output)).toBe(true);
        lookup.dispose();
    }
);

afterEach(() => {
    for (const unregister of unregisters.splice(0)) {
        unregister();
    }
});

test("omits primary rows outside loaded side-input coverage", () => {
    const domain = [0, 1];
    const scaleResolution = {
        getDomain: () => domain,
        getScale: () => ({}),
    };
    const view = {
        getScaleResolution: () => scaleResolution,
    };
    const source = new TestLazySource(view);
    const foreign = new Collector({ type: "collect" });
    source.addChild(foreign);
    source.publish([{ pos: 0, score: 0.2 }]);

    const lookup = new CoordinateLookupTransform(
        {
            type: "coordinateLookup",
            from: { data: { lazy: /** @type {any} */ ({ type: "mockLazy" }) } },
            key: "pos",
            values: ["score"],
        },
        foreign,
        source,
        /** @type {any} */ (view)
    );

    expect(processData(lookup, [{ pos: 0 }, { pos: 1 }, { pos: 2 }])).toEqual([
        { pos: 0, score: 0.2 },
        { pos: 1, score: null },
    ]);
});

test("locates a missing primary coordinate before the coverage filter", () => {
    const params = {
        type: /** @type {const} */ ("coordinateLookup"),
        from: { data: { lazy: /** @type {any} */ ({ type: "mockLazy" }) } },
        key: "pos",
        fields: "missing",
        values: ["score"],
    };
    const runtime = new ViewParamRuntime(undefined, undefined, undefined, {
        getSpecOrigin: (fragment) =>
            fragment === params ? "/transform/0" : undefined,
    });
    const resolution = { getDomain: () => [0, 1], getScale: () => ({}) };
    const view = {
        paramRuntime: runtime,
        getScaleResolution: () => resolution,
    };
    const source = new TestLazySource(view);
    const foreign = new Collector();
    source.addChild(foreign);
    source.publish([{ pos: 0, score: 0.2 }]);
    const lookup = new CoordinateLookupTransform(
        params,
        foreign,
        source,
        /** @type {any} */ (view)
    );

    try {
        expect(() => processData(lookup, [{ pos: 0 }])).toThrowError(
            expect.objectContaining({
                message: expect.stringContaining('Invalid field "missing"'),
                specLocation: { origin: "/transform/0", path: ["fields"] },
            })
        );
    } finally {
        lookup.dispose();
        source.dispose();
        runtime.dispose();
    }
});

test("joins flattened lazy sequence with a lazy coordinate side input", async () => {
    unregisters.push(
        registerLazyDataSource(
            (params) => /** @type {any} */ (params).type == "mockLazy",
            MockLazySource
        )
    );

    const { view, context } = await createHeadlessEngine({
        assembly: "hg38",
        data: {
            lazy: /** @type {any} */ ({
                type: "mockLazy",
                channel: "x",
                data: [{ chrom: "chr1", start: 100, sequence: "ACG" }],
            }),
        },
        transform: [
            {
                type: "flattenSequence",
                field: "sequence",
                as: ["rawPos", "base"],
            },
            { type: "formula", expr: "datum.start + datum.rawPos", as: "pos" },
            {
                type: "coordinateLookup",
                from: {
                    data: {
                        lazy: /** @type {any} */ ({
                            type: "mockLazy",
                            channel: "x",
                            data: [
                                { chrom: "chr1", start: 100, score: 0.2 },
                                { chrom: "chr1", start: 101, score: 0.8 },
                            ],
                        }),
                    },
                    // The side input need not already expose the lookup key.
                    transform: [
                        { type: "formula", expr: "datum.start", as: "pos" },
                    ],
                },
                key: ["chrom", "pos"],
                values: ["score"],
            },
        ],
        scales: {
            x: {
                domain: [
                    { chrom: "chr1", pos: 100 },
                    { chrom: "chr1", pos: 103 },
                ],
            },
            y: { domain: [0, 1] },
        },
        mark: "point",
        encoding: {
            x: { chrom: "chrom", pos: "pos", type: "locus" },
            y: { field: "score", type: "quantitative" },
        },
    });

    const dataSources = context.dataFlow.dataSources;
    const sequenceSource = /** @type {MockLazySource} */ (view.getDataSource());
    const signalSource = /** @type {MockLazySource} */ (
        dataSources.find((source) => source !== sequenceSource)
    );
    const domain = view.getScaleResolution("x").getDomain();

    sequenceSource.requestDataForDomain(domain);
    signalSource.requestDataForDomain(domain);

    await vi.waitFor(() => {
        expect([...view.getDataReadout().getData()]).toMatchObject([
            { pos: 100, base: "A", score: 0.2 },
            { pos: 101, base: "C", score: 0.8 },
            { pos: 102, base: "G", score: null },
        ]);
    });

    signalSource.params.data = [
        { chrom: "chr1", start: 100, score: 0.4 },
        { chrom: "chr1", start: 101, score: 0.6 },
    ];
    signalSource.requestDataForDomain(domain);

    await vi.waitFor(() => {
        expect([...view.getDataReadout().getData()]).toMatchObject([
            { pos: 100, base: "A", score: 0.4 },
            { pos: 101, base: "C", score: 0.6 },
            { pos: 102, base: "G", score: null },
        ]);
    });
});

test("uses fields for primary coordinates and replays eager data", async () => {
    unregisters.push(
        registerLazyDataSource(
            (params) => /** @type {any} */ (params).type == "mockLazy",
            MockLazySource
        )
    );

    const { view } = await createHeadlessEngine({
        assembly: "hg38",
        data: {
            values: [{ chromosome: "chr1", position: 100, base: "A" }],
        },
        transform: [
            {
                type: "coordinateLookup",
                from: {
                    data: {
                        lazy: /** @type {any} */ ({
                            type: "mockLazy",
                            channel: "x",
                            data: [{ chrom: "chr1", pos: 100, score: 0.5 }],
                        }),
                    },
                },
                key: ["chrom", "pos"],
                fields: ["chromosome", "position"],
                values: ["score"],
            },
        ],
        scales: {
            x: {
                domain: [
                    { chrom: "chr1", pos: 100 },
                    { chrom: "chr1", pos: 101 },
                ],
            },
            y: { domain: [0, 1] },
        },
        mark: "point",
        encoding: {
            x: { chrom: "chromosome", pos: "position", type: "locus" },
            y: { field: "score", type: "quantitative" },
        },
    });

    const signalSource = view.context.dataFlow.dataSources.find(
        (source) => source instanceof MockLazySource
    );
    signalSource.requestDataForDomain(view.getScaleResolution("x").getDomain());

    await vi.waitFor(() => {
        expect([...view.getDataReadout().getData()]).toMatchObject([
            {
                chromosome: "chr1",
                position: 100,
                base: "A",
                score: 0.5,
            },
        ]);
    });
});

test("requires a continuous field or chrom/pos fields", () => {
    const scaleResolution = {
        getDomain: () => [0, 1],
        getScale: () => ({}),
    };
    const view = {
        getScaleResolution: () => scaleResolution,
    };
    const source = new TestLazySource(view);

    expect(
        () =>
            new CoordinateLookupTransform(
                {
                    type: "coordinateLookup",
                    from: {
                        data: {
                            lazy: /** @type {any} */ ({ type: "mockLazy" }),
                        },
                    },
                    key: /** @type {any} */ (["chrom", "pos", "strand"]),
                    values: ["score"],
                },
                new Collector({ type: "collect" }),
                source,
                /** @type {any} */ (view)
            )
    ).toThrow(
        "Coordinate lookup requires one continuous field or chrom/pos fields."
    );
});

class TestLazySource extends SingleAxisLazySource {
    /** @param {any} view */
    constructor(view) {
        super(view, "x");
    }

    /** @param {number[]} _domain */
    onDomainChanged(_domain) {}

    /** @param {import("../flowNode.js").Datum[]} data */
    publish(data) {
        this.publishData([data]);
    }
}

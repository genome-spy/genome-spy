import { afterEach, expect, test, vi } from "vitest";
import { registerLazyDataSource } from "../sources/dataSourceFactory.js";
import MockLazySource from "../sources/lazy/mockLazySource.js";
import { createHeadlessEngine } from "../../view/testUtils.js";

/** @type {(() => void)[]} */
const unregisters = [];

afterEach(() => {
    for (const unregister of unregisters.splice(0)) {
        unregister();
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

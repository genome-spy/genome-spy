import ColumnarReadout from "../../columnarReadout.js";
import { formats } from "vega-loader";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { createDataflowDebugSnapshot } from "../../../debug/dataflowDebugSnapshot.js";
import ViewParamRuntime from "../../../paramRuntime/viewParamRuntime.js";
import {
    workerFixture,
    captureSource,
} from "../../columnar/tests/sourceFixtures.js";
import Gff3Source from "./gff3Source.js";
import TabixTsvSource from "./tabixTsvSource.js";
import VcfSource from "./vcfSource.js";
import { createHeadlessEngine } from "../../../genomeSpy/headlessBootstrap.js";

const fixtureDirectory = new URL(
    "../../../../testFixtures/tabix/",
    import.meta.url
);

/** @type {(Gff3Source | TabixTsvSource | VcfSource)[]} */
let sources = [];

beforeEach(() => {
    // Serve real BGZF/TBI bytes at the HTTP boundary. The readers and parsers
    // run unmocked, without requiring network access or HTSlib in the test run.
    const nativeFetch = globalThis.fetch;
    vi.stubGlobal(
        "fetch",
        async (
            /** @type {string} */ url,
            /** @type {RequestInit} */ init = {}
        ) => {
            if (url.startsWith("data:")) return nativeFetch(url, init);
            init.signal?.throwIfAborted();
            const name = new URL(url).pathname.slice(1);
            const bytes = readFileSync(new URL(name, fixtureDirectory));
            const range = new Headers(init.headers).get("range");
            if (!range) {
                return new Response(Uint8Array.from(bytes));
            }

            const [start, last] = range
                .slice("bytes=".length)
                .split("-")
                .map(Number);
            const end = Math.min(last + 1, bytes.length);
            return new Response(Uint8Array.from(bytes.subarray(start, end)), {
                status: 206,
                headers: {
                    "content-range": `bytes ${start}-${end - 1}/${bytes.length}`,
                },
            });
        }
    );
    vi.stubGlobal("window", { setTimeout, clearTimeout });
});

afterEach(() => {
    for (const source of sources) source.dispose();
    sources = [];
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

/**
 * @param {typeof Gff3Source | typeof TabixTsvSource | typeof VcfSource} Source
 * @param {import("../../../spec/data.js").Gff3Data | import("../../../spec/data.js").TabixTsvData | import("../../../spec/data.js").VcfData} params
 * @param {string} [chromosome]
 */
function createSource(Source, params, chromosome = "chr1") {
    /** @type {any} */
    let scaleResolution;
    const paramRuntime = new ViewParamRuntime(
        () => undefined,
        () => scaleResolution
    );
    const setWindowSize = paramRuntime.allocateSetter("windowSize", 1);
    const setPrefix = paramRuntime.allocateSetter(
        "prefix",
        /** @type {boolean | string} */ (false)
    );
    const scale = /** @type {any} */ (
        /** @returns {undefined} */ () => undefined
    );
    scale.type = "locus";
    scale.genome = () => ({
        totalSize: 10000,
        continuousToDiscreteChromosomeIntervals: (
            /** @type {number[]} */ interval
        ) => [
            { chrom: chromosome, startPos: interval[0], endPos: interval[1] },
        ],
    });
    scaleResolution = {
        addEventListener: /** @returns {undefined} */ () => undefined,
        getAxisLength: () => 100,
        getDomain: () => [100, 101],
        getScale: () => scale,
    };

    /** @type {{status: string, detail?: string}[]} */
    const statuses = [];
    const view = {
        setSourceMetadata: vi.fn(),
        paramRuntime,
        getBaseUrl: () => "https://tabix.test/",
        getScaleResolution: () => scaleResolution,
        isVisible: () => true,
        context: {
            addBroadcastListener: /** @returns {undefined} */ () => undefined,
            dataFlow: {
                loadingStatusRegistry: {
                    setSource: (
                        /** @type {any} */ _view,
                        /** @type {string} */ status,
                        /** @type {string | undefined} */ detail
                    ) => statuses.push({ status, detail }),
                },
            },
        },
    };
    const source = new Source(
        { windowSize: 1, ...params, debounce: 0 },
        /** @type {any} */ (view)
    );
    sources.push(source);
    const publications = captureSource(source);
    const rows = () => {
        const publication = publications.at(-1);
        if (publication?.status !== "ready")
            throw new Error("Expected a ready Tabix publication.");
        return publication.files.flatMap((file) => {
            if (!("chunks" in file))
                throw new Error("Expected Tabix row chunks.");
            return file.chunks.flat();
        });
    };

    return {
        source,
        rows,
        setSourceMetadata: view.setSourceMetadata,
        paramRuntime,
        setPrefix,
        setWindowSize,
        setChromosome: (/** @type {string} */ name) => {
            chromosome = name;
        },
        statuses,
    };
}

it("replays a facet-local window across lazy files and replacement intervals", async () => {
    const { view, context } = await createHeadlessEngine({
        name: "intervals",
        baseUrl: "https://tabix.test/",
        data: {
            lazy: {
                type: "tabix",
                metadataParam: "stats",
                // Query aliases serve the fixture as distinct physical files.
                url: {
                    template: "intervals.tsv.gz?part={part}",
                    values: [1, 2],
                    field: "part",
                },
                indexUrl: "intervals.tsv.gz.tbi",
                windowSize: 1,
                debounce: 0,
            },
        },
        transform: [
            {
                type: "coordinateLookup",
                from: {
                    data: { lazy: { type: "tabix", url: "intervals.tsv.gz" } },
                },
                key: "start",
                values: ["value"],
                as: ["label"],
            },
            { type: "collect", groupby: ["value"] },
            { type: "window", ops: ["row_number"], as: ["rank"] },
        ],
        mark: "point",
        encoding: {
            x: {
                field: "start",
                type: "locus",
                axis: null,
                scale: {
                    assembly: { contigs: [{ name: "1", size: 10000 }] },
                    domain: [100, 101],
                },
            },
        },
    });
    onTestFinished(() => view.disposeSubtree());
    const unit = view
        .getDescendants()
        .find((child) => child.name === "intervals");
    const source = /** @type {TabixTsvSource} */ (unit.getDataSource());
    const side = context.dataFlow.dataSources
        .filter((input) => input instanceof TabixTsvSource)
        .find((input) => input !== source);
    const readout = unit.getDataReadout();
    const rows = () => Array.from(readout.getData());

    await source.requestWindow([100, 101]);
    expect(source.resultError).toBeUndefined();
    // A wider lookup window shares the view but cannot overwrite its statistics.
    await side.requestWindow([100, 202]);
    expect(source.paramRuntime.getValue("stats")).toEqual({
        rowCount: 2,
        fileCount: 2,
        windowSpan: 1,
        loadedDomain: [100, 101],
    });
    expect(rows()).toMatchObject([
        { part: 1, rank: 1, label: "alpha" },
        { part: 2, rank: 2 },
    ]);

    await source.requestWindow([200, 201]);
    expect(rows()).toEqual([]);
    expect(source.paramRuntime.getValue("stats")).toMatchObject({
        rowCount: 0,
        fileCount: 2,
    });
    expect(source.isDataReadyForDomain({ x: [200, 201] })).toBe(true);

    await source.requestWindow([100, 101]);
    expect(rows()).toMatchObject([
        { part: 1, rank: 1 },
        { part: 2, rank: 2 },
    ]);
});

it.each([
    {
        label: "default",
        prefix: undefined,
        chromosome: "1",
        raw: "1",
        id: "snp",
    },
    {
        label: "disabled",
        prefix: false,
        chromosome: "chr1",
        raw: "chr1",
        id: "prefixed",
    },
    { label: "empty", prefix: "", chromosome: "1", raw: "1", id: "snp" },
    { label: "chr", prefix: true, chromosome: "chr1", raw: "1", id: "snp" },
    {
        label: "custom",
        prefix: "scaffold_",
        chromosome: "scaffold_1",
        raw: "1",
        id: "snp",
    },
    {
        label: "already prefixed",
        prefix: true,
        chromosome: "chrchr1",
        raw: "chr1",
        id: "prefixed",
    },
])(
    "loads real VCF with $label prefixing and preserves record names",
    async ({ prefix, chromosome, raw, id }) => {
        const { source, rows, statuses } = createSource(
            VcfSource,
            {
                type: "vcf",
                url: "variants.vcf.gz",
                addChrPrefix: prefix,
            },
            chromosome
        );

        await source.requestWindow([100, 101]);

        expect(statuses.at(-1)).toEqual({
            status: "complete",
            detail: undefined,
        });
        expect(rows()).toMatchObject([
            {
                CHROM: raw,
                POS: 101,
                ID: [id],
                SAMPLES: { TUMOR: { GT: ["0/1"] } },
            },
        ]);
    }
);

it("preserves VCF overlap and half-open query boundaries", async () => {
    const { source, rows, statuses } = createSource(VcfSource, {
        type: "vcf",
        url: "variants.vcf.gz",
        addChrPrefix: true,
    });
    const ids = () => rows().map((datum) => datum.ID[0]);

    await source.requestWindow([101, 104]);
    expect(ids()).toEqual([]);
    await source.requestWindow([106, 107]);
    expect(ids()).toEqual(["del"]);
    await source.requestWindow([120, 130]);
    expect(ids()).toEqual(["sv"]);
    await source.requestWindow([130, 131]);
    expect(ids()).toEqual([]);
    expect(statuses.at(-1).status).toBe("complete");
});

/**
 * @param {import("../../../spec/transform.js").TransformParams[]} transform
 * @param {"main" | "worker"} execution
 */
async function loadVcfWindow(transform, execution) {
    const { Variant } = await import("@gmod/vcf");
    const parseSamples = vi.spyOn(Variant.prototype, "SAMPLES");
    onTestFinished(() => parseSamples.mockRestore());
    const factory =
        execution === "worker" ? workerFixture().factory : undefined;
    const { view, context } = await createHeadlessEngine(
        {
            execution,
            params: [{ name: "column", value: "POS" }],
            assembly: "hg38",
            baseUrl: "https://tabix.test/",
            data: {
                lazy: {
                    type: "vcf",
                    metadataParam: "stats",
                    url: "variants.vcf.gz",
                    addChrPrefix: true,
                },
            },
            transform,
            mark: "point",
            encoding: {
                x: {
                    field: "POS",
                    type: "locus",
                    scale: { domain: [100, 101] },
                },
            },
        },
        { contextOptions: { dataflowWorkerFactory: factory } }
    );
    onTestFinished(() => view.disposeSubtree());

    const source = /** @type {VcfSource} */ (view.getDataSource());
    await source.requestWindow([100, 101]);
    const readout = view.getDataReadout();
    await vi.waitFor(() => expect(readout.isPublicationReady()).toBe(true));
    const rows = Array.from(readout.getData());
    return { view, context, source, parseSamples, rows };
}

it.each([false, true])(
    "materializes VCF samples only when a Project requires them (%s)",
    async (withSamples) => {
        const fields = ["CHROM", "POS", "ID"];
        if (withSamples) fields.push("SAMPLES.TUMOR.GT");
        const { view, context, source, parseSamples, rows } =
            await loadVcfWindow(
                [
                    {
                        type: "project",
                        fields,
                        ...(withSamples && {
                            as: ["CHROM", "POS", "ID", "gt"],
                        }),
                    },
                ],
                "main"
            );
        let id = 0;
        const snapshot = createDataflowDebugSnapshot(context.dataFlow, {
            rootView: view,
            getDebugId: () => String(++id),
            includeValues: false,
        });
        const sourceNode = snapshot.nodes.find(
            (node) => node.id === snapshot.sourceIds[0]
        );
        expect(sourceNode.fields.available).toContain("SAMPLES");
        expect(sourceNode.fields.loaded.includes("SAMPLES")).toBe(withSamples);
        expect(sourceNode.fields.complete).toBe(true);
        expect(parseSamples).toHaveBeenCalledTimes(withSamples ? 1 : 0);
        const stats = source.paramRuntime.getValue("stats");
        expect(stats).toEqual({
            rowCount: 1,
            fileCount: 1,
            windowSpan: 1,
            loadedDomain: [100, 101],
            sampleCounts: [1],
        });
        expect(Object.isFrozen(stats.sampleCounts)).toBe(true);
        expect(rows[0]).toMatchObject({
            POS: 101,
            ...(withSamples && { gt: ["0/1"] }),
        });
    }
);

it.each([
    ["datum.POS > 0", 0],
    ['datum.SAMPLES.TUMOR.GT[0] === "0/1"', 1],
    ["datum[column] != null", 1],
])(
    "decodes VCF samples as needed for a worker filter on %s",
    async (expr, calls) => {
        const { parseSamples, rows } = await loadVcfWindow(
            [
                { type: "filter", expr },
                { type: "aggregate", groupby: ["POS"] },
            ],
            "worker"
        );
        expect(rows).toMatchObject([{ POS: 101, count: 1 }]);
        expect(parseSamples).toHaveBeenCalledTimes(calls);
    }
);

it("bounds a dynamic VCF read at an earlier Project", async () => {
    // Start with a filter to exercise planning after binding.
    const { parseSamples, rows } = await loadVcfWindow(
        [
            { type: "filter", expr: "datum.POS > 0" },
            { type: "project", fields: ["POS"] },
            { type: "filter", expr: "datum[column] > 0" },
        ],
        "main"
    );
    expect(rows).toMatchObject([{ POS: 101 }]);
    expect(parseSamples).not.toHaveBeenCalled();
});

it("rejects VCF descriptor fields that collide with projected-out samples", async () => {
    const { source, statuses } = createSource(VcfSource, {
        type: "vcf",
        url: {
            template: "{SAMPLES}.vcf.gz",
            values: ["variants"],
            field: "SAMPLES",
        },
        addChrPrefix: true,
    });
    source.requestedFields = ["POS"];
    const logError = vi.spyOn(console, "error").mockImplementation(() => {});

    await source.requestWindow([100, 101]);

    expect(statuses.at(-1)).toEqual({
        status: "error",
        detail: expect.stringContaining(
            'Descriptor field "SAMPLES" conflicts with loaded datum.'
        ),
    });
    expect(logError).toHaveBeenCalledOnce();
});

it("preserves GFF3 hierarchy and original feature chromosome names", async () => {
    const { source, rows, statuses, setSourceMetadata } = createSource(
        Gff3Source,
        {
            metadataParam: "stats",
            type: "gff3",
            url: "genes.gff3.gz",
            addChrPrefix: true,
        }
    );

    await source.requestWindow([100, 120]);
    expect(setSourceMetadata).toHaveBeenCalledWith({
        rowCount: 1,
        fileCount: 1,
        featureLineCount: 3,
        windowSpan: 20,
        loadedDomain: [100, 120],
    });

    expect(statuses.at(-1).status).toBe("complete");
    expect(rows()).toMatchObject([
        [
            {
                seq_id: "1",
                type: "gene",
                start: 101,
                end: 120,
                child_features: [
                    [
                        {
                            seq_id: "1",
                            type: "mRNA",
                            child_features: [[{ seq_id: "1", type: "exon" }]],
                        },
                    ],
                ],
            },
        ],
    ]);
});

it("keeps prefix maps separate for files with different reference names", async () => {
    const { source, rows, setChromosome, statuses } = createSource(
        TabixTsvSource,
        {
            type: "tabix",
            url: ["intervals.tsv.gz", "prefixed.tsv.gz"],
            addChrPrefix: true,
        }
    );

    await source.requestWindow([100, 101]);
    expect(rows()).toEqual([
        { chrom: "1", start: 100, end: 110, value: "alpha" },
    ]);
    setChromosome("chrchr1");
    await source.requestWindow([100, 101]);
    expect(rows()).toEqual([
        { chrom: "chr1", start: 100, end: 110, value: "beta" },
    ]);
    setChromosome("1");
    await source.requestWindow([100, 101]);
    expect(rows()).toEqual([]);
    expect(statuses.at(-1).status).toBe("complete");
    expect(source.isDataReadyForDomain({ x: [100, 101] })).toBe(true);
});

it("loads the current domain when a larger Tabix window makes it eligible", async () => {
    vi.useFakeTimers();
    const { source, rows, setWindowSize, paramRuntime } = createSource(
        TabixTsvSource,
        {
            type: "tabix",
            url: "intervals.tsv.gz",
            windowSize: { expr: "windowSize" },
        },
        "1"
    );
    source.onDomainChanged([99, 101]);
    await vi.runAllTimersAsync();
    expect(source.isDataReadyForDomain({ x: [99, 101] })).toBe(false);

    setWindowSize(2);
    await paramRuntime.whenPropagated();
    await vi.runAllTimersAsync();
    expect(rows()).toMatchObject([{ value: "alpha" }]);
    expect(source.isDataReadyForDomain({ x: [99, 101] })).toBe(true);
});

it("preserves mappings across reactive prefix changes and handle reuse", async () => {
    vi.useFakeTimers();
    const { source, rows, setPrefix, paramRuntime } = createSource(VcfSource, {
        type: "vcf",
        url: "variants.vcf.gz",
        addChrPrefix: /** @type {any} */ ({ expr: "prefix" }),
    });
    const chromosome = () => rows().map((datum) => datum.CHROM);

    await source.requestWindow([100, 101]);
    expect(chromosome()).toEqual(["chr1"]);
    // Literal "true"/"false" prefixes must not share handles with booleans.
    for (const [
        prefix,
        expected,
    ] of /** @type {[boolean | string, string[]][]} */ ([
        [true, ["1"]],
        ["true", []],
        ["chr", ["1"]],
        [false, ["chr1"]],
        ["false", []],
        [false, ["chr1"]],
    ])) {
        setPrefix(prefix);
        await paramRuntime.whenPropagated();
        await vi.runAllTimersAsync();
        expect(chromosome()).toEqual(expected);
    }
});

it.each(/** @type {const} */ (["tabix", "gff3", "vcf"]))(
    "reads %s in the owning worker",
    async (type) => {
        const { factory, sent, replies } = workerFixture();
        const { view } = await createHeadlessEngine(
            {
                assembly: "hg38",
                execution: "worker",
                baseUrl: "https://tabix.test/",
                data: {
                    lazy: {
                        type,
                        metadataParam: "stats",
                        addChrPrefix: true,
                        url:
                            type === "tabix"
                                ? {
                                      template: "intervals.tsv.gz?part={part}",
                                      values: [1, 2],
                                      field: "part",
                                  }
                                : type === "vcf"
                                  ? "variants.vcf.gz"
                                  : {
                                        template: "{part}.gff3.gz",
                                        values: ["genes"],
                                        field: "part",
                                    },
                        ...(type === "tabix" && {
                            indexUrl: "intervals.tsv.gz.tbi",
                        }),
                    },
                },
                ...(type === "gff3" && { transform: [{ type: "flatten" }] }),
                ...(type === "vcf" && {
                    transform: [
                        {
                            type: "project",
                            fields: ["POS", "SAMPLES.TUMOR.GT"],
                            as: ["POS", "gt"],
                        },
                    ],
                }),
                mark: "point",
                encoding: {
                    x: {
                        field: type === "vcf" ? "POS" : "start",
                        type: "locus",
                        scale: { domain: [100, 120] },
                    },
                },
            },
            { contextOptions: { dataflowWorkerFactory: factory } }
        );
        onTestFinished(() => view.disposeSubtree());
        const source = /** @type {TabixTsvSource} */ (view.getDataSource());
        await source.requestWindow([100, 120]);
        const readout = view.getDataReadout();
        await vi.waitFor(() => expect(readout.isPublicationReady()).toBe(true));
        expect(sent.some((m) => m.residentId !== undefined)).toBe(true);
        const rows = Array.from(readout.getData());
        const stats = source.paramRuntime.getValue("stats");
        if (type === "tabix") {
            expect(rows).toMatchObject([
                { part: 1, value: "alpha" },
                { part: 2, value: "alpha" },
            ]);
            const [{ table }] = replies.find((m) => m.outcome).outcome;
            expect(stats).toMatchObject({
                loadedDomain: [100, 120],
                fileCount: 2,
                rowCount: 2,
            });
            expect(table[0].metadata.loadedDomain).toEqual(stats.loadedDomain);
            expect(table[0].blocks).toMatchObject([
                { file: { url: "https://tabix.test/intervals.tsv.gz?part=1" } },
                { file: { url: "https://tabix.test/intervals.tsv.gz?part=2" } },
            ]);
        } else if (type === "gff3") {
            expect(stats).toMatchObject({ featureLineCount: 3, rowCount: 1 });
            expect(rows).toMatchObject([
                {
                    type: "gene",
                    part: "genes",
                    child_features: [[{ type: "mRNA" }]],
                },
            ]);
        } else {
            expect(stats).toMatchObject({ sampleCounts: [1] });
            expect(rows[0]).toMatchObject({ POS: 101, gt: ["0/1"] });
        }
    }
);

it("clears a resident VCF when the URL list empties and discards a late read", async () => {
    // Delay the resident reply after the worker has already packed the rows.
    const held = /** @type {PromiseWithResolvers<() => void>} */ (
        Promise.withResolvers()
    );
    let hold = false;
    const { factory, sent } = workerFixture((reply, deliver) => {
        if (hold && reply.resident) held.resolve(deliver);
        else queueMicrotask(deliver);
    });
    const { view } = await createHeadlessEngine(
        {
            assembly: "hg38",
            execution: "worker",
            baseUrl: "https://tabix.test/",
            params: [{ name: "files", value: ["variants.vcf.gz"] }],
            data: {
                lazy: {
                    type: "vcf",
                    metadataParam: "stats",
                    url: { expr: "files" },
                    addChrPrefix: true,
                    windowSize: 20,
                    debounce: 0,
                },
            },
            mark: "point",
            encoding: {
                x: {
                    field: "POS",
                    type: "locus",
                    scale: { domain: [100, 110] },
                },
            },
        },
        { contextOptions: { dataflowWorkerFactory: factory } }
    );
    onTestFinished(() => view.disposeSubtree());
    const source = /** @type {VcfSource} */ (view.getDataSource());
    const readout = view.getDataReadout();
    await source.requestWindow([100, 120]);
    await vi.waitFor(() => expect(readout.getItemCount()).toBeGreaterThan(0));
    expect(source.paramRuntime.getValue("stats")).toMatchObject({
        sampleCounts: [1],
    });

    hold = true;
    const pending = source.requestWindow([100, 110]);
    const release = await held.promise;
    const reads = sent.filter((m) => m.type === "read").length;
    view.paramRuntime.setValue("files", []);
    await vi.waitFor(() => {
        expect(readout.isPublicationReady()).toBe(true);
        expect(readout.getItemCount()).toBe(0);
    });
    const revision = readout.dataRevision;
    release();
    await pending;

    expect(readout.dataRevision).toBe(revision);
    expect(source.isViewportReady()).toBe(true);
    expect(sent.filter((m) => m.type === "read")).toHaveLength(reads);
    expect(source.paramRuntime.getValue("stats")).toEqual({
        rowCount: 0,
        fileCount: 0,
        sampleCounts: [],
        windowSpan: 20,
        loadedDomain: [100, 120],
    });
});

it.each(/** @type {const} */ (["main", "worker"]))(
    "validates empty Tabix TSV windows on %s",
    async (execution) => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const { view } = await createHeadlessEngine(
            {
                assembly: "hg38",
                execution,
                baseUrl: "https://tabix.test/",
                data: {
                    lazy: {
                        type: "tabix",
                        addChrPrefix: true,
                        url: {
                            template: "intervals.tsv.gz?part={part}",
                            values: [1],
                            field: "part",
                        },
                        indexUrl: "intervals.tsv.gz.tbi",
                        parse: { extra: "number" },
                    },
                },
                mark: "point",
                encoding: {
                    x: {
                        field: "start",
                        type: "locus",
                        scale: { domain: [900, 910] },
                    },
                    retain: ["part", "value", "extra", "typo"].map((field) => ({
                        field,
                    })),
                },
            },
            {
                contextOptions: {
                    dataflowWorkerFactory: workerFixture().factory,
                    reportError: vi.fn(),
                },
            }
        );
        onTestFinished(() => view.disposeSubtree());
        const source = /** @type {TabixTsvSource} */ (view.getDataSource());
        await source.requestWindow([900, 910]);
        const readout = /** @type {ColumnarReadout} */ (view.getDataReadout());
        await vi.waitFor(() =>
            expect(readout.failure?.error).toMatchObject({
                message: expect.stringMatching(/Invalid field "typo".*value/),
            })
        );
    }
);

it("keeps an overridden TSV parser on the host before worker transforms", async () => {
    const original = formats("tsv");
    const parser = vi.fn(original);
    formats("tsv", parser);
    onTestFinished(() => {
        formats("tsv", original);
    });
    const { factory, sent } = workerFixture();
    const { view } = await createHeadlessEngine(
        {
            assembly: "hg38",
            execution: "worker",
            baseUrl: "https://tabix.test/",
            data: {
                lazy: {
                    type: "tabix",
                    url: "intervals.tsv.gz",
                    addChrPrefix: true,
                },
            },
            transform: [{ type: "aggregate" }],
            mark: "point",
            encoding: {
                x: {
                    field: "count",
                    type: "locus",
                    scale: { domain: [100, 101] },
                },
            },
        },
        { contextOptions: { dataflowWorkerFactory: factory } }
    );
    onTestFinished(() => view.disposeSubtree());
    await /** @type {TabixTsvSource} */ (view.getDataSource()).requestWindow([
        100, 101,
    ]);
    await vi.waitFor(() =>
        expect(view.getDataReadout().isPublicationReady()).toBe(true)
    );
    expect(parser).toHaveBeenCalled();
    expect(sent.some((m) => m.table)).toBe(true);
    expect(sent.some((m) => m.type === "open")).toBe(false);
});

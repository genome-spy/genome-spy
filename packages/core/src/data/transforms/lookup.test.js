import { afterEach, expect, test, vi } from "vitest";
import { isSubtreeLazyReady } from "../../view/dataReadiness.js";
import { createHeadlessEngine } from "../../view/testUtils.js";

afterEach(() => {
    vi.unstubAllGlobals();
});

test("reloads primary data after a lookup URL parameter changes", async () => {
    vi.stubGlobal(
        "fetch",
        vi.fn(async (url) => {
            if (url == "first.csv") {
                return new Response("codon,aminoAcid\nATG,M\n");
            } else if (url == "second.csv") {
                return new Response("codon,aminoAcid\nATG,Start\n");
            }
            throw new Error(`Unexpected URL: ${url}`);
        })
    );

    const { view } = await createHeadlessEngine({
        params: [{ name: "tableUrl", value: "first.csv" }],
        data: { values: [{ codon: "ATG" }] },
        transform: [
            {
                type: "lookup",
                from: {
                    url: { expr: "tableUrl" },
                    format: { type: "csv" },
                },
                key: "codon",
                fields: ["codon"],
                values: ["aminoAcid"],
            },
        ],
        mark: "point",
        encoding: {
            x: { field: "codon", type: "nominal" },
            y: { field: "aminoAcid", type: "nominal" },
        },
    });

    view.paramRuntime.setValue("tableUrl", "second.csv");

    await vi.waitFor(() => {
        expect([...view.getDataReadout().getData()]).toMatchObject([
            { codon: "ATG", aminoAcid: "Start" },
        ]);
    });
});

test("loads an inline lookup table without a separate view", async () => {
    const { view, context } = await createHeadlessEngine({
        data: { values: [{ codon: "ATG" }, { codon: "TGG" }] },
        transform: [
            {
                type: "lookup",
                from: {
                    values: [
                        { codon: "ATG", aminoAcid: "M" },
                        { codon: "TGG", aminoAcid: "W" },
                    ],
                },
                key: "codon",
                fields: ["codon"],
                values: ["aminoAcid"],
            },
        ],
        mark: "point",
        encoding: {
            x: { field: "codon", type: "nominal" },
            y: { field: "aminoAcid", type: "nominal" },
        },
    });

    expect([...view.getDataReadout().getData()]).toMatchObject([
        { codon: "ATG", aminoAcid: "M" },
        { codon: "TGG", aminoAcid: "W" },
    ]);
    expect(context.dataFlow.dataSources).toHaveLength(2);

    view.disposeSubtree();
    expect(context.dataFlow.dataSources).toHaveLength(0);
    expect(Array.from(context.columnarBinding.debugNodes())).toEqual([]);
});

test("loads a CSV lookup table through the regular data source", async () => {
    vi.stubGlobal(
        "fetch",
        vi
            .fn()
            .mockResolvedValue(new Response("codon,aminoAcid\nATG,M\nTGG,W\n"))
    );

    const { view } = await createHeadlessEngine({
        data: { values: [{ codon: "ATG" }, { codon: "TGG" }] },
        transform: [
            {
                type: "lookup",
                from: {
                    url: "data/genetic-code.csv",
                    format: { type: "csv" },
                },
                key: "codon",
                fields: ["codon"],
                values: ["aminoAcid"],
            },
        ],
        mark: "point",
        encoding: {
            x: { field: "codon", type: "nominal" },
            y: { field: "aminoAcid", type: "nominal" },
        },
    });

    expect([...view.getDataReadout().getData()]).toMatchObject([
        { codon: "ATG", aminoAcid: "M" },
        { codon: "TGG", aminoAcid: "W" },
    ]);
});

test("matches breakends by sample after sorting two VCFs with reused IDs", async () => {
    const header = `##fileformat=VCFv4.3
##INFO=<ID=SVTYPE,Number=1,Type=String,Description="Type">
##INFO=<ID=MATE_ID,Number=1,Type=String,Description="Mate identifier">
#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO`;
    const first =
        header +
        "\nchr1\t101\tbnd1\tN\tN]chr2:202]\t60\tPASS\tSVTYPE=BND;MATE_ID=bnd2" +
        "\nchr2\t202\tbnd2\tN\tN]chr1:101]\t60\tPASS\tSVTYPE=BND;MATE_ID=bnd1\n";
    const second =
        header +
        "\nchr3\t151\tbnd1\tN\tN]chr4:252]\t60\tPASS\tSVTYPE=BND;MATE_ID=bnd2" +
        "\nchr4\t252\tbnd2\tN\tN]chr3:151]\t60\tPASS\tSVTYPE=BND;MATE_ID=bnd1\n";
    const fetchMock = vi.fn(async (url) => {
        if (url == "first.vcf") {
            return new Response(first);
        } else if (url == "second.vcf") {
            return new Response(second);
        }
        throw new Error(`Unexpected URL: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const { view, context } = await createHeadlessEngine({
        data: {
            url: {
                template: "{sample}.vcf",
                values: ["first", "second"],
                field: "sample",
            },
            format: { type: "vcf" },
        },
        transform: [
            { type: "collect", sort: { field: "POS" } },
            {
                type: "lookup",
                from: { source: "input" },
                key: ["sample", "ID[0]"],
                fields: ["sample", "INFO.MATE_ID[0]"],
                values: ["CHROM", "POS"],
                as: ["mateChrom", "matePos"],
            },
        ],
        mark: "point",
        encoding: {
            x: { field: "CHROM", type: "nominal" },
            y: { field: "matePos", type: "quantitative" },
        },
    });

    expect([...view.getDataReadout().getData()]).toMatchObject([
        { CHROM: "chr1", mateChrom: "chr2", matePos: 202 },
        { CHROM: "chr3", mateChrom: "chr4", matePos: 252 },
        { CHROM: "chr2", mateChrom: "chr1", matePos: 101 },
        { CHROM: "chr4", mateChrom: "chr3", matePos: 151 },
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(context.dataFlow.dataSources).toHaveLength(1);
});

test("looks up chromosome metadata from the whole axis assembly", async () => {
    const { view } = await createHeadlessEngine({
        assembly: "hg38",
        data: {
            values: [
                { chrom: "chr1", pos: 100, score: 1 },
                { chrom: "chr2", pos: 200, score: 2 },
            ],
        },
        transform: [
            {
                type: "lookup",
                from: { lazy: { type: "axisGenome", channel: "x" } },
                key: "name",
                fields: "chrom",
                values: ["odd"],
            },
        ],
        // The viewport excludes chr2, but the lookup table covers the assembly.
        scales: { x: { domain: [{ chrom: "chr1" }, { chrom: "chr1" }] } },
        mark: "point",
        encoding: {
            x: { chrom: "chrom", pos: "pos", type: "locus" },
            y: { field: "score", type: "quantitative" },
            color: { field: "odd", type: "nominal" },
        },
    });

    expect([...view.getDataReadout().getData()]).toMatchObject([
        { chrom: "chr1", odd: true },
        { chrom: "chr2", odd: false },
    ]);
    expect(isSubtreeLazyReady(view, { y: [0, 3] })).toBe(true);
});

test("rejects viewport-dependent lookup tables", async () => {
    await expect(
        createHeadlessEngine({
            data: { values: [{ codon: "ATG" }] },
            transform: [
                {
                    type: "lookup",
                    // @ts-expect-error Runtime also rejects this authored spec.
                    from: { lazy: { type: "axisTicks", channel: "x" } },
                    key: "name",
                    fields: ["codon"],
                    values: ["name"],
                },
            ],
            mark: "point",
            encoding: {
                x: { field: "codon", type: "nominal" },
                y: { field: "name", type: "nominal" },
            },
        })
    ).rejects.toThrow(/Lookup tables cannot use lazy data sources/);
});

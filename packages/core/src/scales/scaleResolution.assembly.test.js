// @ts-nocheck

import { describe, expect, test } from "vitest";

import GenomeStore from "../genome/genomeStore.js";
import { createHeadlessEngine } from "../genomeSpy/headlessBootstrap.js";
import { createTestViewContext } from "../view/testUtils.js";
import { getRequiredScaleResolution } from "./scaleResolutionTestUtils.js";

describe("Scale resolution genome assembly", () => {
    test("size expressions use each view's locus assembly at startup and on insertion", async () => {
        const genomeStore = new GenomeStore(".");

        /** @type {import("../spec/view.js").UnitSpec} */
        const spec = {
            height: { expr: "span(domain('x'))" },
            data: {
                values: [{ chrom: "chrA", pos: 1 }],
            },
            scales: {
                x: {
                    type: "locus",
                    assembly: {
                        contigs: [
                            { name: "chrA", size: 5 },
                            { name: "chrB", size: 7 },
                        ],
                    },
                },
            },
            mark: "point",
            encoding: {
                x: {
                    chrom: "chrom",
                    pos: "pos",
                    type: "locus",
                },
            },
        };

        const { view } = await createHeadlessEngine(
            { hconcat: [spec] },
            { contextOptions: { genomeStore } }
        );

        const other = structuredClone(spec);
        other.scales.x.assembly.contigs[0].size = 20;
        const inserted = await view.addChildSpec(other);

        expect(view.children[0].getSize().height.px).toBe(12);
        expect(inserted.getSize().height.px).toBe(27);
    });

    test("view-level locus type and assembly are compatible with locus members", async () => {
        const genomeStore = new GenomeStore(".");

        /** @type {import("../spec/view.js").LayerSpec} */
        const spec = {
            scales: {
                x: {
                    type: "locus",
                    assembly: {
                        contigs: [{ name: "chrCustom", size: 9 }],
                    },
                },
            },
            layer: [
                {
                    data: { values: [{ chrom: "chrCustom", pos: 3 }] },
                    mark: "point",
                    encoding: {
                        x: {
                            chrom: "chrom",
                            pos: "pos",
                            type: "locus",
                        },
                    },
                },
            ],
        };

        const { view } = await createHeadlessEngine(spec, {
            contextOptions: { genomeStore },
        });

        expect(getRequiredScaleResolution(view, "x").getDomain()).toEqual([
            0, 9,
        ]);
    });

    test("view-level locus assembly applies when an empty track receives a child", async () => {
        const genomeStore = new GenomeStore(".");

        /** @type {import("../spec/view.js").LayerSpec} */
        const spec = {
            scales: {
                x: {
                    type: "locus",
                    assembly: {
                        contigs: [{ name: "chrA", size: 5 }],
                    },
                },
            },
            layer: [],
        };

        const { view } = await createHeadlessEngine(spec, {
            contextOptions: { genomeStore },
        });

        await view.addChildSpec({
            data: { values: [{ chrom: "chrA", pos: 1 }] },
            mark: "point",
            encoding: {
                x: {
                    chrom: "chrom",
                    pos: "pos",
                    type: "locus",
                },
            },
        });

        expect(getRequiredScaleResolution(view, "x").getDomain()).toEqual([
            0, 5,
        ]);
    });

    test("locus scales can use explicit built-in assemblies without root genome config", async () => {
        const genomeStore = new GenomeStore(".");

        /** @type {import("../spec/view.js").UnitSpec} */
        const spec = {
            data: {
                values: [
                    {
                        hg19_chrom: "chr1",
                        hg19_start: 1,
                        hg38_chrom: "chr1",
                        hg38_start: 1,
                    },
                ],
            },
            mark: "point",
            encoding: {
                x: {
                    chrom: "hg19_chrom",
                    pos: "hg19_start",
                    type: "locus",
                    scale: { type: "locus", assembly: "hg19" },
                },
                y: {
                    chrom: "hg38_chrom",
                    pos: "hg38_start",
                    type: "locus",
                    scale: { type: "locus", assembly: "hg38" },
                },
            },
        };

        const { view } = await createHeadlessEngine(spec, {
            contextOptions: { genomeStore },
        });
        const unitView = /** @type {import("../view/view.js").default} */ (
            view
        );

        expect(getRequiredScaleResolution(unitView, "x").getDomain()).toEqual(
            genomeStore.getGenome("hg19").getExtent()
        );
        expect(getRequiredScaleResolution(unitView, "y").getDomain()).toEqual(
            genomeStore.getGenome("hg38").getExtent()
        );
    });

    test("configured locus domain uses scale assembly without root assembly", async () => {
        const genomeStore = new GenomeStore(".");
        const start = 43_000_000;
        const end = 43_100_000;

        /** @type {import("../spec/view.js").UnitSpec} */
        const spec = {
            data: {
                values: [{ chrom: "chr17", pos: 43_044_295 }],
            },
            mark: "point",
            encoding: {
                x: {
                    chrom: "chrom",
                    pos: "pos",
                    type: "locus",
                    scale: {
                        type: "locus",
                        assembly: "hg38",
                        domain: [
                            { chrom: "chr17", pos: start },
                            { chrom: "chr17", pos: end },
                        ],
                    },
                },
            },
        };

        const { view } = await createHeadlessEngine(spec, {
            contextOptions: { genomeStore },
        });
        const genome = genomeStore.getGenome("hg38");

        expect(getRequiredScaleResolution(view, "x").getDomain()).toEqual([
            genome.toContinuous("chr17", start),
            genome.toContinuous("chr17", end) + 1,
        ]);
    });

    test("disabled locus scales do not require a default assembly", async () => {
        /** @type {import("../spec/view.js").UnitSpec} */
        const spec = {
            data: {
                values: [{ chrom: "chr1", pos: 1 }],
            },
            mark: "point",
            encoding: {
                x: {
                    chrom: "chrom",
                    pos: "pos",
                    type: "locus",
                    scale: null,
                },
            },
        };

        const context = createTestViewContext();
        const view = await context.createOrImportView(spec, null, null, "root");

        expect(
            getRequiredScaleResolution(view, "x").getAssemblyRequirement()
        ).toEqual({
            assembly: undefined,
            needsDefaultAssembly: false,
        });
    });

    test("locus scales can use inline contigs in assembly definitions", async () => {
        const genomeStore = new GenomeStore(".");

        /** @type {import("../spec/view.js").UnitSpec} */
        const spec = {
            data: {
                values: [
                    {
                        chrom: "chrA",
                        pos: 1,
                    },
                ],
            },
            mark: "point",
            encoding: {
                x: {
                    chrom: "chrom",
                    pos: "pos",
                    type: "locus",
                    scale: {
                        type: "locus",
                        assembly: {
                            contigs: [
                                { name: "chrA", size: 5 },
                                { name: "chrB", size: 7 },
                            ],
                        },
                    },
                },
            },
        };

        const { view } = await createHeadlessEngine(spec, {
            contextOptions: { genomeStore },
        });
        const unitView = /** @type {import("../view/view.js").default} */ (
            view
        );

        expect(getRequiredScaleResolution(unitView, "x").getDomain()).toEqual([
            0, 12,
        ]);
    });

    test("inline assembly urls resolve against member view baseUrl", async () => {
        const context = createTestViewContext();
        const view = await context.createOrImportView(
            /** @type {any} */ ({
                baseUrl: "https://example.org/specs/",
                data: {
                    values: [{ chrom: "chr1", pos: 1 }],
                },
                mark: "point",
                encoding: {
                    x: {
                        chrom: "chrom",
                        pos: "pos",
                        type: "locus",
                        scale: {
                            type: "locus",
                            assembly: {
                                url: "relative.chrom.sizes",
                            },
                        },
                    },
                },
            }),
            null,
            null,
            "root"
        );

        expect(
            getRequiredScaleResolution(view, "x").getAssemblyRequirement()
        ).toEqual({
            assembly: {
                url: "https://example.org/specs/relative.chrom.sizes",
            },
            needsDefaultAssembly: false,
        });
    });
});

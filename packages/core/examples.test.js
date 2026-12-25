import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import GenomeStore from "./src/genome/genomeStore.js";
import { resolveRootGenomeConfig } from "./src/genome/rootGenomeConfig.js";
import { createHeadlessEngine } from "./src/genomeSpy/headlessBootstrap.js";
import UrlSource from "./src/data/sources/urlSource.js";
import UnitView from "./src/view/unitView.js";
import { getTopLevelSpecView } from "./src/view/viewFactory.js";
import {
    collectSharedExamplePaths,
    loadSharedExampleSpec,
} from "./src/spec/exampleFiles.js";
import { fetchExample } from "./src/spec/exampleTestUtils.js";

const curatedBaseUrl = "examples/";

const examplePaths = collectSharedExamplePaths().filter((examplePath) => {
    const spec = loadSharedExampleSpec(examplePath);
    return !requiresExternalLoading(spec);
});

/** @type {import("./src/view/view.js").default[]} */
const views = [];

beforeEach(() => vi.stubGlobal("fetch", fetchExample));
afterEach(() => {
    for (const view of views.splice(0)) view.disposeSubtree();
    vi.unstubAllGlobals();
});

describe("shared examples", () => {
    test.each(examplePaths)("initializes %s", async (examplePath) => {
        const { view } = await initializeExample(examplePath);

        expect(
            view.getDescendants().some((child) => child instanceof UnitView)
        ).toBe(true);
    });

    test("six-frame translation keeps codons within one chromosome", async () => {
        const spec = loadSharedExampleSpec(
            "examples/docs/examples/genomic-data/indexed-fasta-six-frame-translation.json"
        );
        // A lazy window straddles the boundary between two chromosomes.
        spec.data = {
            values: [
                { chrom: "chr1", start: 248956418, sequence: "AATG" },
                { chrom: "chr2", start: 0, sequence: "CCC" },
            ],
        };
        const { view } = await createHeadlessEngine(spec);
        views.push(view);

        const arrows = view
            .getDescendants()
            .find((child) => child.name === "amino-acids");
        if (!(arrows instanceof UnitView)) throw new Error("Missing arrows");

        const rows = Array.from(arrows.getDataReadout().getData(), (row) => [
            row.codon,
            row.aminoAcid,
            row.lane,
            arrows.mark.encoders.direction(row),
        ]);
        expect(rows).toEqual([
            ["AAT", "N", "forward 2", "forward"],
            ["ATT", "I", "reverse 2", "reverse"],
            ["ATG", "M", "forward 0", "forward"],
            ["CAT", "H", "reverse 0", "reverse"],
            ["CCC", "P", "forward 0", "forward"],
            ["GGG", "G", "reverse 0", "reverse"],
        ]);
    });

    test("expands repeated templates into named tracks", async () => {
        const { view } = await initializeExample(
            "examples/core/config/config-imported-track.json"
        );

        expect(view.children.map((child) => child.name)).toEqual([
            "track-a",
            "track-b",
        ]);
    });

    test("encodes item colors from BED3, BED9, and BED12 with one template", async () => {
        const { view } = await initializeExample(
            "examples/docs/grammar/data/eager/bed-item-colors.json"
        );
        const tracks = view
            .getDescendants()
            .filter((child) => child instanceof UnitView);

        for (const [name, colors] of Object.entries({
            bed3: ["#4c78a8", "#4c78a8"],
            bed9: ["#e87026", "#000000"],
            bed12: ["#27826b", "#7b7b7b"],
        })) {
            const track = tracks.find((child) => child.name === name);
            expect(
                Array.from(track.getDataReadout().getData(), (datum) =>
                    track.mark.encoders.fill(datum)
                )
            ).toEqual(colors);
        }
    });

    test("resolves relative data URLs from the curated base URL", async () => {
        const { view, context } = await initializeExample(
            "examples/core/first.json"
        );

        expect(
            context.dataFlow.dataSources.some(
                (source) =>
                    source instanceof UrlSource &&
                    source.params.url === "data/sincos.csv" &&
                    source.baseUrl === curatedBaseUrl
            )
        ).toBe(true);
        const unit = /** @type {UnitView} */ (
            view.getDescendants().find((child) => child instanceof UnitView)
        );
        expect(unit.getDataReadout().getItemCount()).toBeGreaterThan(0);
    });

    test.each([
        "examples/docs/grammar/mark/point/point-mark.json",
        "examples/core/scales/diverging_test.json",
    ])("disposes the columnar legend source for %s", async (examplePath) => {
        const { view } = await initializeExample(examplePath);
        // Reading a mapping can queue a legend publication before teardown.
        for (const child of view.getDescendants()) {
            if (child instanceof UnitView) {
                for (const resolution of Object.values(
                    child.resolutions.scale
                )) {
                    resolution.getScale().domain?.();
                }
            }
        }
        view.disposeSubtree();
        await view.paramRuntime.whenPropagated();
    });

    test("publishes dendrogram orders from the columnar graph", async () => {
        const path =
            "examples/docs/grammar/transform/dendrogram/clustered-heatmap-band.json";
        const { view } = await initializeExample(path);
        const runtime = getTopLevelSpecView(view).paramRuntime;
        expect(runtime.getValue("geneOrder")).toEqual([
            "TP53",
            "MYC",
            "EGFR",
            "BRCA1",
        ]);
        expect(runtime.getValue("sampleOrder")).toEqual([
            "Sample C",
            "Sample A",
            "Sample D",
            "Sample B",
        ]);
    });
});

/**
 * @param {string} examplePath
 */
async function initializeExample(examplePath) {
    const spec = loadSharedExampleSpec(examplePath);
    spec.baseUrl ??= curatedBaseUrl;

    const genomeStore = new GenomeStore(".");
    const { genomesByName, defaultAssembly } = resolveRootGenomeConfig(spec);
    genomeStore.configureGenomes(genomesByName, defaultAssembly);
    await ensureAssembliesForSpec(spec, genomeStore);

    const engine = await createHeadlessEngine(spec, {
        contextOptions: {
            genomeStore,
            viewFactoryOptions: {
                wrapRoot: true,
                allowImport: false,
            },
        },
    });
    views.push(engine.view);
    expect(
        engine.context.dataFlow.loadingStatusRegistry
            .getSnapshot()
            .filter((entry) => entry.status !== "complete")
    ).toEqual([]);
    return engine;
}

/**
 * @param {any} spec
 * @param {GenomeStore} genomeStore
 */
async function ensureAssembliesForSpec(spec, genomeStore) {
    const assemblies = new Map();

    const addAssembly = (assembly) => {
        if (!assembly) {
            return;
        }

        const key =
            typeof assembly === "string" ? assembly : JSON.stringify(assembly);
        assemblies.set(key, assembly);
    };

    addAssembly(spec.assembly);
    addAssembly(spec.genome?.name);

    visitSpec(spec, (node) => {
        if (
            typeof node?.assembly === "string" ||
            typeof node?.assembly === "object"
        ) {
            addAssembly(node.assembly);
        }
    });

    await genomeStore.ensureAssemblies(Array.from(assemblies.values()));
}

/**
 * @param {any} node
 * @param {(node: any) => void} visitor
 */
function visitSpec(node, visitor) {
    if (!node || typeof node !== "object") {
        return;
    }

    visitor(node);

    if (Array.isArray(node)) {
        for (const item of node) {
            visitSpec(item, visitor);
        }
    } else {
        for (const value of Object.values(node)) {
            visitSpec(value, visitor);
        }
    }
}

/**
 * Exclude network access, URL imports, and URL expressions whose offline
 * availability cannot be determined statically.
 *
 * @param {any} node
 */
function requiresExternalLoading(node) {
    let foundExternalLoading = false;

    visitSpec(node, (currentNode) => {
        if (
            foundExternalLoading ||
            !currentNode ||
            typeof currentNode !== "object"
        ) {
            return;
        }

        if (
            isAbsoluteHttpUrl(currentNode.url) ||
            typeof currentNode.url?.expr === "string" ||
            typeof currentNode.import?.url === "string"
        ) {
            foundExternalLoading = true;
        } else if (
            currentNode.name === "url" &&
            (isAbsoluteHttpUrl(currentNode.value) ||
                currentNode.bind?.options?.some(isAbsoluteHttpUrl))
        ) {
            foundExternalLoading = true;
        }
    });

    return foundExternalLoading;
}

/**
 * @param {unknown} value
 */
function isAbsoluteHttpUrl(value) {
    return typeof value === "string" && /^https?:\/\//.test(value);
}

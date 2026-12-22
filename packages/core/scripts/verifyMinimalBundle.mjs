/* global console, process */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { build } from "vite";
import glsl from "rollup-plugin-glsl";
import rawPlugin from "vite-raw-plugin";

const forbiddenSources = [
    "src/genomeSpy.js",
    "src/data/transforms/transformFactory.js",
    "src/data/formats/parquet.js",
    "src/data/formats/arrow.js",
    "src/data/formats/bed.js",
    "src/data/formats/bedpe.js",
    "src/data/formats/fasta.js",
    "src/data/formats/wig.js",
    "src/data/formats/vcf.js",
    "src/data/sources/lazy/registerBuiltInLazySources.js",
    "src/data/sources/lazy/indexedFastaSource.js",
    "src/data/sources/lazy/twoBitSource.js",
    "src/data/sources/lazy/bigWigSource.js",
    "src/data/sources/lazy/figWigSource.js",
    "src/data/sources/lazy/hiGlassSource.js",
    "src/data/sources/lazy/hicSource.js",
    "src/data/sources/lazy/bigBedSource.js",
    "src/data/sources/lazy/bamSource.js",
    "src/data/sources/lazy/gff3Source.js",
    "src/data/sources/lazy/vcfSource.js",
];

const optionalRenderingDirectories = [
    "src/rendering/canvas2d/",
    "src/rendering/immediate/",
    "src/rendering/svg/",
];
const matrixSources = [
    {
        registration: "hiGlassSource.js",
        implementation: "hiGlassTileSource.js",
    },
    { registration: "hicSource.js", implementation: "hicTileSource.js" },
];
const hicReader =
    /node_modules[/\\]@gmod[/\\](?:hic|range-cache-filehandle)[/\\]/;
const webGlRenderingDirectory = "src/rendering/webgl/";
const webGpuRenderingDirectory = "src/rendering/webgpu/";
const rendererRegistrationSources = [
    "src/rendering/registerCanvas.js",
    "src/rendering/registerSvg.js",
    "src/rendering/registerWebGL.js",
];
const webGlFontBitmap = "src/rendering/webgl/fonts/Lato-Regular.webp";
const softwarePickingDirectory = "src/rendering/canvas2d/picking/";

const tempDir = fs.mkdtempSync(
    path.join(os.tmpdir(), "genome-spy-minimal-bundle-")
);
const minimalOutDir = path.join(tempDir, "minimal");
const productionOutDir = path.join(tempDir, "production");
const minimalCanvasOutDir = path.join(tempDir, "minimal-canvas");
const controlsOutDir = path.join(tempDir, "controls");

try {
    verifyImmediateRenderingImports();

    const minimalOutput = await buildEntry(
        "minimal.js",
        "genomeSpyEmbedMinimal",
        minimalOutDir
    );
    const minimalSources = readStaticEntrySources(minimalOutput, "minimal.js");

    for (const forbidden of forbiddenSources) {
        if (minimalSources.some((source) => source.endsWith(forbidden))) {
            throw new Error(
                `Minimal bundle should not include ${forbidden}, but it does.`
            );
        }
    }

    const minimalBundleSources = readAllOutputSources(minimalOutput);
    if (
        minimalBundleSources.some(
            (source) =>
                hicReader.test(source) ||
                matrixSources.some(({ implementation }) =>
                    source.endsWith(implementation)
                )
        )
    ) {
        throw new Error(
            "Minimal bundle must exclude the contact matrix loaders."
        );
    }
    const figwigSource = minimalBundleSources.find(isFigwigDependency);
    if (figwigSource) {
        throw new Error(
            "Minimal bundle must exclude Figwig and pako entirely: " +
                figwigSource
        );
    }

    verifyNoOptionalRendererSources(
        readAllOutputSources(minimalOutput),
        "Minimal bundle"
    );

    const controlsOutput = await buildEntry(
        "controls.js",
        "genomeSpyControls",
        controlsOutDir
    );
    const controlsSources = readAllOutputSources(controlsOutput);
    verifyNoOptionalRendererSources(controlsSources, "Controls bundle");
    if (
        controlsSources.some((source) =>
            /src\/(genomeSpy|embedFactory)/.test(source)
        )
    ) {
        throw new Error("Controls should not import the GenomeSpy runtime.");
    }

    const minimalCanvasEntry = path.resolve(
        "scripts/fixtures/minimalCanvas.js"
    );
    const minimalCanvasOutput = await buildEntry(
        minimalCanvasEntry,
        "genomeSpyEmbedMinimalCanvas",
        minimalCanvasOutDir
    );
    const minimalCanvasSources = readStaticEntrySources(
        minimalCanvasOutput,
        minimalCanvasEntry
    );
    if (
        minimalCanvasSources.some((source) =>
            source.includes("src/rendering/canvas2d/")
        )
    ) {
        throw new Error(
            "Synchronous minimal plus Canvas entry should not include the Canvas implementation."
        );
    }
    verifyDynamicRendererChunks(minimalCanvasOutput, minimalCanvasEntry, {
        name: "Canvas2D",
        directory: "src/rendering/canvas2d/",
    });

    const lazySourcesEntry = path.resolve(
        "scripts/fixtures/minimalLazySources.js"
    );
    const lazySourcesOutput = await buildEntry(
        lazySourcesEntry,
        "genomeSpyEmbedMinimalLazySources",
        path.join(tempDir, "minimal-lazy-sources")
    );
    const lazyStaticSources = readStaticEntrySources(
        lazySourcesOutput,
        lazySourcesEntry
    );
    const lazyBundleSources = readAllOutputSources(lazySourcesOutput);
    if (
        !lazyStaticSources.some((source) =>
            source.endsWith("src/data/sources/lazy/figWigSource.js")
        ) ||
        lazyStaticSources.some(isFigwigReaderDependency) ||
        !lazyBundleSources.some(isFigwigReaderDependency)
    ) {
        throw new Error(
            "Minimal plus Figwig must register the source and load its reader asynchronously."
        );
    }
    if (
        !readAllOutputSources(minimalCanvasOutput).some((source) =>
            source.includes(softwarePickingDirectory)
        )
    ) {
        throw new Error(
            "Minimal plus Canvas build did not contain software-picking sources."
        );
    }

    const productionOutput = await buildEntry(
        "index.js",
        "genomeSpyEmbed",
        productionOutDir
    );
    const productionSources = readStaticEntrySources(
        productionOutput,
        "index.js"
    );
    verifyNoStaticWebGLSources(
        productionSources,
        "Synchronous production entry"
    );
    for (const forbidden of optionalRenderingDirectories) {
        if (productionSources.some((source) => source.includes(forbidden))) {
            throw new Error(
                `Synchronous production entry should not include ${forbidden}, but it does.`
            );
        }
    }

    const productionBundleSources = readAllOutputSources(productionOutput);
    const workerEntry =
        /\/core\/src\/(?:browser|worker|data\/worker\/tableRunner)\.js(?:\?|$)/;
    const workerSource = minimalBundleSources
        .concat(productionBundleSources)
        .find((source) => workerEntry.test(source));
    if (workerSource) {
        throw new Error(
            "Unexpected dataflow worker in a source bundle: " + workerSource
        );
    }

    const workerOutput = await buildEntry(
        "worker.js",
        "genomeSpyWorker",
        path.join(tempDir, "worker")
    );
    if (
        readAllOutputSources(workerOutput).some((source) =>
            source.includes("/node_modules/vega-scale/")
        )
    ) {
        throw new Error("The dataflow worker should not load Vega scales.");
    }

    for (const { entry, staticSources, bundleSources } of [
        {
            entry: "Production",
            staticSources: productionSources,
            bundleSources: productionBundleSources,
        },
        {
            entry: "Minimal with explicit sources",
            staticSources: lazyStaticSources,
            bundleSources: lazyBundleSources,
        },
    ]) {
        for (const { registration, implementation } of matrixSources) {
            if (
                !staticSources.some((source) =>
                    source.endsWith("/lazy/" + registration)
                ) ||
                staticSources.some((source) =>
                    source.endsWith("/lazy/" + implementation)
                ) ||
                !bundleSources.some((source) =>
                    source.endsWith("/lazy/" + implementation)
                )
            ) {
                throw new Error(
                    `${entry} must load ${implementation} asynchronously.`
                );
            }
        }
        if (
            staticSources.some((source) => hicReader.test(source)) ||
            !bundleSources.some((source) => hicReader.test(source))
        ) {
            throw new Error(
                `${entry} must load the .hic dependencies asynchronously.`
            );
        }
    }
    for (const sources of [
        readAllOutputSources(minimalOutput),
        productionBundleSources,
    ]) {
        if (
            sources.some((source) =>
                /src\/(?:controls[/.]|coordinates\.js|search[/.])/.test(source)
            )
        ) {
            throw new Error(
                "Core entry points should not include optional controls, coordinates, or datum search."
            );
        }
    }
    if (
        productionBundleSources.some((source) =>
            source.includes(webGpuRenderingDirectory)
        )
    ) {
        throw new Error(
            `Production bundle should not include ${webGpuRenderingDirectory}, but it does.`
        );
    }
    for (const helper of ["spec", "selection"]) {
        const entry = import.meta.resolve("@genome-spy/core/" + helper);
        const output = await buildEntry(
            fileURLToPath(entry),
            "genomeSpy_" + helper,
            path.join(tempDir, helper)
        );
        const runtime = readAllOutputSources(output).find((source) =>
            /src\/(?:view\/|rendering\/|genomeSpy|embed|data\/)/.test(source)
        );
        if (runtime) {
            throw new Error(
                `Standalone ${helper} helpers pulled in runtime code from ${runtime}.`
            );
        }
    }

    const coordinateOutput = await buildEntry(
        "coordinates.js",
        "genomeSpyCoordinates",
        path.join(tempDir, "coordinates")
    );
    const coordinateSources = readAllOutputSources(coordinateOutput);
    verifyNoOptionalRendererSources(coordinateSources, "Coordinate utility");
    if (
        coordinateSources.some((source) =>
            /src\/(?:view\/|search[/.]|genomeSpy|embedFactory)/.test(source)
        )
    ) {
        throw new Error(
            "Coordinate utility must not include hierarchy, search, or embed runtime implementation."
        );
    }

    const searchOutput = await buildEntry(
        "search.js",
        "genomeSpySearch",
        path.join(tempDir, "search")
    );
    const searchSources = readAllOutputSources(searchOutput);
    verifyNoOptionalRendererSources(searchSources, "Datum search utility");
    if (
        searchSources.some((source) =>
            /src\/(?:coordinates\.js|genomeSpy|embedFactory)/.test(source)
        )
    ) {
        throw new Error(
            "Datum search must not include coordinate parsing or embed runtime implementation."
        );
    }

    verifyDynamicRendererChunks(productionOutput, "index.js", {
        name: "WebGL",
        directory: webGlRenderingDirectory,
        isImplementationSource: isWebGLImplementationSource,
    });
    verifyDynamicRendererChunks(productionOutput, "index.js", {
        name: "Canvas2D",
        directory: "src/rendering/canvas2d/",
    });
    verifyDynamicRendererChunks(productionOutput, "index.js", {
        name: "SVG",
        directory: "src/rendering/svg/",
    });

    console.log("Minimal bundle verification passed.");
} finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
}

/**
 * @param {Array<import("rollup").OutputChunk | import("rollup").OutputAsset>} output
 * @param {string} entry
 */
function readStaticEntrySources(output, entry) {
    const chunks = output.filter((item) => item.type == "chunk");
    const chunksByFileName = new Map(
        chunks.map((chunk) => [chunk.fileName, chunk])
    );
    const entryChunk = chunks.find((chunk) => chunk.isEntry);
    if (!entryChunk) {
        throw new Error(`Build for ${entry} did not produce an entry chunk.`);
    }

    const sources = new Set();
    const visitedChunks = new Set();

    /** @param {import("rollup").OutputChunk} chunk */
    function visitStaticImports(chunk) {
        if (visitedChunks.has(chunk.fileName)) {
            return;
        }
        visitedChunks.add(chunk.fileName);

        for (const source of Object.keys(chunk.modules)) {
            sources.add(source.replaceAll("\\", "/"));
        }
        for (const importedFile of chunk.imports) {
            const importedChunk = chunksByFileName.get(importedFile);
            if (importedChunk) {
                visitStaticImports(importedChunk);
            }
        }
    }

    visitStaticImports(entryChunk);
    return Array.from(sources);
}

/**
 * @param {Array<import("rollup").OutputChunk | import("rollup").OutputAsset>} output
 */
function readAllOutputSources(output) {
    return output
        .filter((item) => item.type == "chunk")
        .flatMap((chunk) => Object.keys(chunk.modules))
        .map((source) => source.replaceAll("\\", "/"));
}

/**
 * @param {string[]} sources
 * @param {string} owner
 */
function verifyNoStaticWebGLSources(sources, owner) {
    const source = sources.find(isWebGLImplementationSource);
    if (source) {
        throw new Error(
            `${owner} should not include WebGL, TWGL, or GLSL sources, but includes ${source}.`
        );
    }
}

/**
 * @param {Array<import("rollup").OutputChunk | import("rollup").OutputAsset>} output
 * @param {string} entry
 * @param {{name: string, directory: string, isImplementationSource?: (source: string) => boolean}} options
 */
function verifyDynamicRendererChunks(output, entry, options) {
    const chunks = output.filter((item) => item.type == "chunk");
    const chunksByFileName = new Map(
        chunks.map((chunk) => [chunk.fileName, chunk])
    );
    const entryChunk = chunks.find((chunk) => chunk.isEntry);
    if (!entryChunk) {
        throw new Error(`Build for ${entry} did not produce an entry chunk.`);
    }

    const dynamicallyReachable = new Set();
    const visited = new Set();

    /**
     * @param {import("rollup").OutputChunk} chunk
     * @param {boolean} crossedDynamicImport
     */
    function visit(chunk, crossedDynamicImport) {
        const visitKey = `${chunk.fileName}:${crossedDynamicImport}`;
        if (visited.has(visitKey)) {
            return;
        }
        visited.add(visitKey);

        if (crossedDynamicImport) {
            dynamicallyReachable.add(chunk.fileName);
        }
        for (const importedFile of chunk.imports) {
            const importedChunk = chunksByFileName.get(importedFile);
            if (importedChunk) {
                visit(importedChunk, crossedDynamicImport);
            }
        }
        for (const importedFile of chunk.dynamicImports) {
            const importedChunk = chunksByFileName.get(importedFile);
            if (importedChunk) {
                visit(importedChunk, true);
            }
        }
    }

    visit(entryChunk, false);

    const isImplementationSource =
        options.isImplementationSource ??
        ((source) => normalizeSource(source).includes(options.directory));
    const rendererChunks = chunks.filter((chunk) =>
        Object.keys(chunk.modules)
            .map(normalizeSource)
            .some(isImplementationSource)
    );
    if (!rendererChunks.length) {
        throw new Error(
            `Build for ${entry} did not contain a ${options.name} chunk.`
        );
    }

    const factoryChunk = rendererChunks.find((chunk) =>
        Object.keys(chunk.modules)
            .map(normalizeSource)
            .some((source) => source.endsWith(options.directory + "index.js"))
    );
    if (!factoryChunk) {
        throw new Error(
            `Build for ${entry} did not contain ${options.directory}index.js.`
        );
    }
    if (!dynamicallyReachable.has(factoryChunk.fileName)) {
        throw new Error(
            `${options.name} factory chunk ${factoryChunk.fileName} is not dynamically reachable from ${entry}.`
        );
    }

    const unreachableChunk = rendererChunks.find(
        (chunk) => !dynamicallyReachable.has(chunk.fileName)
    );
    if (unreachableChunk) {
        throw new Error(
            `${options.name} implementation chunk ${unreachableChunk.fileName} is not behind a dynamic import.`
        );
    }
}

/**
 * @param {string[]} sources
 * @param {string} owner
 */
function verifyNoOptionalRendererSources(sources, owner) {
    const forbiddenDirectories = [
        ...optionalRenderingDirectories,
        webGpuRenderingDirectory,
    ];
    const source = sources.find(
        (source) =>
            forbiddenDirectories.some((directory) =>
                source.includes(directory)
            ) ||
            rendererRegistrationSources.some((registration) =>
                source.endsWith(registration)
            ) ||
            source.endsWith(webGlFontBitmap) ||
            isWebGLImplementationSource(source)
    );
    if (source) {
        throw new Error(
            `${owner} should not include optional renderer sources, but includes ${source}.`
        );
    }
}

/** @param {string} source */
function isWebGLImplementationSource(source) {
    const normalized = normalizeSource(source);
    return (
        normalized.includes(webGlRenderingDirectory) ||
        /\/twgl\.js(?:\/|$)/.test(normalized) ||
        /\.glsl(?:\.js)?(?:\?|$)/.test(normalized)
    );
}

/** @param {string} source */
function normalizeSource(source) {
    return source.replaceAll("\\", "/");
}

/** @param {string} source */
function isFigwigReaderDependency(source) {
    return /\/(?:@genome-spy\/figwig|pako(?:-esm2)?)\//.test(
        normalizeSource(source)
    );
}

/** @param {string} source */
function isFigwigDependency(source) {
    return (
        source.endsWith("src/data/sources/lazy/figWigSource.js") ||
        isFigwigReaderDependency(source)
    );
}

/**
 * @param {string} entry
 * @param {string} name
 * @param {string} outDir
 */
async function buildEntry(entry, name, outDir) {
    const buildResult = await build({
        root: "src",
        plugins: [
            {
                ...rawPlugin({
                    fileRegex: /\.glsl$/,
                }),
                apply: "serve",
            },
            {
                ...glsl({
                    include: "**/*.glsl",
                }),
                apply: "build",
            },
        ],
        define: {
            global: "globalThis",
        },
        build: {
            outDir,
            emptyOutDir: true,
            sourcemap: true,
            lib: {
                formats: ["es"],
                entry,
                name,
                fileName: (format) =>
                    format == "umd" ? "index.js" : `index.${format}.js`,
            },
            rollupOptions: {},
        },
    });

    return Array.isArray(buildResult)
        ? buildResult.flatMap((result) => result.output)
        : buildResult.output;
}

function verifyImmediateRenderingImports() {
    const immediateDir = path.resolve("src/rendering/immediate");
    const prohibitedDirectories = ["canvas2d", "svg", "webgl", "webgpu"].map(
        (name) => path.resolve("src/rendering", name)
    );
    const importPattern = /(?:from\s+|import\s*\()["']([^"']+)["']/g;

    for (const file of listJavaScriptFiles(immediateDir)) {
        const source = fs.readFileSync(file, "utf8");
        for (const match of source.matchAll(importPattern)) {
            const specifier = match[1];
            if (!specifier.startsWith(".")) {
                continue;
            }
            const target = path.resolve(path.dirname(file), specifier);
            const prohibited = prohibitedDirectories.find(
                (directory) =>
                    target == directory ||
                    target.startsWith(directory + path.sep)
            );
            if (prohibited) {
                throw new Error(
                    `${path.relative(process.cwd(), file)} imports backend-specific ${path.relative(process.cwd(), target)}.`
                );
            }
        }
    }
}

/** @param {string} directory */
function listJavaScriptFiles(directory) {
    return fs
        .readdirSync(directory, { withFileTypes: true })
        .flatMap((entry) => {
            const file = path.join(directory, entry.name);
            if (entry.isDirectory()) {
                return listJavaScriptFiles(file);
            } else {
                return file.endsWith(".js") ? [file] : [];
            }
        });
}

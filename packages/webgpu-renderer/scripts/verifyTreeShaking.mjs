/* global console */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

import { transform } from "esbuild";
import { rollup } from "rollup";

const packageRoot = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    ".."
);
const packageName = "@genome-spy/webgpu-renderer";

const fixtures = [
    "rendererOnly",
    "series",
    "ribbon",
    "link",
    "pointLinear",
    "pointOrdinal",
    "customIdentityMark",
    "fontTrueType",
    "fontDefault",
    "textCustomFont",
];

function resolveAssetImport(source, importer) {
    if (!importer || !source.startsWith(".")) {
        return null;
    }
    const resolved = path.resolve(path.dirname(importer), source);
    return fs.existsSync(resolved) ? resolved : null;
}

const resolver = {
    name: "webgpu-renderer-package-resolver",
    resolveId(source, importer) {
        if (source === packageName || source.startsWith(packageName + "/")) {
            return fileURLToPath(import.meta.resolve(source));
        }

        const assetImport = resolveAssetImport(source, importer);
        if (assetImport) {
            return assetImport;
        }

        if (!importer || source.startsWith(".") || path.isAbsolute(source)) {
            return null;
        }

        try {
            return createRequire(importer).resolve(source);
        } catch {
            return { id: source, external: true };
        }
    },
    load(id) {
        if (id.endsWith(".json")) {
            return `export default ${JSON.stringify(JSON.parse(fs.readFileSync(id, "utf8")))};`;
        }
        if (id.endsWith(".png")) {
            const data = fs.readFileSync(id).toString("base64");
            return `export default ${JSON.stringify(`data:image/png;base64,${data}`)};`;
        }
        return null;
    },
};

const rollupOptions = {
    plugins: [resolver],
    onwarn(warning, warn) {
        if (warning.code !== "CIRCULAR_DEPENDENCY") {
            warn(warning);
        }
    },
};

async function bundleFixture(name) {
    const input = path.join(packageRoot, "scripts/fixtures", `${name}.js`);
    const bundle = await rollup({ input, ...rollupOptions });
    try {
        const { output } = await bundle.generate({ format: "es" });
        const chunks = output.filter((item) => item.type === "chunk");
        const modules = new Set(
            chunks.flatMap((chunk) =>
                Object.keys(chunk.modules).map((id) =>
                    path.relative(packageRoot, id).split(path.sep).join("/")
                )
            )
        );
        const code = chunks.map((chunk) => chunk.code).join("\n");
        const minified = await transform(code, {
            format: "esm",
            target: "es2022",
            minify: true,
        });
        const minifiedBytes = Buffer.byteLength(minified.code);
        const gzipBytes = gzipSync(minified.code, { level: 9 }).byteLength;
        return {
            name,
            modules,
            minifiedCode: minified.code,
            minifiedBytes,
            gzipBytes,
        };
    } finally {
        await bundle.close();
    }
}

function assertTreeShaking(result) {
    if (result.name === "series") {
        for (const id of result.modules) {
            assert.doesNotMatch(
                id,
                /renderer\.js$|Program\.js$|\/shaders\/|\.wgsl\.js$/
            );
        }
        return;
    }

    if (result.name === "ribbon" || result.name === "link") {
        // Marks that share span channels must still bundle independently.
        const programs = Array.from(result.modules).filter((id) =>
            /^src\/marks\/programs\/[^/]+Program\.js$/.test(id)
        );
        assert.deepEqual(programs, [
            `src/marks/programs/${result.name}Program.js`,
        ]);
        return;
    }

    if (result.name === "fontTrueType") {
        for (const id of [
            "src/fonts/trueTypeFont.js",
            "src/vendor/textShaper/font/trueType.js",
            "src/vendor/textShaper/font/positioning.js",
        ]) {
            if (!result.modules.has(id)) {
                throw new Error(`TrueType bundle is missing module: ${id}`);
            }
        }
        if (result.modules.has("src/fonts/defaultFont.js")) {
            throw new Error(
                "TrueType construction unexpectedly includes Default Font."
            );
        }
        return;
    }

    if (result.name === "fontDefault") {
        for (const id of [
            "src/fonts/defaultFont.js",
            "src/fonts/trueTypeFont.js",
        ]) {
            if (!result.modules.has(id)) {
                throw new Error(`Default Font bundle is missing module: ${id}`);
            }
        }
        return;
    }

    if (result.name === "textCustomFont") {
        for (const id of [
            "src/marks/text.js",
            "src/marks/programs/textProgram.js",
            "src/fonts/trueTypeFont.js",
        ]) {
            if (!result.modules.has(id)) {
                throw new Error(
                    `Custom-font bundle is missing required module: ${id}`
                );
            }
        }
        if (result.modules.has("src/fonts/defaultFont.js")) {
            throw new Error(
                "Custom TrueType bundle unexpectedly includes Default Font."
            );
        }
        if (
            result.modules.has("src/marks/programs/internal/orderCompaction.js")
        ) {
            throw new Error(
                "Custom-font bundle unexpectedly includes point order compaction."
            );
        }
        return;
    }

    if (result.name !== "pointLinear") {
        return;
    }

    const required = [
        "src/renderer.js",
        "src/marks/point.js",
        "src/marks/programs/pointProgram.js",
        "src/marks/programs/internal/orderCompaction.js",
        "src/scales/linear.js",
        "src/marks/scales/defs/linear.js",
    ];
    for (const id of required) {
        if (!result.modules.has(id)) {
            throw new Error(
                `Point/linear bundle is missing required module: ${id}`
            );
        }
    }

    const forbidden = [
        "src/marks/programs/rectProgram.js",
        "src/marks/programs/ribbonProgram.js",
        "src/marks/programs/ruleProgram.js",
        "src/marks/programs/linkProgram.js",
        "src/marks/programs/textProgram.js",
        "src/marks/programs/arrowProgram.js",
        "src/marks/scales/defs/band.js",
        "src/marks/scales/defs/index.js",
        "src/marks/scales/defs/log.js",
        "src/marks/scales/defs/ordinal.js",
        "src/marks/scales/defs/pow.js",
        "src/marks/scales/defs/quantize.js",
        "src/marks/scales/defs/sqrt.js",
        "src/marks/scales/defs/symlog.js",
        "src/marks/scales/defs/threshold.js",
    ];
    for (const id of forbidden) {
        if (result.modules.has(id)) {
            throw new Error(
                `Point/linear bundle includes unrelated module: ${id}`
            );
        }
    }
    for (const id of result.modules) {
        if (id.startsWith("src/fonts/")) {
            throw new Error(`Point/linear bundle includes font support: ${id}`);
        }
        if (id.startsWith("tests/oracles/msdfgen/")) {
            throw new Error(
                `Point/linear bundle includes the canonical WASM backend: ${id}`
            );
        }
    }
}

for (const name of fixtures) {
    const result = await bundleFixture(name);
    assertTreeShaking(result);
    console.log(
        `${name}: ${result.minifiedBytes} bytes minified, ${result.gzipBytes} bytes gzip, ${result.modules.size} modules`
    );
}

try {
    await import(`${packageName}/src/renderer.js`);
    throw new Error(
        "Internal renderer source unexpectedly passed export checks."
    );
} catch (error) {
    if (error?.code !== "ERR_PACKAGE_PATH_NOT_EXPORTED") {
        throw error;
    }
}

console.log("Tree-shaking and package export verification passed.");

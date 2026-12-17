import { defineConfig } from "vite";
import rawPlugin from "vite-raw-plugin";
import replace from "@rollup/plugin-replace";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createAppDevServerPlugin } from "../../devServerRoutes.mjs";
import includeDistributionLicense from "../core/scripts/includeDistributionLicense.mjs";
import { visualizer } from "rollup-plugin-visualizer";
import verifyLazyFigwig from "./scripts/verifyLazyFigwig.mjs";

const process = globalThis.process;
const packageDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(packageDir, "..", "..");

export default defineConfig(({ command }) => ({
    envDir: packageDir,
    root: "src",
    appType: "mpa",
    resolve: {
        conditions: command === "serve" ? ["development"] : [],
    },
    server: {
        host: process.env.HOST || "127.0.0.1",
        port: Number(process.env.PORT || 8080),
        strictPort: true,
        fs: {
            allow: [repoRoot],
        },
    },
    test: {
        root: packageDir,
        setupFiles: ["src/testSetup.js"],
        // Keep Core's source registrations and runtime identities in the same
        // module graph as App tests, including in linked worktrees.
        server: { deps: { inline: [/@genome-spy\/core/] } },
    },
    plugins: [
        createAppDevServerPlugin(),
        includeDistributionLicense(),
        // Don't minify
        {
            ...rawPlugin({
                fileRegex: /\.glsl$/,
            }),
        },
        visualizer(),
        verifyLazyFigwig(),
    ],
    define: {
        // A hack needed by events package
        global: "globalThis",
        // Production bundles must not retain the development-only WebGPU path,
        // even when a test runner sets NODE_ENV to "test".
        "import.meta.env.DEV": JSON.stringify(command === "serve"),
    },
    build: {
        outDir: "../dist",
        emptyOutDir: true,
        lib: {
            formats: ["umd", "es"],
            entry: "index.js",
            name: "genomeSpyApp",
            cssFileName: "style",
            fileName: (format) => `index.${format === "es" ? "es." : ""}js`,
        },
        rollupOptions: {
            plugins: [
                // Replace is needed by redux. Maybe a different redux build
                // should be used in production.
                replace({
                    preventAssignment: true,
                    "process.env.NODE_ENV": JSON.stringify("production"),
                }),
            ],
        },
    },
}));

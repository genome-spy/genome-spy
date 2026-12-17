import { defineConfig } from "vite";
import path from "path";
import rawPlugin from "vite-raw-plugin";
import glsl from "rollup-plugin-glsl";
import { fileURLToPath } from "url";
import { createCoreDevServerPlugin } from "../../devServerRoutes.mjs";
import includeDistributionLicense from "./scripts/includeDistributionLicense.mjs";

const process = globalThis.process;
const packageDir = path.dirname(fileURLToPath(import.meta.url));
const screenshotPagePath = path.join(packageDir, "screenshot.html");

export default defineConfig({
    root: "src",
    appType: "mpa",
    server: {
        host: process.env.HOST || "127.0.0.1",
        port: Number(process.env.PORT || 8080),
        strictPort: true,
    },
    test: {
        root: packageDir,
        setupFiles: ["src/testSetup.js"],
    },
    plugins: [
        createCoreDevServerPlugin(screenshotPagePath),
        includeDistributionLicense(),
        // Don't minify
        {
            ...rawPlugin({
                fileRegex: /\.glsl$/,
            }),
            apply: "serve",
        },
        // Please minify
        {
            ...glsl({
                include: "**/*.glsl",
            }),
            apply: "build",
        },
    ],
    define: {
        // A hack needed by events package
        global: "globalThis",
    },
    build: {
        outDir: "../dist/bundle",
        emptyOutDir: true,
        lib: {
            formats: ["umd", "es"],
            entry: "index.js",
            name: "genomeSpyEmbed",
            fileName: (format) =>
                format == "umd" ? "index.js" : `index.${format}.js`,
        },
        rolldownOptions: {
            // Minify whitespace in the prebuilt ES browser bundle as well.
            output: { minify: true },
        },
    },
});

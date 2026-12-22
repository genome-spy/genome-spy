import {
    access,
    cp,
    copyFile,
    mkdir,
    readdir,
    readFile,
    rm,
    writeFile,
} from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { stageTrackExample } from "./prepare-track-docs.mjs";
import {
    parseStableVersion,
    preparePublishedExample,
} from "./schema-workflow.mjs";

const console = globalThis.console;

// Centralized docs asset staging for both local builds and CI.
// This keeps schema/docs copy behavior in one place instead of shell snippets.
const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, "..");

// Build outputs that must exist before docs can be built.
const docEmbedDistDir = path.join(repoRoot, "packages", "doc-embed", "dist");
const coreSchemaSource = path.join(
    repoRoot,
    "packages",
    "core",
    "dist",
    "schema.json"
);
const appSchemaSource = path.join(
    repoRoot,
    "packages",
    "app",
    "dist",
    "schema.json"
);
const corePackageSource = path.join(
    repoRoot,
    "packages",
    "core",
    "package.json"
);
const appPackageSource = path.join(
    repoRoot,
    "packages",
    "app",
    "package.json"
);
const inspectorPackageSource = path.join(
    repoRoot,
    "packages",
    "inspector",
    "package.json"
);

// Files that Zensical and the custom Markdown extension consume.
const docsDir = path.join(repoRoot, "docs");
const docsAppDir = path.join(docsDir, "app");
const docsExampleSpecsDir = path.join(docsDir, "example-specs");
const docsSnippetTemplatesDir = path.join(docsDir, "snippets-src");
const docsGeneratedSnippetsDir = path.join(docsDir, "generated-snippets");
const coreSchemaTarget = path.join(docsDir, "schema.json");
const appSchemaTarget = path.join(docsDir, "app-schema.json");
const examplesSourceDir = path.join(repoRoot, "examples");
const vegaDatasetsSourceDir = path.join(
    repoRoot,
    "node_modules",
    "vega-datasets",
    "data"
);
const docsVegaDatasetsDir = path.join(docsExampleSpecsDir, "vega-datasets");

/**
 * @param {string} sourcePath
 */
async function ensureReadable(sourcePath) {
    try {
        await access(sourcePath, constants.R_OK);
    } catch {
        throw new Error(
            "Missing required docs input: " +
                sourcePath +
                ". Run the corresponding build step before preparing docs assets."
        );
    }
}

/**
 * @param {string} sourceDir
 * @returns {Promise<string[]>}
 */
async function getSnippetTemplateFiles(sourceDir) {
    /** @type {string[]} */
    const files = [];
    const entries = await readdir(sourceDir, { withFileTypes: true });

    for (const entry of entries) {
        const sourcePath = path.join(sourceDir, entry.name);
        if (entry.isDirectory()) {
            files.push(...(await getSnippetTemplateFiles(sourcePath)));
        } else {
            files.push(sourcePath);
        }
    }

    return files;
}

/**
 * @param {string} sourceDir
 * @returns {Promise<string[]>}
 */
async function getExampleAssetFiles(sourceDir) {
    /** @type {string[]} */
    const files = [];
    const entries = await readdir(sourceDir, { withFileTypes: true });

    for (const entry of entries) {
        if (entry.name === ".DS_Store" || entry.name === "README.md") {
            continue;
        }

        const sourcePath = path.join(sourceDir, entry.name);
        if (entry.isDirectory()) {
            files.push(...(await getExampleAssetFiles(sourcePath)));
        } else {
            files.push(sourcePath);
        }
    }

    return files;
}

/**
 * Map repository example paths to their stable public docs asset paths.
 *
 * @param {string} relativePath
 */
function getExampleAssetRelativePath(relativePath) {
    return relativePath;
}

/**
 * @param {string} sourceDir
 * @param {string} targetDir
 * @param {{ core: string, app: string }} versions
 */
async function stageExampleAssets(sourceDir, targetDir, versions) {
    for (const sourcePath of await getExampleAssetFiles(sourceDir)) {
        const relativePath = path.relative(sourceDir, sourcePath);
        const targetPath = path.join(
            targetDir,
            getExampleAssetRelativePath(relativePath)
        );

        await mkdir(path.dirname(targetPath), { recursive: true });
        if (
            path.dirname(relativePath) === path.join("docs", "tracks") &&
            path.extname(relativePath) === ".js"
        ) {
            await stageTrackExample(
                sourcePath,
                targetPath,
                docsGeneratedSnippetsDir,
                versions
            );
        } else if (path.extname(sourcePath) === ".json") {
            const portableRelativePath = relativePath.split(path.sep).join("/");
            const content = await readFile(sourcePath, "utf8");
            await writeFile(
                targetPath,
                preparePublishedExample(portableRelativePath, content, versions)
            );
        } else {
            await copyFile(sourcePath, targetPath);
        }
    }
}

/**
 * @param {Record<string, string>} replacements
 * @param {string} content
 */
function renderSnippetTemplate(replacements, content) {
    return Object.entries(replacements).reduce(
        (rendered, [key, value]) => rendered.replaceAll(`{{${key}}}`, value),
        content
    );
}

// Fail fast with a clear message if prerequisites are missing.
await ensureReadable(docEmbedDistDir);
await ensureReadable(coreSchemaSource);
await ensureReadable(appSchemaSource);
await ensureReadable(corePackageSource);
await ensureReadable(appPackageSource);
await ensureReadable(inspectorPackageSource);
await ensureReadable(examplesSourceDir);
await ensureReadable(vegaDatasetsSourceDir);
await ensureReadable(docsSnippetTemplatesDir);

const corePackage = JSON.parse(await readFile(corePackageSource, "utf8"));
const appPackage = JSON.parse(await readFile(appPackageSource, "utf8"));
const inspectorPackage = JSON.parse(
    await readFile(inspectorPackageSource, "utf8")
);
const coreVersion = parseStableVersion(corePackage.version);
const appVersion = parseStableVersion(appPackage.version);

const snippetReplacements = {
    CORE_VERSION: corePackage.version,
    CORE_MAJOR_VERSION: String(coreVersion.major),
    APP_VERSION: appPackage.version,
    APP_MAJOR_VERSION: String(appVersion.major),
    INSPECTOR_VERSION: inspectorPackage.version,
};

// Replace staged docs assets atomically to avoid stale files from older builds.
await mkdir(docsDir, { recursive: true });
await rm(docsAppDir, { recursive: true, force: true });
await rm(docsExampleSpecsDir, { recursive: true, force: true });
await rm(docsGeneratedSnippetsDir, { recursive: true, force: true });
await cp(docEmbedDistDir, docsAppDir, { recursive: true });
await stageExampleAssets(examplesSourceDir, docsExampleSpecsDir, {
    core: corePackage.version,
    app: appPackage.version,
});
await cp(vegaDatasetsSourceDir, docsVegaDatasetsDir, { recursive: true });
await cp(coreSchemaSource, coreSchemaTarget);
await cp(appSchemaSource, appSchemaTarget);

for (const sourcePath of await getSnippetTemplateFiles(docsSnippetTemplatesDir)) {
    const relativePath = path.relative(docsSnippetTemplatesDir, sourcePath);
    const targetPath = path.join(docsGeneratedSnippetsDir, relativePath);
    const renderedSnippet = renderSnippetTemplate(
        snippetReplacements,
        await readFile(sourcePath, "utf8")
    );

    await mkdir(path.dirname(targetPath), { recursive: true });
    await writeFile(targetPath, renderedSnippet);
}

console.log("Prepared docs assets in docs/.");

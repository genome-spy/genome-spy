import {
    cpSync,
    existsSync,
    mkdirSync,
    readdirSync,
    readFileSync,
    writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { URL } from "node:url";
import { parseArgs } from "node:util";

const tasks = ["gwas", "embed", "repair", "gwas-open", "app"];
const {
    positionals: [directory, origin = "http://127.0.0.1:8765"],
    values: { task },
} = parseArgs({
    options: { task: { type: "string", default: "gwas" } },
    allowPositionals: true,
});
if (!directory || !tasks.includes(task)) {
    throw new Error(
        `Usage: node prepare.mjs <new-run-directory> [preview-origin] [--task ${tasks.join("|")}]`
    );
}

const repo = resolve(import.meta.dirname, "../..");
const site = join(repo, "site");
if (!existsSync(join(site, "llms.txt"))) {
    throw new Error("Run npm run build:docs before staging an eval.");
}

const run = resolve(directory);
mkdirSync(run);
const publishedDocs = "https://genomespy.app/docs/";
const previewDocs = new URL("/docs/", origin).href;

/** @param {string} tree */
function rebaseDocsLinks(tree) {
    for (const entry of readdirSync(tree, {
        recursive: true,
        withFileTypes: true,
    })) {
        if (!entry.isFile()) continue;
        if (!entry.name.endsWith(".md") && entry.name !== "llms.txt") continue;
        const path = join(entry.parentPath, entry.name);
        const original = readFileSync(path, "utf8");
        const staged = original.replaceAll(publishedDocs, previewDocs);
        if (staged !== original) writeFileSync(path, staged);
    }
}

const docs = join(run, "preview", "docs");
cpSync(site, docs, { recursive: true });
rebaseDocsLinks(docs);

for (const project of ["docs-only", "skill-plus-docs"]) {
    const destination = join(run, project);
    cpSync(join(import.meta.dirname, task, "input"), destination, {
        recursive: true,
    });
    if (task === "gwas-open") {
        cpSync(
            join(import.meta.dirname, "gwas", "input", "gwas.tsv"),
            join(destination, "gwas.tsv")
        );
        rebaseDocsLinks(destination);
    }
    const manifest = join(destination, "package.json");
    if (!existsSync(manifest)) {
        writeFileSync(
            manifest,
            JSON.stringify({ name: project, private: true }, null, 2) + "\n"
        );
    }
}

const skill = join(repo, "skills", "author-genomespy-spec");
const stagedSkill = join(
    run,
    "skill-plus-docs",
    ".agents",
    "skills",
    "author-genomespy-spec"
);
cpSync(skill, stagedSkill, { recursive: true });
rebaseDocsLinks(stagedSkill);
globalThis.console.log(
    "Preview docs are at " + new URL("llms.txt", previewDocs).href
);

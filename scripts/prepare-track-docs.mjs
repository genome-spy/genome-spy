import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { URL } from "node:url";
import path from "node:path";
import { format } from "prettier";
import ts from "typescript";
import * as tracks from "@genome-spy/tracks";
import bedIntervals from "../examples/docs/tracks/bedIntervals.js";
import blocks from "../examples/docs/tracks/blocks.js";
import compareBed from "../examples/docs/tracks/compareBed.js";
import genes from "../examples/docs/tracks/genes.js";
import peaks from "../examples/docs/tracks/peaks.js";
import sequence from "../examples/docs/tracks/sequence.js";
import signal from "../examples/docs/tracks/signal.js";
import { preparePublishedExample } from "./schema-workflow.mjs";

const examples = {
    bedIntervals,
    blocks,
    compareBed,
    genes,
    peaks,
    sequence,
    signal,
};

/**
 * Expand the explicitly imported examples. The live view and Playground
 * link use the same JSON, even for local docs builds.
 * @param {string} sourcePath
 * @param {string} targetPath
 * @param {string} snippetsDir
 * @param {{ core: string, app: string }} versions
 */
export async function stageTrackExample(
    sourcePath,
    targetPath,
    snippetsDir,
    versions
) {
    const name = path.basename(sourcePath, ".js");
    if (!Object.hasOwn(examples, name))
        throw new Error("Unregistered track example " + name);
    const json = await format(JSON.stringify(examples[name]), {
        parser: "json",
        tabWidth: 2,
    });
    await writeFile(
        targetPath.replace(/\.js$/, ".json"),
        preparePublishedExample(`docs/tracks/${name}.json`, json, versions)
    );

    const dir = path.join(snippetsDir, "tracks");
    await mkdir(dir, { recursive: true });
    await copyFile(sourcePath, path.join(dir, name + ".js"));
    // Composed examples such as peaks reuse the existing generators.
    if (!Object.hasOwn(tracks, name)) return;
    await writeFile(
        path.join(dir, name + "-options.md.inc"),
        await optionsTable(name)
    );
}

/** @param {string} name */
async function optionsTable(name) {
    const typeName = name[0].toUpperCase() + name.slice(1) + "Options";
    // Use the same option names, types and prose as editor completions.
    const generator = new URL(
        `../packages/tracks/src/${name}.js`,
        import.meta.url
    );
    const source = ts.createSourceFile(
        generator.pathname,
        await readFile(generator, "utf8"),
        ts.ScriptTarget.Latest,
        true
    );
    const options = source.statements
        .flatMap((node) => node.jsDoc?.flatMap((doc) => doc.tags ?? []) ?? [])
        .find(
            (tag) => ts.isJSDocTypedefTag(tag) && tag.name?.text === typeName
        );
    if (!options || !ts.isJSDocTypeLiteral(options.typeExpression)) {
        throw new Error(`Missing ${typeName} JSDoc properties`);
    }
    const rows = options.typeExpression.jsDocPropertyTags.map((tag) => {
        const type = tag.typeExpression.type
            .getText()
            .replaceAll(" | ", "` or `");
        const description = String(tag.comment).replaceAll("\n", " ");
        return `| \`${tag.name.getText()}\` | \`${type}\` | ${description} |`;
    });
    return [
        "| Option | Type | Effect |",
        "| --- | --- | --- |",
        ...rows,
        "",
    ].join("\n");
}

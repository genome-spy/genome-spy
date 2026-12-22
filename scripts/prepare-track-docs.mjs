import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { URL } from "node:url";
import path from "node:path";
import { format } from "prettier";
import ts from "typescript";
import signalExample from "../examples/docs/tracks/signal.js";
import { preparePublishedExample } from "./schema-workflow.mjs";

/**
 * Execute only the explicitly imported example. The embedded visualization
 * and Playground link both use its expanded JSON, even for local docs builds.
 * @param {string} sourcePath
 * @param {string} targetPath
 * @param {string} snippetsDir
 * @param {{ core: string, app: string }} versions
 */
export async function stageSignalExample(
    sourcePath,
    targetPath,
    snippetsDir,
    versions
) {
    const json = await format(JSON.stringify(signalExample), {
        parser: "json",
        tabWidth: 2,
    });
    await writeFile(
        targetPath.replace(/\.js$/, ".json"),
        preparePublishedExample("docs/tracks/signal.json", json, versions)
    );

    const dir = path.join(snippetsDir, "tracks");
    await mkdir(dir, { recursive: true });
    await copyFile(sourcePath, path.join(dir, "signal.js"));
    await writeFile(
        path.join(dir, "signal-options.md.inc"),
        await signalOptionsTable()
    );
}

async function signalOptionsTable() {
    // Use the same option names, types and prose as editor completions.
    const signalSource = new URL(
        "../packages/tracks/src/signal.js",
        import.meta.url
    );
    const source = ts.createSourceFile(
        signalSource.pathname,
        await readFile(signalSource, "utf8"),
        ts.ScriptTarget.Latest,
        true
    );
    const options = source.statements
        .flatMap((node) => node.jsDoc?.flatMap((doc) => doc.tags ?? []) ?? [])
        .find(
            (tag) =>
                ts.isJSDocTypedefTag(tag) && tag.name?.text === "SignalOptions"
        );
    if (!options || !ts.isJSDocTypeLiteral(options.typeExpression)) {
        throw new Error("Missing SignalOptions JSDoc properties");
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

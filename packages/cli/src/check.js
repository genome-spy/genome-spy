import { readFile, realpath } from "node:fs/promises";
import process from "node:process";
import { parentPort, workerData } from "node:worker_threads";
import Ajv from "ajv";
import { prepareLocalFiles, resolveLocalFile } from "./localFiles.js";
import {
    appendPointer,
    formatSchemaDiagnostics,
    indexOrigins,
} from "./specDiagnostics.js";
import {
    addDiagnostic,
    createReport,
    errorMessage,
    serializeReport,
} from "./report.js";

/** @typedef {import("./report.js").Stage} Stage */
/** @typedef {import("./report.js").Report} Report */
/** @typedef {import("@genome-spy/core/types/embedApi.js").SpecLocation} SpecLocation */

/**
 * @param {import("@genome-spy/core/types/embedApi.js").ViewHandle} root
 * @param {string} name
 */
function sampleRows(root, name) {
    const pending = [root];
    const matches = [];
    while (pending.length) {
        const view = pending.pop();
        if (view.name === name) matches.push(view);
        for (const child of view.children()) pending.push(child);
    }
    if (!matches.length)
        throw new Error("No authored view named " + JSON.stringify(name) + ".");
    if (matches.length > 1) {
        throw new Error(
            "Multiple views are named " +
                JSON.stringify(name) +
                ". Use a unique name."
        );
    }
    return { view: name, ...matches[0].data.read({ scope: "all", limit: 5 }) };
}

/** @param {{file: string, target: Report["target"], schemaOnly: boolean, view?: string}} options */
async function check({ file, target, schemaOnly, view }) {
    const report = createReport(target);
    /** @type {Stage} */
    let stage = "parse";
    /** @type {ReturnType<typeof prepareLocalFiles> | undefined} */
    let localFiles;
    /** @type {import("@genome-spy/core/types/headless.js").HeadlessResult | undefined} */
    let plot;
    /** @type {typeof import("@genome-spy/core/headless").getSpecErrorLocation | undefined} */
    let getSpecErrorLocation;

    /** @param {Stage} next */
    function begin(next) {
        stage = next;
        report.checks[next] = "running";
        parentPort.postMessage({
            checks: report.checks,
            package: report.package,
        });
    }

    /** @param {string} message @param {SpecLocation} [location] @param {string} [viewPath] */
    function diagnostic(message, location, viewPath) {
        addDiagnostic(report, {
            stage,
            message: localFiles
                ? message.replaceAll(localFiles.rootUrl, "")
                : message,
            file:
                location || stage === "parse" || stage === "schema"
                    ? file
                    : undefined,
            pointer:
                location && appendPointer(location.origin, location.path ?? []),
            view: viewPath,
        });
    }

    try {
        begin("parse");
        const root = await realpath(process.cwd());
        const entry = await resolveLocalFile(root, file, {
            allowAbsoluteAlias: true,
        });
        /** @type {unknown} */
        const input = JSON.parse(
            (await readFile(entry.canonical, "utf8")).replace(/^\uFEFF/, "")
        );
        report.checks.parse = "passed";

        begin("setup");
        let validate;
        let schema;
        try {
            const schemaUrl = new URL(
                import.meta.resolve(report.package.name + "/schema.json")
            );
            const manifest = JSON.parse(
                await readFile(new URL("../package.json", schemaUrl), "utf8")
            );
            report.package.version = manifest.version;
            schema = JSON.parse(await readFile(schemaUrl, "utf8"));
            validate = new Ajv.default({
                allErrors: true,
                strict: false,
                allowUnionTypes: true,
                verbose: true,
            }).compile(schema);
        } catch (error) {
            throw incompatiblePackage(report.package.name, error);
        }
        report.checks.setup = "passed";

        begin("schema");
        if (!validate(input)) {
            const errors = formatSchemaDiagnostics(
                validate.errors ?? [],
                schema
            );
            for (const { message, pointer } of errors) {
                diagnostic(message, { origin: pointer });
            }
            if (!errors.length) diagnostic("Invalid specification.");
            report.checks.schema = "failed";
            return report;
        }
        report.checks.schema = "passed";
        if (schemaOnly) return report;

        begin("runtime");
        const spec =
            /** @type {import("@genome-spy/core/spec/root.js").RootSpec} */ (
                input
            );
        try {
            localFiles = prepareLocalFiles(root, entry.location, spec.baseUrl);
        } catch (error) {
            diagnostic(errorMessage(error), { origin: "/baseUrl" });
            report.checks.runtime = "failed";
            return report;
        }
        let createHeadless;
        try {
            ({ createHeadless, getSpecErrorLocation } =
                await import("@genome-spy/core/headless"));
            if (!createHeadless || !getSpecErrorLocation) {
                throw new Error(
                    "The Core headless entry is missing the required APIs."
                );
            }
        } catch (error) {
            report.checks.runtime = "skipped";
            stage = "setup";
            throw incompatiblePackage(report.package.name, error);
        }

        const origins = indexOrigins(spec);
        plot = await createHeadless(spec, {
            baseUrl: localFiles.baseUrl,
            getSpecOrigin: (fragment) => origins.get(fragment),
        });
        await plot.whenPropagated();
        report.checks.runtime = "passed";

        begin("data");
        for (const entry of plot.dataLoading.getSnapshot()) {
            if (entry.status !== "error") continue;
            const location =
                entry.errorLocation ??
                (entry.origin === undefined
                    ? undefined
                    : { origin: entry.origin });
            diagnostic(
                entry.message ?? "Data loading failed.",
                location,
                entry.viewPath
            );
        }
        report.checks.data = report.diagnostics.length ? "failed" : "passed";

        if (view !== undefined && !report.diagnostics.length) {
            begin("view");
            report.sample = sampleRows(plot.views.root(), view);
            report.checks.view = "passed";
        }
    } catch (error) {
        diagnostic(errorMessage(error), getSpecErrorLocation?.(error));
        report.checks[stage] = "failed";
    } finally {
        try {
            plot?.finalize();
        } finally {
            await localFiles?.close();
        }
    }
    return report;
}

/** @param {string} packageName @param {unknown} error */
function incompatiblePackage(packageName, error) {
    return new Error(
        "Install a compatible " +
            packageName +
            " package. " +
            errorMessage(error),
        { cause: error }
    );
}

// Serialize here so a single wide row cannot send an unbounded worker message.
const report = await check(workerData);
parentPort.postMessage(JSON.parse(serializeReport(report)));

#!/usr/bin/env node
import process from "node:process";
import { parseArgs } from "node:util";
import { Worker } from "node:worker_threads";
import {
    addDiagnostic,
    createReport,
    errorMessage,
    parseTarget,
    serializeReport,
} from "./report.js";

const DEFAULT_TIMEOUT_MS = 60_000;
const checkUsage =
    "Usage: genomespy check <spec.json> [--target core|app] [--schema-only] [--json] [--view NAME] [--timeout-ms N]";
const usage =
    checkUsage +
    "\n       genomespy dev <spec.json> [--target core|app] [--port N] [--allow PATH]...";

/** @typedef {import("./report.js").Report} Report */
/** @typedef {import("./report.js").Target} Target */
/** @typedef {{file: string, target: Target, schemaOnly: boolean, view?: string, timeout: number}} CheckOptions */
/** @typedef {{checks: Report["checks"], package: Report["package"]}} Progress */

/** @param {string[]} args */
async function main(args) {
    if (!args.length || args[0] === "--help" || args[0] === "-h") {
        process.stdout.write(usage + "\n");
        return 0;
    }

    if (args[0] === "dev") {
        const { runDev } = await import("./dev.js");
        return runDev(args.slice(1));
    }

    /** @type {Report} */
    let report;
    /** @type {CheckOptions} */
    let options;
    let json = args.includes("--json");
    let target = parseTarget();
    try {
        if (args[0] !== "check")
            throw new Error("Expected the check or dev command.");
        const { positionals, values } = parseArgs({
            args: args.slice(1),
            allowPositionals: true,
            options: {
                json: { type: "boolean" },
                target: { type: "string" },
                "schema-only": { type: "boolean" },
                view: { type: "string" },
                "timeout-ms": { type: "string" },
                help: { type: "boolean", short: "h" },
            },
        });
        if (values.help) {
            process.stdout.write(checkUsage + "\n");
            return 0;
        }
        json = values.json === true;
        target = parseTarget(values.target);
        const schemaOnly = target === "app" || values["schema-only"] === true;
        if (positionals.length !== 1) {
            throw new Error(
                "Provide one path to a GenomeSpy JSON specification."
            );
        }
        if (schemaOnly && values.view !== undefined) {
            throw new Error("--view requires a runtime check.");
        }
        if (values.view === "")
            throw new Error("Provide a view name after --view.");
        const timeout = Number(values["timeout-ms"] ?? DEFAULT_TIMEOUT_MS);
        if (
            !Number.isInteger(timeout) ||
            timeout < 1 ||
            timeout > 2_147_483_647
        ) {
            throw new Error(
                "--timeout-ms must be an integer from 1 to 2147483647."
            );
        }
        options = {
            file: positionals[0],
            target,
            schemaOnly,
            view: values.view,
            timeout,
        };
    } catch (error) {
        report = createReport(target);
        report.checks.setup = "failed";
        addDiagnostic(report, { stage: "setup", message: errorMessage(error) });
    }

    report ??= await runCheck(options);
    if (json) process.stdout.write(serializeReport(report) + "\n");
    else writeText(report);

    if (report.checks.setup === "failed") return 2;
    return report.diagnostics.length ? 1 : 0;
}

/** @param {CheckOptions} options @returns {Promise<Report>} */
async function runCheck(options) {
    let report = createReport(options.target);
    /** @type {Worker | undefined} */
    let worker;
    /** @type {ReturnType<typeof setTimeout>} */
    let timer;
    try {
        const checker = new Worker(new URL("./check.js", import.meta.url), {
            workerData: options,
            stdout: true,
        });
        worker = checker;
        // Core or one of its file readers may write to the console. Only the
        // main thread writes to stdout so --json always contains one report.
        checker.stdout.pipe(process.stderr, { end: false });

        await new Promise((resolve, reject) => {
            /** @param {Report | Progress} message */
            function receive(message) {
                if ("diagnostics" in message) {
                    report = message;
                    clearTimeout(timer);
                    resolve(undefined);
                } else Object.assign(report, message);
            }

            checker.on("message", receive);
            checker.once("error", reject);
            checker.once("exit", () => {
                reject(new Error("Checker exited before producing a report."));
            });
            timer = setTimeout(() => {
                checker.off("message", receive);
                const stage = activeStage(report);
                report.checks[stage] = "timed-out";
                addDiagnostic(report, {
                    stage,
                    message:
                        "Check timed out after " + options.timeout + " ms.",
                });
                resolve(undefined);
            }, options.timeout);
        });
    } catch (error) {
        const stage = activeStage(report);
        report.checks[stage] = "failed";
        addDiagnostic(report, { stage, message: errorMessage(error) });
    } finally {
        clearTimeout(timer);
        // Headless initialization cannot be cancelled while a fetch is pending.
        // Terminating its worker also releases the loopback listener on timeout.
        await worker?.terminate();
    }
    return report;
}

/** @param {Report} report */
function activeStage(report) {
    const stages = /** @type {import("./report.js").Stage[]} */ (
        Object.keys(report.checks)
    );
    return (
        stages.find((stage) => report.checks[stage] === "running") ?? "setup"
    );
}

/** @param {Report} report */
function writeText(report) {
    const version = report.package.version;
    if (version) {
        const name =
            report.target === "app" ? "GenomeSpy App " : "GenomeSpy Core ";
        process.stdout.write(name + version + "\n");
    }
    for (const diagnostic of report.diagnostics) {
        const location =
            [diagnostic.file, diagnostic.pointer].filter(Boolean).join(" ") ||
            diagnostic.view;
        process.stdout.write(
            diagnostic.stage +
                (location ? " (" + location + ")" : "") +
                ": " +
                diagnostic.message +
                "\n"
        );
    }
    if (!report.diagnostics.length) {
        process.stdout.write(
            report.checks.runtime === "skipped"
                ? "Entry document schema check passed. Runtime checks skipped.\n"
                : "Entry document schema and initial dataflow checks passed.\n"
        );
    }
    if (report.sample) {
        process.stdout.write("Loaded rows from " + report.sample.view + "\n");
        process.stdout.write(JSON.stringify(report.sample, null, 2) + "\n");
    }
    if (report.truncated) process.stdout.write("Report truncated.\n");
}

process.exitCode = await main(process.argv.slice(2));

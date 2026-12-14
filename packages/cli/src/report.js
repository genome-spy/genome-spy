import { Buffer } from "node:buffer";

export const TARGET_PACKAGES = {
    core: "@genome-spy/core",
    app: "@genome-spy/app",
};

/** @typedef {keyof typeof TARGET_PACKAGES} Target */

/** @param {string} [value] @returns {Target} */
export function parseTarget(value = "core") {
    if (value === "core" || value === "app") return value;
    throw new Error("--target must be core or app.");
}

const MAX_DIAGNOSTICS = 8;
const MAX_OUTPUT_BYTES = 64 * 1024;

/** @typedef {"parse" | "setup" | "schema" | "runtime" | "data" | "view"} Stage */
/** @typedef {"passed" | "failed" | "skipped" | "running" | "timed-out"} Outcome */
/**
 * @typedef {{
 *   stage: Stage,
 *   message: string,
 *   file?: string,
 *   pointer?: string,
 *   view?: string
 * }} Diagnostic
 */
/**
 * @typedef {{
 *   target: Target,
 *   schemaScope: "entry-document",
 *   package: {name: string, version: string | null},
 *   checks: Record<Stage, Outcome>,
 *   diagnostics: Diagnostic[],
 *   truncated: boolean,
 *   sample?: {view: string, rows: Record<string, unknown>[], truncated: boolean}
 * }} Report
 */

/** @param {Target} [target] @returns {Report} */
export function createReport(target = "core") {
    return {
        target,
        schemaScope: "entry-document",
        package: { name: TARGET_PACKAGES[target], version: null },
        checks: {
            parse: "skipped",
            setup: "skipped",
            schema: "skipped",
            runtime: "skipped",
            data: "skipped",
            view: "skipped",
        },
        diagnostics: [],
        truncated: false,
    };
}

/** @param {Report} report @param {Diagnostic} diagnostic */
export function addDiagnostic(report, diagnostic) {
    if (report.diagnostics.length >= MAX_DIAGNOSTICS) {
        report.truncated = true;
        return;
    }
    const { message, stage } = diagnostic;
    /** @type {Diagnostic} */
    const entry = { stage, message: message.slice(0, 1000) };
    report.truncated ||= entry.message !== message;
    for (const key of /** @type {const} */ (["file", "pointer", "view"])) {
        const value = diagnostic[key];
        if (value !== undefined) {
            if (value.length > 500) report.truncated = true;
            else entry[key] = value;
        }
    }
    report.diagnostics.push(entry);
}

/** @param {Report} report */
export function serializeReport(report) {
    const encode = () =>
        JSON.stringify(report, (_key, value) =>
            typeof value === "bigint" ? value.toString() : value
        );

    let json = encode();
    while (Buffer.byteLength(json) >= MAX_OUTPUT_BYTES) {
        report.truncated = true;
        if (report.sample?.rows.length) {
            report.sample.rows.pop();
            report.sample.truncated = true;
        } else if (report.sample) {
            delete report.sample;
        } else {
            report.diagnostics.pop();
        }
        json = encode();
    }
    return json;
}

/** @param {unknown} error */
export function errorMessage(error) {
    return error instanceof Error ? error.message : String(error);
}

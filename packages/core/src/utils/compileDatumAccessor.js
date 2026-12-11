import { missingFieldError } from "./specError.js";

let nextAccessorId = 0;

/**
 * Compiles a factory with literal field checks and direct datum accesses.
 * Independent compilations have unique source so engines cannot reuse feedback
 * across accessors for unrelated data sources with the same field names.
 *
 * @param {string} body
 * @param {Iterable<string>} fields Top-level properties required on every row.
 * @param {import("./specError.js").ErrorContext} [diagnostic]
 * @param {object} [context] Expression helper context used as `this`.
 * @returns {(globalObject?: Record<string, any>) => (datum?: import("../data/dataReadout.js").Datum) => any}
 */
export default function compileDatumAccessor(
    body,
    fields,
    diagnostic,
    context
) {
    const checks = Array.from(fields, (field) => {
        const key = JSON.stringify(field);
        return `if (!(${key} in datum)) missingField(datum, ${key});`;
    }).join("\n");

    return Function(
        "missingField",
        "context",
        `"use strict";
        return function createAccessor(globalObject) {
            // accessor ${nextAccessorId++}
            return function accessDatum(datum) {
                ${checks}
                ${body}
            }${context ? ".bind(context)" : ""};
        };`
    )((/** @type {object} */ datum, /** @type {string} */ field) => {
        throw missingFieldError(field, Object.keys(datum), diagnostic);
    }, context);
}

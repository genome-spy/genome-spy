import { accessor, splitAccessPath } from "vega-util";
import compileDatumAccessor from "./compileDatumAccessor.js";
import { withReadError } from "./specError.js";

/**
 * Compiles a field path into literal property accesses, with Vega-compatible
 * accessor metadata. Only single-property paths receive presence validation.
 *
 * @param {string} fieldExpr
 * @param {string} [name]
 * @param {import("./specError.js").ErrorContext} [diagnostic]
 */
export function field(fieldExpr, name, diagnostic) {
    const path = splitAccessPath(fieldExpr);
    const fieldName = path.length === 1 ? path[0] : fieldExpr;
    const access = path.map((part) => `[${JSON.stringify(part)}]`).join("");
    const fn = compileDatumAccessor(
        `return datum${access};`,
        path.length === 1 ? path : [],
        diagnostic
    )();
    const read =
        path.length > 1 && typeof diagnostic === "function"
            ? withReadError(fn, diagnostic)
            : fn;
    return Object.assign(accessor(read, [fieldName], name ?? fieldName), {
        datumRoots: path.length
            ? new Set([path[0]])
            : /** @type {const} */ ("*"),
    });
}

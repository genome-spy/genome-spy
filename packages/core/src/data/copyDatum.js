import { splitAccessPath } from "vega-util";
import { UNIQUE_ID_KEY } from "./columnar/kernels/identifierAllocator.js";

/** @typedef {import("./dataReadout.js").Datum} Datum */
/** @typedef {import("../view/view.js").default} View */
/** @typedef {{children: Map<string, FieldTree>, whole?: boolean}} FieldTree */
/** @typedef {{root: FieldTree, named: boolean}} PublicFields */

/** @type {WeakMap<View, PublicFields>} */
const policies = new WeakMap();

/**
 * Read the effective encoding after locus rewriting. A selection can keep
 * the resulting field tree after the originating view has been removed.
 * @param {View} view
 * @returns {PublicFields | undefined} Undefined preserves the shipped API.
 */
export function getPublicFields(view) {
    const mode = view.context?.publicFieldPolicy;
    if (!mode) return;
    const cached = policies.get(view);
    if (cached) return cached;

    /** @type {FieldTree} */
    const root = { children: new Map() };
    /** @param {unknown} def */
    function collect(def) {
        if (Array.isArray(def)) return def.forEach(collect);
        if (!def || typeof def !== "object") return;
        if ("condition" in def) collect(def.condition);
        if (!("field" in def) || typeof def.field !== "string") return;

        let node = root;
        for (const key of splitAccessPath(def.field)) {
            if (!node.children.has(key))
                node.children.set(key, { children: new Map() });
            node = node.children.get(key);
        }
        node.whole = true;
    }

    const encoding = view.getEncoding();
    if (encoding.retain === "*") root.whole = true;
    else Object.values(encoding).forEach(collect);
    const policy = { root, named: mode === "named" };
    policies.set(view, policy);
    return policy;
}

/**
 * Preserve missing properties and sparse indices. Define own properties
 * even for field names such as "__proto__".
 * @param {unknown} value
 * @param {FieldTree} node
 * @param {boolean} [named] Also include non-underscore roots.
 * @returns {unknown}
 */
function project(value, node, named = false) {
    if (node.whole || value === null || typeof value !== "object") return value;
    const result = Array.isArray(value) ? new Array(value.length) : {};
    const source = /** @type {Datum} */ (value);
    const keys = named ? Object.keys(source) : node.children.keys();
    for (const key of keys) {
        const child = node.children.get(key);
        const whole = named && !key.startsWith("_");
        if (!whole && !child) continue;
        if (
            !Object.hasOwn(value, key) ||
            (Array.isArray(result) && key === "length")
        )
            continue;
        Object.defineProperty(result, key, {
            value: whole ? source[key] : project(source[key], child),
            enumerable: true,
        });
    }
    return result;
}

/**
 * Select fields before detaching the result. Unrequested branches can be
 * large, and a shared physical table can contain another unit's fields.
 * @param {Datum} datum
 * @param {PublicFields} [policy]
 * @returns {Datum}
 */
export function copyDatum(datum, policy) {
    const row = /** @type {Datum} */ (
        structuredClone(
            policy ? project(datum, policy.root, policy.named) : datum
        )
    );
    delete row[UNIQUE_ID_KEY];
    return row;
}

/**
 * Mark hits and record selections historically return shallow snapshots.
 * @param {Datum} datum
 * @param {PublicFields} [policy]
 */
export function copyInteractionDatum(datum, policy) {
    if (policy) return copyDatum(datum, policy);
    const row = { ...datum };
    delete row[UNIQUE_ID_KEY];
    return row;
}

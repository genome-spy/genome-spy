import { splitAccessPath } from "vega-util";
import { UNIQUE_ID_KEY } from "./columnar/kernels/identifierAllocator.js";

/** @typedef {import("./dataReadout.js").Datum} Datum */
/** @typedef {import("../view/view.js").default} View */
/** @typedef {{children: Map<string, FieldTree>, whole?: boolean}} FieldTree */
/** @typedef {{root: FieldTree, named: boolean}} PublicFields */

/** @type {WeakMap<View, PublicFields>} */
const policies = new WeakMap();
/** @type {typeof policies} */
const tooltipPolicies = new WeakMap();

/**
 * Read the effective encoding after locus rewriting. A selection can keep
 * the resulting field tree after the originating view has been removed.
 * @param {View} view
 * @param {boolean} [tooltip] Omit fields retained solely for programmatic access.
 * @returns {PublicFields}
 */
export function getPublicFields(view, tooltip = false) {
    const cache = tooltip ? tooltipPolicies : policies;
    const cached = cache.get(view);
    if (cached) return cached;

    /** @type {FieldTree} */
    const root = { children: new Map() };
    const encoding = view.getEncoding();
    const mark = "mark" in view.spec ? view.spec.mark : undefined;
    const raster = (typeof mark === "object" ? mark.type : mark) === "raster";

    /** @param {unknown} def @param {string} channel */
    function collect(def, channel) {
        if (Array.isArray(def))
            return def.forEach((item) => collect(item, channel));
        if (!def || typeof def !== "object") return;
        if ("condition" in def) collect(def.condition, channel);
        let path;
        if (raster && "dimension" in def && typeof def.dimension === "string")
            path = ["dimensions", def.dimension];
        else if ("field" in def && typeof def.field === "string") {
            path = splitAccessPath(def.field);
            if (!path.length)
                throw new Error("Empty field path in encoding." + channel);
            if (
                raster &&
                (channel === "color" ||
                    channel === "opacity" ||
                    channel === "tooltip")
            )
                path.unshift("fields");
        } else return;

        let node = root;
        for (const key of path) {
            if (!node.children.has(key))
                node.children.set(key, { children: new Map() });
            node = node.children.get(key);
        }
        node.whole = true;
    }

    if (!tooltip && encoding.retain === "*") root.whole = true;
    else
        for (const [channel, def] of Object.entries(encoding))
            if (!tooltip || channel !== "retain") collect(def, channel);
    const policy = { root, named: view.context.publicFieldPolicy === "named" };
    cache.set(view, policy);
    if (!encoding.retain) tooltipPolicies.set(view, policy);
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
 * Project a record before cloning, or narrow an already detached record
 * for tooltip rows without copying the same subtrees twice.
 * @param {Datum} datum
 * @param {PublicFields} [policy]
 * @param {object} [cellFields] Tile arrays flattened to scalars on a raster cell.
 * @returns {Datum}
 */
export function projectDatum(datum, policy, cellFields) {
    if (!policy || policy.root.whole) return datum;
    if (cellFields) {
        const children = new Map(policy.root.children);
        const fields = children.get("fields");
        for (const key of Object.keys(cellFields)) {
            const field = fields?.whole ? fields : fields?.children.get(key);
            if (field) children.set(key, field);
            else children.delete(key);
        }
        policy = { root: { children }, named: policy.named };
    }
    return /** @type {Datum} */ (project(datum, policy.root, policy.named));
}

/** @param {Datum} datum @param {PublicFields} [policy] @param {object} [cellFields] */
export function copyDatum(datum, policy, cellFields) {
    const row = structuredClone(projectDatum(datum, policy, cellFields));
    delete row[UNIQUE_ID_KEY];
    return row;
}

/**
 * Named interaction snapshots preserve nested references.
 * @param {Datum} datum
 * @param {PublicFields} [policy]
 * @param {object} [cellFields]
 */
export function copyInteractionDatum(datum, policy, cellFields) {
    if (policy && !policy.named) return copyDatum(datum, policy, cellFields);
    const row = { ...projectDatum(datum, policy, cellFields) };
    delete row[UNIQUE_ID_KEY];
    return row;
}

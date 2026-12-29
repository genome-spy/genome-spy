/**
 * @typedef {object} MeasurementPass
 * @prop {Map<object, Map<string, unknown>>} cache
 * @prop {import("../../types/viewContext.js").default} [context]
 * @prop {string} [changed]
 */

/** @type {MeasurementPass | undefined} */
let pass;

/**
 * Direct size queries share the current cache. Each layout traversal gets a
 * fresh one and can retry if a plot size expression changes its own inputs.
 * @template T
 * @param {() => T} read
 * @param {import("../../types/viewContext.js").default} [context]
 */
export function withMeasurements(read, context) {
    if (pass && !context) return read();
    const previous = pass;
    try {
        for (let i = 0; i < 5; i++) {
            pass = { context, cache: new Map() };
            const result = read();
            if (pass.changed === undefined) return result;
        }
        throw new Error("Layout did not settle for " + pass.changed);
    } finally {
        pass = previous;
    }
}

/** Discard intermediate measurements after a sizing input changes during layout. */
export function refreshMeasurements() {
    pass?.cache.clear();
}

/**
 * @template T
 * @param {object} owner
 * @param {string} key
 * @param {() => T} read
 * @returns {T}
 */
export function measure(owner, key, read) {
    if (!pass) return withMeasurements(() => measure(owner, key, read));
    let values = pass.cache.get(owner);
    if (!values) {
        values = new Map();
        pass.cache.set(owner, values);
    }
    const previous = /** @type {T | undefined} */ (values.get(key));
    if (previous !== undefined) return previous;

    const value = read();
    values.set(key, value);
    return value;
}

/** Fold changes from plot size expressions into the current traversal.
 * @param {import("../view.js").default} view
 */
export function requestReflow(view) {
    refreshMeasurements();
    if (pass?.context === view.context) pass.changed = view.name;
    else view.context.requestLayoutReflow();
}

/** @type {Map<object, Map<string, unknown>> | undefined} */
let measurements;

/**
 * Share measurements within one synchronous traversal or direct size query.
 * @template T
 * @param {() => T} read
 */
export function withMeasurements(read) {
    if (measurements) return read();
    measurements = new Map();
    try {
        return read();
    } finally {
        measurements = undefined;
    }
}

/** Discard intermediate measurements after a sizing input changes during layout. */
export function refreshMeasurements() {
    measurements?.clear();
}

/**
 * @template T
 * @param {object} owner
 * @param {string} key
 * @param {() => T} read
 * @returns {T}
 */
export function measure(owner, key, read) {
    if (!measurements) return withMeasurements(() => measure(owner, key, read));
    let values = measurements.get(owner);
    if (!values) {
        values = new Map();
        measurements.set(owner, values);
    }
    const previous = /** @type {T | undefined} */ (values.get(key));
    if (previous !== undefined) return previous;

    const value = read();
    values.set(key, value);
    return value;
}

/** @type {{context: import("../../types/viewContext.js").default, changed?:string}} */
let pass;

/** Fold changes from plot size expressions into the current traversal.
 * @param {import("../view.js").default} view
 */
export function requestReflow(view) {
    refreshMeasurements();
    if (pass?.context === view.context) pass.changed = view.name;
    else view.context.requestLayoutReflow();
}

/** @template T @param {import("../../types/viewContext.js").default} context @param {()=>T} arrange */
export function settleMeasurements(context, arrange) {
    const previous = pass;
    try {
        for (let i = 0; i < 5; i++) {
            pass = { context };
            const result = withMeasurements(arrange);
            if (pass.changed === undefined) return result;
        }
        throw new Error("Layout did not settle for " + pass.changed);
    } finally {
        pass = previous;
    }
}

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

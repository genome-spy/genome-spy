export const pending = Object.freeze(
    /** @type {const} */ ({ status: "pending" })
);

/** @param {symbol} origin @param {unknown} error @param {number} revision @returns {import("./graph.js").Failure} */
export function failed(origin, error, revision) {
    return Object.freeze({ status: "failed", origin, error, revision });
}

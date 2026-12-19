export const pending = Object.freeze(
    /** @type {const} */ ({ status: "pending" })
);

/** @param {symbol} origin @param {unknown} error @param {number} revision @returns {import("./graph.js").Failure} */
export function failed(origin, error, revision) {
    return Object.freeze({ status: "failed", origin, error, revision });
}

/**
 * Only a successful snapshot may survive while the current input is
 * unsettled. Apply the same rule to nested work and local projections.
 * @param {import("./graph.js").Result | undefined} result
 */
export function displayable(result) {
    return result?.status === "ready" ? result : pending;
}

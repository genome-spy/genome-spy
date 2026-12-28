import { toCoordinate } from "../utils/coordinate.js";

/**
 * @typedef {object} ViewportConstraint
 * @property {"x" | "y"} channel
 * @property {[number, number]} domain
 * @property {import("../types/encoder.js").Accessor} accessor
 * @property {import("../types/encoder.js").Accessor} [accessor2]
 * @property {import("../spec/scale.js").ViewportDomainRef["mode"]} [mode]
 */

/**
 * @param {ViewportConstraint} constraint
 * @returns {ViewportConstraint}
 */
export function normalizeViewportConstraint(constraint) {
    const start = Math.min(constraint.domain[0], constraint.domain[1]);
    const end = Math.max(constraint.domain[0], constraint.domain[1]);
    return { ...constraint, domain: [start, end] };
}

/**
 * @param {import("./dataReadout.js").Datum} datum
 * @param {ViewportConstraint} constraint
 */
export function matchesViewport(datum, constraint) {
    const value = constraint.accessor(datum);
    return matchesViewportValues(
        value,
        constraint.accessor2 ? constraint.accessor2(datum) : value,
        constraint
    );
}

/**
 * @param {import("../spec/channel.js").Scalar} value
 * @param {import("../spec/channel.js").Scalar} value2
 * @param {Pick<ViewportConstraint, "domain" | "mode">} constraint
 */
export function matchesViewportValues(value, value2, constraint) {
    const a = toCoordinate(value);
    const b = toCoordinate(value2);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return false;

    const [lo, hi] = constraint.domain;
    const start = Math.min(a, b);
    const end = Math.max(a, b);
    if (constraint.mode === "contain") return start >= lo && end <= hi;
    return start === end ? start >= lo && start <= hi : start < hi && end > lo;
}

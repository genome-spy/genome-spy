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
    const interval = readInterval(value, value2);
    if (!interval) {
        return false;
    }

    const [lo, hi] = constraint.domain;
    if (constraint.mode === "contain") {
        return interval.start >= lo && interval.end <= hi;
    }

    return interval.start === interval.end
        ? interval.start >= lo && interval.start <= hi
        : interval.start < hi && interval.end > lo;
}

/**
 * @param {import("../spec/channel.js").Scalar} value
 * @param {import("../spec/channel.js").Scalar} value2
 * @returns {{ start: number, end: number } | undefined}
 */
function readInterval(value, value2) {
    const numericValue = toCoordinate(value);
    const numericValue2 = toCoordinate(value2);
    if (!Number.isFinite(numericValue) || !Number.isFinite(numericValue2)) {
        return undefined;
    }

    return {
        start: Math.min(numericValue, numericValue2),
        end: Math.max(numericValue, numericValue2),
    };
}

import { getScalePositionAdjustment } from "./scalePosition.js";

/**
 * @typedef {((value: any) => number) & Pick<import("./scalePosition.js").LayoutScale, "type" | "step" | "bandwidth">} DisplaceScale
 *
 * @typedef {object} DisplaceViewport
 * @prop {DisplaceScale} xScale
 * @prop {DisplaceScale} yScale
 * @prop {number} xAxisLength
 * @prop {number} yAxisLength
 */

/** @param {DisplaceViewport} viewport */
export function createDisplace2DViewport({
    xScale,
    yScale,
    xAxisLength,
    yAxisLength,
}) {
    const xAdjustment = getScalePositionAdjustment(xScale);
    const yAdjustment = getScalePositionAdjustment(yScale);
    return {
        x: (/** @type {any} */ value) =>
            (xScale(value) + xAdjustment) * xAxisLength,
        y: (/** @type {any} */ value) =>
            (1 - yScale(value) - yAdjustment) * yAxisLength,
        contains: (/** @type {number} */ x, /** @type {number} */ y) =>
            x >= 0 && x <= xAxisLength && y >= 0 && y <= yAxisLength,
    };
}

/** @param {any} key */
export function validateDisplace2DKey(key) {
    if (
        typeof key != "string" &&
        !(typeof key == "number" && Number.isFinite(key))
    ) {
        throw new Error("displace2d keys must be strings or finite numbers.");
    }
}

/** @param {number} halfLife */
export function validateAnimationHalfLife(halfLife) {
    if (!Number.isFinite(halfLife) || halfLife <= 0) {
        throw new Error(
            "displace2d animationHalfLife must be positive and finite."
        );
    }
    return halfLife;
}

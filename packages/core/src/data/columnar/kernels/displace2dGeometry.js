import { getScalePositionAdjustment } from "./scalePosition.js";

/**
 * @typedef {((value: any) => number) & Pick<import("./scalePosition.js").LayoutScale, "type" | "step" | "bandwidth">} DisplaceScale
 *
 * @typedef {object} DisplaceViewport
 * @prop {DisplaceScale} xScale
 * @prop {DisplaceScale} yScale
 * @prop {number} xAxisLength
 * @prop {number} yAxisLength
 * @prop {boolean} [triangle]
 */

/** @param {DisplaceViewport} viewport */
export function createDisplace2DViewport({
    xScale,
    yScale,
    xAxisLength,
    yAxisLength,
    triangle,
}) {
    const xAdjustment = triangle ? 0 : getScalePositionAdjustment(xScale);
    const yAdjustment = getScalePositionAdjustment(yScale);
    const roundMidpoint = xScale.type === "locus" || xScale.type === "index";
    return {
        x: (/** @type {any} */ x, /** @type {any} */ y) => {
            if (triangle) {
                if (!Number.isFinite(x) || !Number.isFinite(y)) return NaN;
                x = (x + y) / 2;
                if (roundMidpoint) x = Math.floor(x);
            }
            return (xScale(x) + xAdjustment) * xAxisLength;
        },
        y: (/** @type {any} */ x, /** @type {any} */ y) => {
            if (triangle) {
                if (!Number.isFinite(x) || !Number.isFinite(y)) return NaN;
                y -= x;
            }
            return (1 - yScale(y) - yAdjustment) * yAxisLength;
        },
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

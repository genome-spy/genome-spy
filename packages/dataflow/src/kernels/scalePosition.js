/** @typedef {{position: (value: any, band?: number, end?: boolean) => number}} GapMapping */
/** @typedef {{getChromosome: (name: string) => {continuousStart: number, continuousEnd: number}}} LayoutGenome */
/** @typedef {((value: any) => number) & {type: string, domain?: () => number[], invert?: (value: number) => number, bandwidth?: () => number, step?: () => number, gapMapping?: (extent: number) => GapMapping | undefined, genome?: () => LayoutGenome}} LayoutScale */
/** @typedef {{scale: LayoutScale, axisLength: number}} AxisGeometry */

/**
 * Returns the unit-coordinate adjustment for placement within a discrete scale
 * band. Continuous scales need no adjustment.
 *
 * @param {LayoutScale} scale
 * @param {number} [band]
 */
export function getScalePositionAdjustment(scale, band = 0.5) {
    if (scale.type == "band" || scale.type == "point") {
        const discreteScale = /** @type {{ bandwidth: () => number }} */ (
            /** @type {unknown} */ (scale)
        );
        return discreteScale.bandwidth() * band;
    } else if (scale.type == "index" || scale.type == "locus") {
        const genomicScale =
            /** @type {{ step: () => number, bandwidth: () => number }} */ (
                /** @type {unknown} */ (scale)
            );
        const signedBandwidth =
            Math.sign(genomicScale.step()) * genomicScale.bandwidth();
        return signedBandwidth * band;
    } else {
        return 0;
    }
}

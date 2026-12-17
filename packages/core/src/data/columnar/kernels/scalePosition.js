/** @typedef {{position: (value: any, band?: number, end?: boolean) => number}} GapMapping */
/** @typedef {{getChromosome: (name: string) => {continuousStart: number, continuousEnd: number}}} LayoutGenome */
/** @typedef {((value: any) => number) & {type: string, domain?: () => number[], invert?: (value: number) => number, bandwidth?: () => number, step?: () => number, gapMapping?: (extent: number) => GapMapping | undefined, genome?: () => LayoutGenome}} LayoutScale */
/** @typedef {{scale: LayoutScale, axisLength: number}} AxisGeometry */

/**
 * Returns the unit-coordinate adjustment for placement within a discrete scale
 * band. Continuous scales need no adjustment.
 *
 * @param {Pick<LayoutScale, "type" | "step" | "bandwidth">} scale
 * @param {number} [band]
 */
export function getScalePositionAdjustment(scale, band = 0.5) {
    if (scale.type == "band" || scale.type == "point") {
        return scale.bandwidth() * band;
    } else if (scale.type == "index" || scale.type == "locus") {
        return Math.sign(scale.step()) * scale.bandwidth() * band;
    } else {
        return 0;
    }
}

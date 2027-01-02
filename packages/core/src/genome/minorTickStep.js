/**
 * Subdivide decimal 1/2/5 steps into whole positions. A step of 20
 * divides into four intervals of 5, while 10 and 50 divide into five.
 * @param {number} step
 * @param {number} [divisions]
 */
export default function minorTickStep(step, divisions) {
    if (divisions !== undefined) {
        if (!Number.isInteger(divisions) || divisions < 2 || divisions > 100) {
            throw new Error(
                "minorTickDivisions must be an integer from 2 to 100."
            );
        }
        // Equal whole-position intervals must also land on the next major tick.
        while (divisions > 1 && step % divisions) divisions--;
        return step / divisions;
    }

    if (step <= 2) return 1;
    return step / (step === 2 * 10 ** Math.floor(Math.log10(step)) ? 4 : 5);
}

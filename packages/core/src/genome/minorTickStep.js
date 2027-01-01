/**
 * Subdivide decimal 1/2/5 steps into whole positions. A step of 20
 * divides into four intervals of 5, while 10 and 50 divide into five.
 * @param {number} step
 */
export default function minorTickStep(step) {
    if (step <= 2) return 1;
    return step / (step === 2 * 10 ** Math.floor(Math.log10(step)) ? 4 : 5);
}

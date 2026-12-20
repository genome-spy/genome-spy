/** @typedef {{start:number,stop:number,step:number,as:string}} Sequence */

/**
 * Repeated addition preserves the endpoint behavior of fractional steps.
 * @param {Sequence} sequence
 */
export function sequenceBlock({ start, stop, step, as }) {
    if (
        !Number.isFinite(stop) ||
        !Number.isFinite(start) ||
        !Number.isFinite(step) ||
        step <= 0
    )
        throw Error("A sequence needs finite bounds and a positive step.");

    const values = [];
    for (let x = start; x < stop; x += step) {
        if (x + step === x)
            throw Error("Sequence step is too small to advance.");
        values.push(x);
    }

    return {
        length: values.length,
        columns: { [as]: values },
        file: { type: /** @type {const} */ ("file") },
    };
}

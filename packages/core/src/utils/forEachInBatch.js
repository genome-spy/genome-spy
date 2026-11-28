let nextLoopId = 0;

/**
 * Iterate a dense batch with an independent callback call site for large data.
 * This lets the JIT inline a batch's accessors instead of sharing polymorphic
 * feedback between unrelated fields/scales. WebGL's ArrayBuilder similarly
 * specializes large-data loops; small batches avoid compilation overhead.
 *
 * @template T
 * @param {T[]} data
 * @param {(datum: T, index: number) => void} visit
 * @param {number} [start]
 * @param {number} [end]
 */
export default function forEachInBatch(
    data,
    visit,
    start = 0,
    end = data.length
) {
    if (end - start > 10000) {
        Function(
            "data",
            "visit",
            "start",
            "end",
            `
            // batch loop ${nextLoopId++}
            for (let i = start; i < end; i++) {
                visit(data[i], i);
            }
        `
        )(data, visit, start, end);
    } else {
        for (let i = start; i < end; i++) {
            visit(data[i], i);
        }
    }
}

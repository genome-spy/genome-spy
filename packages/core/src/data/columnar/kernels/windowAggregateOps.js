import { bisectLeft, quantileSorted } from "d3-array";

/**
 * Compatibility note: this module follows the aggregate portion of Vega's
 * Window contract. Its sliding-state structure and aggregate semantics are
 * adapted from Vega's WindowState and AggregateOps sources:
 * https://github.com/vega/vega/blob/main/packages/vega-transforms/src/util/WindowState.js
 * https://github.com/vega/vega/blob/main/packages/vega-transforms/src/util/AggregateOps.js
 *
 * The state is purpose-built for GenomeSpy's buffered partitions and supported
 * aggregate-operation subset; it is not Vega's incremental tuple-store code.
 *
 * TODO: Add Vega aggregate operations not yet supported by GenomeSpy:
 * values, missing, product, average, variancep, stdev, stdevp, stderr,
 * distinct, ci0, ci1, argmin, argmax, exponential, and exponentialb.
 */

const ORDERED_OPS = new Set(["min", "max", "q1", "median", "q3"]);
const MOMENT_OPS = new Set(["mean", "variance"]);

/**
 * @typedef {import("../../../spec/transform.js").AggregateOp} AggregateOp
 * @typedef {Exclude<AggregateOp, "count">} FieldAggregateOp
 * @typedef {{ op: FieldAggregateOp, resultIndex: number }} AggregateResult
 */

/**
 * @typedef {{ starts: number[], stops: number[] }} AggregateBounds
 */

/**
 * @template Row
 * @typedef {(rows: ArrayLike<Row> & Iterable<Row>, bounds: AggregateBounds, results: any[][]) => void} AggregatePartitionEvaluator
 */

/** @typedef {(state: WindowAggregateState<any>) => any} AggregateValueReader */

/** @type {Record<FieldAggregateOp, AggregateValueReader>} */
const aggregateReaders = {
    valid: (state) => state.valid,
    sum: (state) =>
        state.valid ? (state.exceptionalValue() ?? state.sum) : undefined,
    min: (state) => (state.valid ? state.values[0] : undefined),
    max: (state) =>
        state.valid ? state.values[state.values.length - 1] : undefined,
    mean: (state) => (state.valid ? state.frameMean() : undefined),
    q1: (state) => (state.valid ? state.q1() : undefined),
    median: (state) => (state.valid ? state.median() : undefined),
    q3: (state) => (state.valid ? state.q3() : undefined),
    variance: (state) =>
        state.valid > 1
            ? state.nonFinite
                ? NaN
                : state.m2 / (state.valid - 1)
            : undefined,
};

export const WINDOW_AGGREGATE_OPS = new Set([
    "count",
    ...Object.keys(aggregateReaders),
]);

/**
 * Prepares an evaluator for the requested frames of an aggregate field group.
 * A whole-partition aggregate requests a single frame.
 * @template Row
 *
 * @param {(row: Row) => any} accessor
 * @param {AggregateResult[]} results
 */
export function createAggregatePartitionEvaluator(accessor, results) {
    const ops = results.map(({ op }) => op);
    const resultIndices = results.map(({ resultIndex }) => resultIndex);
    const readers = ops.map((op) => {
        if (!Object.hasOwn(aggregateReaders, op)) {
            throw new Error(`Unsupported aggregate window operation: ${op}`);
        }
        return aggregateReaders[op];
    });
    const state = new WindowAggregateState(accessor, ops);

    return /** @type {AggregatePartitionEvaluator<Row>} */ (
        (rows, bounds, output) => {
            const starts = bounds.starts;
            const stops = bounds.stops;

            // Frame boundaries are monotonic. These endpoints imply that
            // every requested frame covers the whole partition.
            const wholePartition =
                starts[starts.length - 1] === 0 && stops[0] === rows.length;
            state.reset(wholePartition);
            if (wholePartition) {
                for (const row of rows) {
                    state.add(row);
                }
                if (state.values.length > 1) {
                    // Stable sorting after reversing preserves the tie order
                    // of left insertion, which is observable for signed zeros.
                    state.values
                        .reverse()
                        .sort(
                            (a, b) =>
                                a - b ||
                                Number(Number.isNaN(a)) -
                                    Number(Number.isNaN(b))
                        );
                }
                for (let i = 0; i < readers.length; i++) {
                    output[resultIndices[i]].fill(readers[i](state));
                }
                return;
            }

            let start = 0;
            let stop = 0;

            for (let index = 0; index < starts.length; index++) {
                const nextStart = starts[index];
                const nextStop = stops[index];
                // A forward frame can skip rows that never entered the state.
                if (nextStart > stop) {
                    state.reset(false);
                    start = stop = nextStart;
                }
                while (start < nextStart) {
                    state.remove(rows[start++]);
                }
                while (stop < nextStop) {
                    state.add(rows[stop++]);
                }

                for (let i = 0; i < readers.length; i++) {
                    output[resultIndices[i]][index] = readers[i](state);
                }
            }
        }
    );
}

/**
 * Maintains aggregate state while a window frame moves through one partition.
 * Rows enter and leave each state once per boundary movement, avoiding a
 * full-frame scan for every output row.
 * @template Row
 */
export class WindowAggregateState {
    /** @type {(row: Row) => any} */
    accessor;

    /** @type {boolean} */
    needsSum;

    /** @type {boolean} */
    needsMoments;

    /** @type {boolean} */
    needsOrderedValues;

    /** @type {number} */
    valid;

    /** @type {number} */
    sum;

    /** @type {number} */
    mean;

    /** @type {number} */
    m2;

    nonFinite = 0;
    lastWasNonFinite = false;
    positive = 0;
    negative = 0;

    // TODO: Use an ordered multiset if large moving frames make splice-based
    // updates a bottleneck.
    /** @type {number[]} */
    values = [];

    /** @type {boolean} */
    wholePartition;

    /**
     * @param {(row: Row) => any} accessor
     * @param {string[]} ops
     */
    constructor(accessor, ops) {
        this.accessor = accessor;
        this.needsSum = ops.includes("sum");
        this.needsMoments = ops.some((op) => MOMENT_OPS.has(op));
        this.needsOrderedValues = ops.some((op) => ORDERED_OPS.has(op));
        this.reset(false);
    }

    /** @param {boolean} wholePartition */
    reset(wholePartition) {
        this.wholePartition = wholePartition;
        this.valid = 0;
        this.nonFinite = this.positive = this.negative = 0;
        this.sum = 0;
        this.mean = 0;
        this.m2 = 0;
        this.values.length = 0;
    }

    // Subtracting infinities or coerced NaNs cannot undo their contribution.
    // Count them separately so the finite state survives their departure.
    /** @param {number} value @param {number} change */
    trackNonFinite(value, change) {
        this.nonFinite += change;
        if (value === Infinity) this.positive += change;
        if (value === -Infinity) this.negative += change;
    }

    frameMean() {
        if (!this.nonFinite) return this.mean;
        // Welford yields infinity only when it is the last valid input.
        // Another update after it makes the mean NaN.
        return this.nonFinite === 1 && this.lastWasNonFinite
            ? this.exceptionalValue()
            : NaN;
    }

    exceptionalValue() {
        if (!this.nonFinite) return;
        if (this.positive === this.nonFinite) return Infinity;
        if (this.negative === this.nonFinite) return -Infinity;
        return NaN;
    }

    /** @param {Row} datum */
    add(datum) {
        const value = this.accessor(datum);
        if (value == null || value === "" || Number.isNaN(value)) {
            return;
        }

        this.valid += 1;
        if (!this.needsSum && !this.needsMoments && !this.needsOrderedValues) {
            return;
        }

        const numericValue = +value;
        if (this.needsOrderedValues) {
            if (this.wholePartition) {
                this.values.push(numericValue);
            } else {
                this.values.splice(
                    bisectLeft(this.values, numericValue),
                    0,
                    numericValue
                );
            }
        }
        if (!this.wholePartition && !Number.isFinite(numericValue)) {
            this.lastWasNonFinite = true;
            this.trackNonFinite(numericValue, 1);
            return;
        }
        if (this.needsSum) {
            this.sum += numericValue;
        }
        if (this.needsMoments) {
            this.lastWasNonFinite = false;
            const delta = numericValue - this.mean;
            this.mean += delta / (this.valid - this.nonFinite);
            this.m2 += delta * (numericValue - this.mean);
        }
    }

    /** @param {Row} datum */
    remove(datum) {
        const value = this.accessor(datum);
        if (value == null || value === "" || Number.isNaN(value)) {
            return;
        }

        this.valid -= 1;
        if (!this.needsSum && !this.needsMoments && !this.needsOrderedValues) {
            return;
        }

        const numericValue = +value;
        if (this.needsOrderedValues) {
            if (Number.isNaN(numericValue)) {
                this.values.pop();
            } else {
                const index = bisectLeft(this.values, numericValue);
                if (this.values[index] !== numericValue) {
                    throw new Error("Window aggregate state is inconsistent.");
                }
                this.values.splice(index, 1);
            }
        }
        if (!Number.isFinite(numericValue)) {
            this.trackNonFinite(numericValue, -1);
            return;
        }
        if (this.needsSum) {
            this.sum -= numericValue;
        }
        if (this.needsMoments) {
            const count = this.valid - this.nonFinite;
            if (count) {
                const oldMean = this.mean;
                this.mean = (oldMean * (count + 1) - numericValue) / count;
                this.m2 -=
                    (numericValue - oldMean) * (numericValue - this.mean);
            } else {
                this.mean = 0;
                this.m2 = 0;
            }
        }
    }

    q1() {
        return quantileSorted(this.values, 0.25);
    }

    median() {
        return quantileSorted(this.values, 0.5);
    }

    q3() {
        return quantileSorted(this.values, 0.75);
    }
}

import {
    createAggregatePartitionEvaluator,
    WINDOW_AGGREGATE_OPS,
} from "./windowAggregateOps.js";
import {
    createWindowOperation,
    FIELDLESS_WINDOW_OPS,
    WINDOW_ONLY_OPS,
} from "./windowOps.js";

/** @typedef {import("../../../spec/transform.js").WindowParams | import("../../../spec/transform.js").JoinAggregateParams} Params */

/** @template Row @typedef {{frame: [number | null, number | null], sharedFrame: boolean, ignorePeers: boolean, needsFrame: boolean, needsPeerBounds: boolean, outputFields: string[], partitionEvaluators: PartitionEvaluator<Row>[]}} BoundWindow */

/**
 * @template Row
 * @typedef {(rows: ArrayLike<Row> & Iterable<Row>, bounds: PartitionBounds, results: any[][]) => void} PartitionEvaluator
 */

/**
 * @typedef {object} PartitionBounds
 * @prop {number[]} starts
 * @prop {number[]} stops
 * @prop {number[]} peerStarts
 * @prop {number[]} peerStops
 */

/**
 * @template Field
 * @typedef {object} AggregateGroup
 * @prop {Field} field
 * @prop {import("./windowAggregateOps.js").AggregateResult[]} results
 */

/**
 * @template Field
 * @typedef {<Row>(bindField: (field: Field) => (row: Row) => unknown) => PartitionEvaluator<Row>} PartitionBinder
 */

/**
 * Validate the spec once and prepare operations for facet-local field readers.
 * @template Field
 * @param {Params} params
 * @param {(field: string, index: number) => Field} prepareField
 */
export function prepareWindow(params, prepareField) {
    if (!Array.isArray(params.ops) || params.ops.length == 0) {
        throw new Error(
            'The "ops" property must contain at least one operation.'
        );
    }

    const windowParams = params.type == "window" ? params : undefined;
    validateAlignedArray("fields", params.fields, params.ops.length);
    validateAlignedArray("params", windowParams?.params, params.ops.length);
    validateAlignedArray("as", params.as, params.ops.length);

    /** @type {[number | null, number | null]} */
    const frame = windowParams
        ? (windowParams.frame ?? [null, 0])
        : [null, null];
    if (!Array.isArray(frame) || frame.length != 2) {
        throw new Error(
            'The "frame" property must contain exactly two offsets.'
        );
    }
    for (const value of frame) {
        if (
            value != null &&
            (!Number.isInteger(value) || !Number.isFinite(value))
        ) {
            throw new Error("Window frame offsets must be integers or null.");
        }
    }

    /** @type {PartitionBinder<Field>[]} */
    const binders = [];
    /** @type {Map<string, AggregateGroup<Field>>} */
    const aggregateGroups = new Map();
    /** @type {number[]} */
    const countResultIndices = [];
    const outputFields = [];
    let needsFrame = false;
    let needsPeerBounds = false;

    for (let resultIndex = 0; resultIndex < params.ops.length; resultIndex++) {
        const { as, kind, op, field, parameter } = operation(
            params,
            resultIndex
        );
        outputFields.push(as);
        needsFrame ||=
            kind === "aggregate" ||
            op === "first_value" ||
            op === "last_value" ||
            op === "nth_value";

        if (kind == "window") {
            const fieldless = FIELDLESS_WINDOW_OPS.has(op);
            needsPeerBounds ||= fieldless && op !== "row_number";
            const input = fieldless
                ? undefined
                : prepareField(field, resultIndex);
            binders.push((bindField) => {
                const evaluate = createWindowOperation(
                    /** @type {import("../../../spec/transform.js").WindowOnlyOp} */ (
                        op
                    ),
                    fieldless ? undefined : bindField(input),
                    parameter
                );
                return (rows, bounds, results) =>
                    evaluate(rows, bounds, results[resultIndex]);
            });
        } else if (op == "count") {
            countResultIndices.push(resultIndex);
        } else {
            let group = aggregateGroups.get(field);
            if (!group) {
                group = {
                    field: prepareField(field, resultIndex),
                    results: [],
                };
                aggregateGroups.set(field, group);
            }
            group.results.push({
                op: /** @type {import("./windowAggregateOps.js").FieldAggregateOp} */ (
                    op
                ),
                resultIndex,
            });
        }
    }

    const sharedFrame =
        frame[0] == null && frame[1] == null && binders.length == 0;
    if (countResultIndices.length) {
        const evaluateCount = createCountEvaluator(countResultIndices);
        binders.push(() => evaluateCount);
    }
    for (const { field, results } of aggregateGroups.values()) {
        binders.push((bindField) =>
            createAggregatePartitionEvaluator(bindField(field), results)
        );
    }

    const plan = {
        frame,
        sharedFrame,
        ignorePeers: windowParams?.ignorePeers ?? false,
        needsFrame,
        needsPeerBounds,
        outputFields,
    };
    return {
        outputFields,
        /**
         * @template Row
         * @param {(field: Field) => (row: Row) => unknown} bindField
         * @returns {BoundWindow<Row>}
         */
        bind(bindField) {
            const partitionEvaluators = binders.map((bind) => bind(bindField));
            return { ...plan, partitionEvaluators };
        },
    };
}

/**
 * @typedef {object} CompiledOperation
 * @prop {import("../../../spec/transform.js").WindowOp} op
 * @prop {"aggregate" | "window"} kind
 * @prop {string | null} field
 * @prop {number | null | undefined} parameter
 * @prop {string} as
 */

/**
 * @param {Params} params
 * @param {number} index
 * @returns {CompiledOperation}
 */
function operation(params, index) {
    const op = params.ops[index];
    const fieldName = params.fields?.[index] ?? null;
    const parameter =
        params.type == "window" ? params.params?.[index] : undefined;
    const kind = WINDOW_AGGREGATE_OPS.has(op)
        ? "aggregate"
        : params.type == "window" && WINDOW_ONLY_OPS.has(op)
          ? "window"
          : null;

    if (!kind) {
        throw new Error(`Unsupported ${params.type} operation: ${op}`);
    }

    const requiresField =
        kind == "window" ? !FIELDLESS_WINDOW_OPS.has(op) : op != "count";
    if (requiresField && fieldName == null) {
        throw new Error(`Window operation "${op}" requires a field.`);
    }
    if (op == "ntile" || op == "nth_value") {
        if (!Number.isInteger(parameter) || parameter <= 0) {
            throw new Error(
                `Window operation "${op}" requires a positive integer parameter.`
            );
        }
    } else if (parameter != null && !Number.isFinite(parameter)) {
        throw new Error(
            `Window operation "${op}" requires a numeric parameter.`
        );
    }

    const output = params.as?.[index];
    if (output != null && (typeof output != "string" || output.length == 0)) {
        throw new Error("Window output field names must be non-empty strings.");
    }

    return {
        op,
        kind,
        field: fieldName,
        parameter,
        as: windowOutputField(params, index),
    };
}

/**
 * @param {number[]} resultIndices
 * @returns {PartitionEvaluator<unknown>}
 */
function createCountEvaluator(resultIndices) {
    return (_rows, bounds, results) => {
        const resultArrays = resultIndices.map((index) => results[index]);
        const starts = bounds.starts;
        const stops = bounds.stops;

        for (let index = 0; index < starts.length; index++) {
            const count = stops[index] - starts[index];
            for (const result of resultArrays) {
                result[index] = count;
            }
        }
    };
}

/**
 * @param {string} name
 * @param {unknown[] | undefined} values
 * @param {number} length
 */
function validateAlignedArray(name, values, length) {
    if (values && values.length != length) {
        throw new Error(
            `The "${name}" property must contain one entry for every window operation.`
        );
    }
}

/** @param {Params} params @param {number} index */
export function windowOutputField(params, index) {
    const op = params.ops[index];
    const field = params.fields?.[index];
    return params.as?.[index] ?? (field == null ? op : `${op}_${field}`);
}

/**
 * @template Row
 * @param {ArrayLike<Row>} rows
 * @param {((a: Row, b: Row) => number) | undefined} comparator
 * @param {BoundWindow<Row>} plan
 * @returns {PartitionBounds}
 */
function createPartitionBounds(rows, comparator, plan) {
    const { frame, ignorePeers, needsFrame, needsPeerBounds } = plan;
    const needsPeers =
        needsPeerBounds || (comparator && needsFrame && !ignorePeers);
    const length = rows.length;
    const peerStarts = new Array(needsPeers ? length : 0);
    const peerStops = new Array(needsPeers ? length : 0);
    const starts = new Array(needsFrame ? length : 0);
    const stops = new Array(needsFrame ? length : 0);

    if (comparator) {
        // Live record accessors can affect later reads even without a peer output.
        let peerStart = 0;
        for (let index = 1; index <= length; index++) {
            if (
                index == length ||
                comparator(rows[peerStart], rows[index]) != 0
            ) {
                if (needsPeers) {
                    for (
                        let peerIndex = peerStart;
                        peerIndex < index;
                        peerIndex++
                    ) {
                        peerStarts[peerIndex] = peerStart;
                        peerStops[peerIndex] = index;
                    }
                }
                peerStart = index;
            }
        }
    } else if (needsPeers) {
        for (let index = 0; index < length; index++) {
            peerStarts[index] = index;
            peerStops[index] = index + 1;
        }
    }

    for (let index = 0; index < starts.length; index++) {
        let start = frame[0] == null ? 0 : clamp(index + frame[0], 0, length);
        let stop =
            frame[1] == null ? length : clamp(index + frame[1] + 1, 0, length);

        if (comparator && !ignorePeers) {
            if (start > 0 && start < length && peerStarts[start] != start) {
                start = peerStarts[start];
            }
            if (stop > 0 && stop < length) {
                stop = peerStops[stop - 1];
            }
        }
        if (start > stop) {
            stop = start;
        }

        starts[index] = start;
        stops[index] = stop;
    }

    return { starts, stops, peerStarts, peerStops };
}

/**
 * @param {number} value
 * @param {number} minimum
 * @param {number} maximum
 */
function clamp(value, minimum, maximum) {
    return Math.max(minimum, Math.min(value, maximum));
}

/**
 * Evaluate one sorted partition. Whole-partition aggregates need only one
 * frame and one result per operation.
 * @template Row
 * @param {ArrayLike<Row> & Iterable<Row>} rows
 * @param {BoundWindow<Row>} plan
 * @param {((a: Row, b: Row) => number) | undefined} comparator
 * @param {unknown[][]} [destination]
 */
export function evaluateWindow(rows, plan, comparator, destination) {
    const { outputFields, partitionEvaluators, sharedFrame } = plan;
    const bounds = sharedFrame
        ? { starts: [0], stops: [rows.length], peerStarts: [], peerStops: [] }
        : createPartitionBounds(rows, comparator, plan);
    const results =
        destination ??
        outputFields.map(() => new Array(sharedFrame ? 1 : rows.length));
    for (const evaluate of partitionEvaluators) evaluate(rows, bounds, results);
    return results;
}

/**
 * Reuse the frame bounds and result columns for single-row groups. The caller
 * must copy the results to the output columns before evaluating the next group.
 * @template Row
 * @param {BoundWindow<Row>} plan
 */
export function createSingletonWindowEvaluator(plan) {
    const bounds = createPartitionBounds({ length: 1 }, undefined, plan);
    const results = plan.outputFields.map(() => new Array(1));
    return (/** @type {Row[]} */ rows) => {
        for (const evaluate of plan.partitionEvaluators) {
            evaluate(rows, bounds, results);
        }
        return results;
    };
}

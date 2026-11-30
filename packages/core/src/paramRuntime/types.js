/**
 * `batchStable` means that every value change synchronously notifies
 * subscribers, allowing consumers to retain the value until the next
 * notification or explicit dataflow boundary.
 *
 * An expression parameter retains its bound definingExpression, including
 * when a transition or debounce delays publication of its value.
 *
 * @template T
 * @typedef {{
 *   id: string,
 *   name: string,
 *   kind: "base" | "derived" | "selection",
 *   rank?: number,
 *   propagation?: "sync",
 *   batchStable?: boolean,
 *   definingExpression?: ExprRefFunction,
 *   get: () => T,
 *   subscribe: (listener: () => void) => () => void
 * }} ParamRef
 */

/**
 * @template T
 * @typedef {ParamRef<T> & { set: (value: T) => void }} WritableParamRef
 */

/**
 * @template T
 * @typedef {ParamRef<T> & { dispose: () => void }} ComputedParamRef
 */

/**
 * @template T
 * @typedef {ComputedParamRef<T> & {
 *   rebind: (deps: ParamRef<any>[], evaluate: () => T) => void
 * }} OperationRef
 */

/**
 * An expression evaluator backed by a stable globals object. `refresh` copies
 * the latest batch-stable parameter values into the object without replacing
 * either the object or evaluator function.
 *
 * @typedef {((datum?: import("../data/dataReadout.js").Datum) => any) & {
 *   refresh: () => void
 * }} SnapshotExpressionEvaluator
 */

/**
 * @typedef {import("../utils/expression.js").ExpressionFunction & {
 *   dependencies: ParamRef<any>[],
 *   subscribe: (listener: () => void) => () => void,
 *   invalidate: () => void,
 *   identifier: () => string,
 *   createSnapshotEvaluator?: () => SnapshotExpressionEvaluator
 * }} ExprRefFunction
 */

export {};

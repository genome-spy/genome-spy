import { compileColumnExpression } from "./compile.js";

const constantBlock = { length: 1, columns: {} };

/** @typedef {import("../operator.js").Values} Values */
/** @typedef {import("./compile.js").ExpressionCompiler} ExpressionCompiler */

/**
 * Bind a specification value whose expression is independent of the current
 * record. Reuse the regular compiler and declare the same dependencies.
 * @template T
 * @param {T | {expr: string}} value
 * @param {ExpressionCompiler} [compile]
 * @returns {{parameters: readonly string[], read: (values: Values) => T}}
 */
export function bindScalar(value, compile) {
    if (!(value && typeof value === "object" && "expr" in value))
        return { parameters: [], read: () => /** @type {T} */ (value) };
    if (!compile)
        throw new Error("A scalar expression requires an expression compiler.");
    const expression = compileColumnExpression(value.expr, compile);
    return {
        parameters: expression.parameters,
        read: (values) =>
            /** @type {T} */ (expression.bind(constantBlock, values)(0)),
    };
}

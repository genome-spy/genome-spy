import { codegenExpression, parseExpression } from "vega-expression";
import { materializeRow, rowCount } from "../block.js";
import {
    bindField,
    findColumnPath,
    indexedColumn,
    indexedReader,
    requireColumn,
} from "../fields.js";

/** @typedef {import("estree").Node} Node */
/** @typedef {import("estree").Identifier} Identifier */
/** @typedef {import("estree").MemberExpression} MemberExpression */
/** @typedef {import("../block.js").Block} Block */
/** @typedef {import("../graph.js").Values} Values */
/** @typedef {"formula" | "filter"} BlockExpressionKind */
/** @typedef {unknown[] | Uint32Array} ExpressionOutput */
/** @typedef {(globals: Values, output: ExpressionOutput, count: number, selection: Uint32Array | undefined) => number} BlockEvaluator */
/** @typedef {(expr: string) => {globals: readonly string[], dependencies?: readonly string[], createEvaluator?: (globals: Values) => (datum: any) => unknown, createBlockEvaluator?: (kind: BlockExpressionKind) => BlockEvaluator}} ExpressionCompiler */

/** @param {string} name @returns {Identifier} */
function identifier(name) {
    return { type: "Identifier", name };
}

/** @param {MemberExpression} node @returns {readonly string[] | undefined} */
function datumPath(node) {
    const property = node.property;
    let field;
    if (!node.computed && property.type === "Identifier") field = property.name;
    else if (
        property.type === "Literal" &&
        (typeof property.value === "string" ||
            typeof property.value === "number")
    )
        field = String(property.value);
    else return;

    const object = node.object;
    if (object.type === "Identifier" && object.name === "datum") return [field];
    if (object.type === "MemberExpression") {
        const prefix = datumPath(object);
        if (prefix) return [...prefix, field];
    }
}

/**
 * Lower direct datum reads to indexed columns, based on the paused GenomeSpy
 * PoC binder (82a287a81). Let the host's existing expression compiler own helper
 * semantics and global discovery. Bare and computed datum reads use one lazy
 * record for that evaluation, so expressions observing a record still work.
 * @param {string} expr
 * @param {ExpressionCompiler} compile
 * @param {Readonly<Record<string, string>>} [facetBindings]
 * @param {BlockExpressionKind} [kind]
 */
export function compileColumnExpression(
    expr,
    compile,
    facetBindings = {},
    kind
) {
    /** @type {ReturnType<typeof parseExpression> & {visit: (fn: (node: Node) => void) => void}} */
    let tree;
    try {
        tree = /** @type {typeof tree} */ (parseExpression(expr));
    } catch (cause) {
        throw new Error(`Invalid expression: ${expr}, ${cause.message}`, {
            cause,
        });
    }

    /** @type {Map<MemberExpression, readonly string[]>} */
    const fieldReads = new Map();
    /** @type {Identifier[]} */
    const datumIdentifiers = [];
    const syntax = new WeakSet();
    const nestedReads = new WeakSet();
    const identifiers = new Set();
    const calls = new Set();
    tree.visit((node) => {
        if (node.type === "Identifier") {
            identifiers.add(node.name);
            if (node.name === "datum") datumIdentifiers.push(node);
        } else if (node.type === "MemberExpression") {
            const path = datumPath(node);
            if (path) {
                if (node.object.type === "MemberExpression")
                    nestedReads.add(node.object);
                else syntax.add(node.object);
                fieldReads.set(node, path);
            }
            if (!node.computed) syntax.add(node.property);
        } else if (node.type === "Property") {
            syntax.add(node.key);
        } else if (
            node.type === "CallExpression" &&
            node.callee.type === "Identifier"
        ) {
            calls.add(node.callee.name);
            syntax.add(node.callee);
        }
    });

    let nextSlot = 0;
    function allocateSlot() {
        let slot;
        do {
            slot = `__column${nextSlot++}`;
        } while (identifiers.has(slot));
        return slot;
    }

    /** @type {Map<string, {path: readonly string[], slot: string}>} */
    const columns = new Map();
    for (const [node, path] of fieldReads) {
        if (nestedReads.has(node)) continue;
        const key = JSON.stringify(path);
        if (!columns.has(key)) columns.set(key, { path, slot: allocateSlot() });
        node.object = identifier(columns.get(key).slot);
        node.property = identifier("datum");
        node.computed = true;
    }
    /** @type {string | undefined} */
    let record;
    for (const node of datumIdentifiers) {
        if (!syntax.has(node)) node.name = record ??= allocateSlot();
    }

    const serialize = codegenExpression({
        constants: {},
        globalvar: (name) => name,
        functions: () =>
            Object.fromEntries(Array.from(calls, (name) => [name, name])),
    });
    let evaluator;
    try {
        evaluator = compile(serialize(tree).code);
    } catch (cause) {
        throw new Error(`Invalid expression: ${expr}, ${cause.message}`, {
            cause,
        });
    }
    const { createEvaluator } = evaluator;
    if (!createEvaluator)
        throw new Error(
            "The expression compiler must supply an evaluator factory."
        );

    const internal = new Set(columns.values().map(({ slot }) => slot));
    internal.add(record);
    const globalsUsed = evaluator.globals.filter((name) => !internal.has(name));
    const facetFields = globalsUsed.filter((name) =>
        Object.hasOwn(facetBindings, name)
    );
    const parameters = Array.from(
        new Set([
            ...globalsUsed.filter(
                (name) => !Object.hasOwn(facetBindings, name)
            ),
            ...(evaluator.dependencies ?? []),
        ])
    );

    const required = new Set(columns.values().map(({ path }) => path[0]));
    const evaluateBlock =
        kind && !record ? evaluator.createBlockEvaluator?.(kind) : undefined;

    /** @param {Block} block @param {Values} values @param {Values} facet */
    function bindInputs(block, values, facet) {
        const globals = { ...values };
        for (const name of facetFields)
            globals[name] = facet[facetBindings[name]];

        /** @type {Map<string, import("../block.js").Column>} */
        const roots = new Map(
            required.keys().map((name) => [name, requireColumn(block, name)])
        );
        let directlyIndexed = !!evaluateBlock;
        for (const { path, slot } of columns.values()) {
            const direct =
                path.length === 1
                    ? roots.get(path[0])
                    : findColumnPath(block, path);
            const column = direct
                ? indexedColumn(direct)
                : indexedReader(block.length, bindField(block, path));
            globals[slot] = column;
            if (
                directlyIndexed &&
                !Array.isArray(column) &&
                !ArrayBuffer.isView(column)
            ) {
                directlyIndexed = false;
            }
        }
        return { globals, directlyIndexed };
    }

    /** @param {Error} cause */
    function evaluationError(cause) {
        return new Error(
            `Error evaluating expression: ${expr}, ${cause.message}`,
            { cause }
        );
    }

    /** @param {Block} block @param {Values} globals */
    function bindRow(block, globals) {
        let row = -1;
        /** @type {Record<string, unknown> | undefined} */
        let datum;
        if (record) {
            Object.defineProperty(globals, record, {
                get() {
                    return (datum ??= materializeRow(block, row));
                },
            });
        }
        const evaluate = createEvaluator(globals);
        /** @param {number} index */
        return (index) => {
            row = index;
            datum = undefined;
            try {
                return evaluate(index);
            } catch (cause) {
                throw evaluationError(cause);
            }
        };
    }

    return {
        parameters,
        /** @param {Block} block @param {Values} values @param {Values} [facet] */
        bind(block, values, facet = {}) {
            return bindRow(block, bindInputs(block, values, facet).globals);
        },
        /** @param {Block} block @param {Values} values @param {Values} [facet] */
        prepareBlock(block, values, facet = {}) {
            const { globals, directlyIndexed } = bindInputs(
                block,
                values,
                facet
            );
            if (evaluateBlock && directlyIndexed) {
                return {
                    /** @param {ExpressionOutput} output */
                    run(output) {
                        try {
                            return evaluateBlock(
                                globals,
                                output,
                                rowCount(block),
                                block.selection
                            );
                        } catch (cause) {
                            throw evaluationError(cause);
                        }
                    },
                };
            }
            return { evaluate: bindRow(block, globals) };
        },
    };
}

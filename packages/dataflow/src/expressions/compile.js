import { codegenExpression, parseExpression } from "vega-expression";
import { materializeRow } from "../block.js";
import { requireColumn } from "../fields.js";

/** @typedef {import("estree").Node} Node */
/** @typedef {import("estree").Identifier} Identifier */
/** @typedef {import("estree").MemberExpression} MemberExpression */
/** @typedef {import("../block.js").Block} Block */
/** @typedef {import("../graph.js").Values} Values */
/** @typedef {(expr: string) => {globals: readonly string[], createEvaluator?: (globals: Values) => (datum: any) => unknown}} ExpressionCompiler */

/** @param {string} name @returns {Identifier} */
function identifier(name) {
    return { type: "Identifier", name };
}

/** @param {MemberExpression} node */
function datumField(node) {
    if (node.object.type !== "Identifier" || node.object.name !== "datum")
        return;
    const property = node.property;
    if (!node.computed && property.type === "Identifier") return property.name;
    if (
        property.type === "Literal" &&
        (typeof property.value === "string" ||
            typeof property.value === "number")
    ) {
        return String(property.value);
    }
}

/**
 * Lower direct datum reads to indexed columns, based on the paused GenomeSpy
 * PoC binder (82a287a81). Let the host's existing expression compiler own helper
 * semantics and global discovery. Bare and computed datum reads use one lazy
 * record for that evaluation, so expressions observing a record still work.
 * @param {string} expr
 * @param {ExpressionCompiler} compile
 */
export function compileColumnExpression(expr, compile) {
    /** @type {ReturnType<typeof parseExpression> & {visit: (fn: (node: Node) => void) => void}} */
    let tree;
    try {
        tree = /** @type {typeof tree} */ (parseExpression(expr));
    } catch (cause) {
        throw new Error(`Invalid expression: ${expr}, ${cause.message}`, {
            cause,
        });
    }

    /** @type {Map<MemberExpression, string>} */
    const fieldReads = new Map();
    /** @type {Identifier[]} */
    const datumIdentifiers = [];
    const syntax = new WeakSet();
    const identifiers = new Set();
    const calls = new Set();
    tree.visit((node) => {
        if (node.type === "Identifier") {
            identifiers.add(node.name);
            if (node.name === "datum") datumIdentifiers.push(node);
        } else if (node.type === "MemberExpression") {
            const field = datumField(node);
            if (field !== undefined) {
                syntax.add(node.object);
                fieldReads.set(node, field);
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

    /** @type {Map<string, string>} */
    const columns = new Map();
    for (const [node, field] of fieldReads) {
        if (!columns.has(field)) columns.set(field, allocateSlot());
        node.object = identifier(columns.get(field));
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

    const internal = new Set(columns.values());
    internal.add(record);
    const parameters = evaluator.globals.filter((name) => !internal.has(name));

    return {
        parameters,
        /** @param {Block} block @param {Values} values */
        bind(block, values) {
            const globals = { ...values };
            for (const [name, slot] of columns) {
                globals[slot] = requireColumn(block, name);
            }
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
                    throw new Error(
                        `Error evaluating expression: ${expr}, ${cause.message}`,
                        { cause }
                    );
                }
            };
        },
    };
}

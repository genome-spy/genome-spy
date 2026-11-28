import { codegenExpression, parseExpression } from "vega-expression";
import { materializeRow } from "../block.js";
import {
    bindField,
    findColumnPath,
    firstMissingCell,
    getColumn,
} from "../fields.js";
import { hasCell } from "../nestedColumns.js";

/** @typedef {import("estree").Node} Node */
/** @typedef {import("estree").Identifier} Identifier */
/** @typedef {import("estree").MemberExpression} MemberExpression */
/** @typedef {import("../block.js").Block} Block */
/** @typedef {import("../graph.js").Values} Values */
/** @typedef {import("../../../types/embedApi.js").SpecLocation} SpecLocation */
/** @typedef {{formula: unknown[] | Float64Array, filter: Uint32Array}} BlockOutput */
/** @typedef {<K extends keyof BlockOutput>(kind: K) => (globals: Values, length: number, selection: Uint32Array | undefined) => BlockOutput[K]} BlockEvaluatorFactory */
/** @typedef {(expr: string) => {globals: readonly string[], dependencies?: readonly string[], createEvaluator?: (globals: Values) => (datum: any) => unknown, createBlockEvaluator?: BlockEvaluatorFactory}} ExpressionCompiler */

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
 * Static fields can be read lazily through one reusable record.
 * Cache each value within the evaluation so a packed object keeps its identity.
 * @param {Block} block
 * @param {Iterable<string>} fields
 * @param {SpecLocation} [location]
 */
function bindStaticDatum(block, fields, location) {
    const datum = {};
    /** @type {((row: number) => void)[]} */
    const checkPresence = [];
    let row = -1;
    let revision = 0;
    for (const field of fields) {
        const read = bindField(block, [field], location);
        const column = getColumn(block, field);
        if (!column || firstMissingCell(block, column) !== undefined) {
            checkPresence.push((index) => {
                if (!column || !hasCell(column, index)) read(index);
            });
        }
        let lastRevision = -1;
        /** @type {unknown} */
        let value;
        Object.defineProperty(datum, field, {
            enumerable: true,
            get() {
                if (lastRevision !== revision) {
                    value = read(row);
                    lastRevision = revision;
                }
                return value;
            },
        });
    }
    return (/** @type {number} */ index) => {
        // The authored accessor checks static roots even in untaken branches.
        for (const check of checkPresence) check(index);
        row = index;
        revision++;
        return datum;
    };
}

/**
 * Lower direct datum reads to indexed columns, based on the paused GenomeSpy
 * PoC binder (82a287a81). Let the host's existing expression compiler own helper
 * semantics and global discovery. Expressions observing a record use the
 * authored expression and see that row's actual fields.
 * @param {string} expr
 * @param {ExpressionCompiler} compile
 * @param {Readonly<Record<string, string>>} [facetBindings]
 * @template {keyof BlockOutput} K
 * @param {K} [kind]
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

    const observesRecord = datumIdentifiers.some((node) => !syntax.has(node));
    /** @type {Map<string, {path: readonly string[], slot: string}>} */
    const columns = new Map();
    for (const [node, path] of fieldReads) {
        if (observesRecord || nestedReads.has(node)) continue;
        const key = JSON.stringify(path);
        if (!columns.has(key)) columns.set(key, { path, slot: allocateSlot() });
        node.object = identifier(columns.get(key).slot);
        node.property = identifier("datum");
        node.computed = true;
    }
    const serialize = codegenExpression({
        constants: {},
        globalvar: (name) => name,
        functions: () =>
            Object.fromEntries(Array.from(calls, (name) => [name, name])),
    });
    /** @param {string} source */
    function compileEvaluator(source) {
        let evaluator;
        try {
            evaluator = compile(source);
        } catch (cause) {
            throw new Error(`Invalid expression: ${expr}, ${cause.message}`, {
                cause,
            });
        }
        if (!evaluator.createEvaluator)
            throw new Error(
                "The expression compiler must supply an evaluator factory."
            );
        return evaluator;
    }

    const evaluator = compileEvaluator(
        observesRecord ? expr : serialize(tree).code
    );
    let authoredEvaluator = observesRecord ? evaluator : undefined;
    const internal = new Set(columns.values().map(({ slot }) => slot));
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
        kind && !observesRecord
            ? evaluator.createBlockEvaluator?.(kind)
            : undefined;

    /** @param {Error} cause */
    function evaluationError(cause) {
        const prefix = `Error evaluating expression: ${expr}, `;
        return cause.message.startsWith(prefix)
            ? cause
            : new Error(prefix + cause.message, { cause });
    }

    /**
     * @param {Block} block
     * @param {Values} values
     * @param {Values} facet
     * @param {boolean} useBlockLoop
     * @param {SpecLocation} [location]
     */
    function prepare(block, values, facet, useBlockLoop, location) {
        const globals = { ...values };
        for (const name of facetFields) {
            const field = facetBindings[name];
            if (!Object.hasOwn(facet, field)) {
                throw new Error(
                    `Facet value "${name}" is unavailable for expression: ${expr}`
                );
            }
            globals[name] = facet[field];
        }

        const complete =
            !observesRecord &&
            required.values().every((name) => {
                const column = getColumn(block, name);
                return column && firstMissingCell(block, column) === undefined;
            });
        const indexed =
            complete &&
            columns.values().every(({ path, slot }) => {
                const column = findColumnPath(block, path);
                if (!Array.isArray(column) && !ArrayBuffer.isView(column))
                    return false;
                globals[slot] = column;
                return true;
            });
        if (indexed) {
            if (useBlockLoop && evaluateBlock) {
                return {
                    run() {
                        try {
                            return evaluateBlock(
                                globals,
                                block.length,
                                block.selection
                            );
                        } catch (cause) {
                            throw evaluationError(cause);
                        }
                    },
                };
            }
            const evaluate = evaluator.createEvaluator(globals);
            return {
                evaluate(/** @type {number} */ row) {
                    try {
                        return evaluate(row);
                    } catch (cause) {
                        throw evaluationError(cause);
                    }
                },
            };
        }

        // Presence checks only select the kernel. The host evaluator reports
        // errors at the original evaluation point, in logical row order.
        authoredEvaluator ??= compileEvaluator(expr);
        const evaluate = authoredEvaluator.createEvaluator(globals);
        const readDatum = observesRecord
            ? (/** @type {number} */ row) => materializeRow(block, row)
            : bindStaticDatum(block, required, location);
        return {
            evaluate: (/** @type {number} */ row) => evaluate(readDatum(row)),
        };
    }

    return {
        parameters,
        readsDatum: observesRecord || required.size > 0,
        /** @param {Block} block @param {Values} values @param {Values} [facet] @param {SpecLocation} [location] */
        bind(block, values, facet = {}, location) {
            return prepare(block, values, facet, false, location).evaluate;
        },
        /** @param {Block} block @param {Values} values @param {Values} [facet] */
        prepareBlock(block, values, facet = {}) {
            return prepare(block, values, facet, true);
        },
    };
}

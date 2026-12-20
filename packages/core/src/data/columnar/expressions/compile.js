import { codegenExpression, parseExpression } from "vega-expression";
import { bindRowMaterializer, rowCount } from "../block.js";
import {
    dictionaryColumn,
    isDictionaryColumn,
    isValidCode,
} from "../dictionaryColumn.js";
import {
    bindField,
    findColumnPath,
    firstMissingCell,
    getColumn,
    getDictionaryColumn,
} from "../fields.js";
import { decodedStringValues } from "../lazyStringColumn.js";
import { hasCell } from "../nestedColumns.js";

/** @typedef {import("estree").Node} Node */
/** @typedef {import("estree").Identifier} Identifier */
/** @typedef {import("estree").MemberExpression} MemberExpression */
/** @typedef {import("../block.js").Block} Block */
/** @typedef {import("../graph.js").Values} Values */
/** @typedef {import("../../../types/embedApi.js").SpecLocation} SpecLocation */
/** @typedef {{path: readonly string[]} | {parameter: string}} ColumnRead */
/** @typedef {{formula: import("../block.js").Column, filter: Uint32Array}} BlockOutput */
/** @typedef {<K extends keyof BlockOutput>(kind: K, loopExpr?: string) => (globals: Values, length: number, selection: Uint32Array | undefined) => BlockOutput[K]} BlockEvaluatorFactory */
/**
 * @callback ExpressionCompiler
 * @param {string} expr
 * @param {Values} [globals]
 * @param {{diagnosticSource: string}} [context]
 * @returns {{globals: readonly string[], dependencies?: readonly string[], createEvaluator?: (globals: Values) => (datum: any) => unknown, createBlockEvaluator?: BlockEvaluatorFactory}}
 */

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

    /** @type {Map<MemberExpression, ColumnRead>} */
    const fieldReads = new Map();
    /** @type {Map<MemberExpression, string>} */
    const computedReads = new Map();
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
                fieldReads.set(node, { path });
            } else if (
                node.computed &&
                node.object.type === "Identifier" &&
                node.object.name === "datum" &&
                node.property.type === "Identifier"
            ) {
                computedReads.set(node, node.property.name);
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

    // The host distinguishes bound parameters from built-in identifiers.
    // A parameter's string value chooses a column once per block.
    let authoredEvaluator = computedReads.size
        ? compileEvaluator(expr)
        : undefined;
    for (const [node, parameter] of computedReads) {
        if (authoredEvaluator.globals.includes(parameter)) {
            fieldReads.set(node, { parameter });
            syntax.add(node.object);
        }
    }

    const observesRecord = datumIdentifiers.some((node) => !syntax.has(node));
    /** @type {Set<string>} */
    const required = new Set();
    /** @type {Map<string, ColumnRead & {slot: string}>} */
    const columns = new Map();
    for (const [node, read] of fieldReads) {
        if (observesRecord || nestedReads.has(node)) continue;
        if ("path" in read) required.add(read.path[0]);
        const key = JSON.stringify(read);
        if (!columns.has(key))
            columns.set(key, { ...read, slot: allocateSlot() });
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
            evaluator = compile(source, undefined, { diagnosticSource: expr });
        } catch (cause) {
            const prefix = `Invalid expression: ${expr}, `;
            throw cause.message.startsWith(prefix)
                ? cause
                : new Error(prefix + cause.message, { cause });
        }
        if (!evaluator.createEvaluator)
            throw new Error(
                "The expression compiler must supply an evaluator factory."
            );
        return evaluator;
    }

    if (observesRecord) authoredEvaluator ??= compileEvaluator(expr);
    const indexedSource = observesRecord ? undefined : serialize(tree).code;
    const evaluator = observesRecord
        ? authoredEvaluator
        : compileEvaluator(indexedSource);
    const internal = new Set(columns.values().map(({ slot }) => slot));
    const dependencySource = authoredEvaluator ?? evaluator;
    const globalsUsed = dependencySource.globals.filter(
        (name) => !internal.has(name)
    );
    const facetFields = globalsUsed.filter((name) =>
        Object.hasOwn(facetBindings, name)
    );
    const parameters = Array.from(
        new Set([
            ...globalsUsed.filter(
                (name) => !Object.hasOwn(facetBindings, name)
            ),
            ...(dependencySource.dependencies ?? []),
        ])
    );

    const evaluateBlock =
        kind && !observesRecord
            ? evaluator.createBlockEvaluator?.(kind)
            : undefined;

    // Reuse a single mixed loop across batches and parameter changes. The
    // generated slot names are private. Field names and labels stay data.
    /** @type {typeof evaluateBlock} */
    let evaluateMixed;
    function compileMixedLoop() {
        const mixed = /** @type {typeof tree} */ (
            parseExpression(indexedSource)
        );
        mixed.visit((node) => {
            if (
                node.type !== "MemberExpression" ||
                node.object.type !== "Identifier" ||
                !internal.has(node.object.name)
            )
                return;
            const slot = node.object.name;
            const value = `${slot}.dictionary[${slot}.codes[datum]]`;
            const valid = `(${slot}.validity[datum >>> 3] & (1 << (datum & 7)))`;
            Object.assign(node, {
                type: "Literal",
                raw: `(${slot}.kind === 'dictionary'
                    ? (!${slot}.validity || ${valid} ? ${value} : null)
                    : ${slot}[datum])`,
            });
        });
        return evaluator.createBlockEvaluator(kind, serialize(mixed).code);
    }

    const fieldCall =
        tree.type === "CallExpression" &&
        tree.callee.type === "Identifier" &&
        tree.arguments.length === 1 &&
        tree.arguments[0].type === "MemberExpression" &&
        fieldReads.has(tree.arguments[0]) &&
        tree.callee.name;
    // These expressions are total on dictionary values, including unused levels.
    const strictComparison =
        tree.type === "BinaryExpression" &&
        (tree.operator === "===" || tree.operator === "!==") &&
        [tree.left, tree.right].every(
            (node) =>
                node.type === "Literal" ||
                node.type === "Identifier" ||
                (node.type === "MemberExpression" && fieldReads.has(node))
        );
    const dictionaryFilter =
        kind === "filter" && (fieldCall === "isValid" || strictComparison);
    const dictionaryCase =
        kind === "formula" && (fieldCall === "lower" || fieldCall === "upper");
    const candidate =
        (dictionaryFilter || dictionaryCase) &&
        columns.size === 1 &&
        columns.values().next().value;
    const dictionaryRead =
        candidate && "path" in candidate && candidate.path.length === 1
            ? candidate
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

        const encoded =
            useBlockLoop &&
            dictionaryRead &&
            getDictionaryColumn(block, dictionaryRead.path[0]);
        if (
            encoded &&
            encoded.dictionary.length <= Math.min(256, rowCount(block))
        ) {
            const { codes, dictionary, validity } = encoded;
            const labels = validity ? [...dictionary, null] : dictionary;
            globals[dictionaryRead.slot] = labels;
            const evaluate = evaluator.createEvaluator(globals);
            const results = dictionaryFilter
                ? Uint8Array.from(labels, (_, i) =>
                      Number(Boolean(evaluate(i)))
                  )
                : labels.map((_, i) => evaluate(i));
            if (dictionaryFilter && !validity) {
                const { selection } = block;
                const count = rowCount(block);
                return {
                    run() {
                        const rows = new Uint32Array(count);
                        let size = 0;
                        if (selection) {
                            for (let i = 0; i < count; i++) {
                                const row = selection[i];
                                if (results[codes[row]]) rows[size++] = row;
                            }
                        } else {
                            for (let row = 0; row < count; row++) {
                                if (results[codes[row]]) rows[size++] = row;
                            }
                        }
                        return /** @type {BlockOutput[K]} */ (
                            rows.subarray(0, size)
                        );
                    },
                };
            }
            if (
                dictionaryCase &&
                !block.selection &&
                !validity &&
                results.every((value) => typeof value === "string")
            ) {
                /** @type {BlockOutput["formula"]} */
                const mapped = dictionaryColumn(
                    codes,
                    Object.freeze(/** @type {string[]} */ (results))
                );
                return { run: () => /** @type {BlockOutput[K]} */ (mapped) };
            }
            return {
                evaluate: validity
                    ? (/** @type {number} */ row) =>
                          results[
                              isValidCode(validity, row)
                                  ? codes[row]
                                  : dictionary.length
                          ]
                    : (/** @type {number} */ row) => results[codes[row]],
            };
        }

        /** @param {unknown} name */
        const completeColumn = (name) => {
            if (typeof name !== "string") return;
            const column = getColumn(block, name);
            if (column && firstMissingCell(block, column) === undefined)
                return column;
        };
        const complete =
            !observesRecord && required.values().every(completeColumn);
        let mixed = false;
        const indexed =
            complete &&
            columns.values().every((read) => {
                const column =
                    "path" in read
                        ? findColumnPath(block, read.path)
                        : completeColumn(globals[read.parameter]);
                const storage = decodedStringValues(column) ?? column;
                if (!Array.isArray(storage) && !ArrayBuffer.isView(storage)) {
                    if (
                        !useBlockLoop ||
                        !evaluateBlock ||
                        !isDictionaryColumn(storage)
                    )
                        return false;
                    mixed = true;
                }
                globals[read.slot] = storage;
                return true;
            });
        if (indexed) {
            if (useBlockLoop && evaluateBlock) {
                const run = mixed
                    ? (evaluateMixed ??= compileMixedLoop())
                    : evaluateBlock;
                return {
                    run() {
                        try {
                            return run(globals, block.length, block.selection);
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
        let fields = required;
        if (computedReads.size) {
            // A resolved parameter can use the same field readers as static
            // access, including when its string column has not been decoded.
            fields = complete ? new Set(required) : undefined;
            for (const parameter of computedReads.values()) {
                const name = globals[parameter];
                if (
                    !fields ||
                    typeof name !== "string" ||
                    !completeColumn(name)
                ) {
                    fields = undefined;
                    break;
                }
                fields.add(name);
            }
        }
        const readDatum =
            observesRecord || !fields
                ? bindRowMaterializer(block)
                : bindStaticDatum(block, fields, location);
        return {
            evaluate: (/** @type {number} */ row) => evaluate(readDatum(row)),
        };
    }

    return {
        parameters,
        // Prefer plain inputs when we cannot evaluate once per dictionary entry.
        indexedFields:
            evaluateBlock && !dictionaryRead
                ? columns
                      .values()
                      .flatMap((read) =>
                          "path" in read && read.path.length === 1
                              ? [read.path[0]]
                              : []
                      )
                      .toArray()
                : undefined,
        readsDatum: observesRecord || columns.size > 0,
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

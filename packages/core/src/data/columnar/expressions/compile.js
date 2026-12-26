import { codegenExpression, parseExpression } from "vega-expression";
import { bindRowMaterializer } from "../block.js";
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
    getRepeatedDictionaryColumn,
} from "../fields.js";
import { decodedStringValues } from "../lazyStringColumn.js";
import { hasCell } from "../nestedColumns.js";

/** @typedef {import("estree").Node} Node */
/** @typedef {import("estree").Identifier} Identifier */
/** @typedef {import("estree").MemberExpression} MemberExpression */
/** @typedef {import("../table.js").Block} Block */
/** @typedef {import("../table.js").Column} Column */
/** @typedef {import("../operator.js").Values} Values */
/** @typedef {import("../../../types/embedApi.js").SpecLocation} SpecLocation */
/** @typedef {{path: readonly string[]} | {parameter: string}} ColumnRead */
/** @typedef {{formula: Column, filter: Uint32Array}} BlockOutput */
/** @typedef {<K extends keyof BlockOutput>(kind: K, loopExpr?: string) => (globals: Values, length: number, selection: Uint32Array | undefined) => BlockOutput[K]} BlockEvaluatorFactory */
/**
 * @callback ExpressionCompiler
 * @param {string} expr
 * @param {Values} [globals]
 * @param {{diagnosticSource: string}} [context]
 * @returns {{globals: readonly string[], dependencies?: readonly string[], createEvaluator?: (globals: Values) => (datum: any) => unknown, createBlockEvaluator?: BlockEvaluatorFactory}}
 */

/**
 * Lift only boolean tests that are safe even for unused dictionary entries.
 * Loose comparisons need to guard against object coercion at binding.
 * @param {Node} node
 * @returns {{field: MemberExpression, parameter?: string} | undefined}
 */
function predicateInput(node) {
    if (
        node.type === "CallExpression" &&
        node.callee.type === "Identifier" &&
        node.callee.name === "isValid" &&
        node.arguments.length === 1 &&
        node.arguments[0].type === "MemberExpression"
    )
        return { field: node.arguments[0] };

    if (node.type !== "BinaryExpression") return;
    const { left, right, operator } = node;
    const [field, other] =
        left.type === "MemberExpression" ? [left, right] : [right, left];
    if (field.type !== "MemberExpression") return;
    if (operator === "===" || operator === "!==") {
        if (other.type === "Identifier" || other.type === "Literal")
            return { field };
    } else if (operator === "==" || operator === "!=") {
        if (other.type === "Identifier")
            return { field, parameter: other.name };
        if (other.type === "Literal" && typeof other.value === "string")
            return { field };
    }
}

/** @param {unknown} value */
function isPrimitive(value) {
    return (
        value === null ||
        (typeof value !== "object" && typeof value !== "function")
    );
}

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
    /** @type {Map<MemberExpression, {node: Node, parameter?: string}>} */
    const predicates = new Map();
    const syntax = new WeakSet();
    const nestedReads = new WeakSet();
    const identifiers = new Set();
    const calls = new Set();
    tree.visit((node) => {
        if (kind === "filter") {
            const test = predicateInput(node);
            if (test)
                predicates.set(test.field, { node, parameter: test.parameter });
        }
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
    /** @type {Set<string>} */
    const plainFields = new Set();
    /** @type {Map<string, ColumnRead & {slot: string}>} */
    const columns = new Map();
    for (const [node, read] of fieldReads) {
        if (observesRecord || nestedReads.has(node)) continue;
        if ("path" in read) {
            required.add(read.path[0]);
            if (read.path.length !== 1 || !predicates.has(node))
                plainFields.add(read.path[0]);
        }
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
        const evaluator = compile(source, undefined, {
            diagnosticSource: expr,
        });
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

    /** @type {ReturnType<typeof compileMixedLoops>} */
    let bindMixed;
    function compileMixedLoops() {
        /** @type {Array<(block: Block, globals: Record<string, unknown>) => boolean>} */
        const bindMasks = [];
        const fallbacks = [];
        for (const [member, read] of fieldReads) {
            if (nestedReads.has(member)) continue;
            const slot = /** @type {Identifier} */ (member.object).name;
            const test =
                "path" in read &&
                read.path.length === 1 &&
                predicates.get(member);
            // The label loop uses the indexed read. The row loop needs the
            // logical value whenever a mask is unavailable for this read.
            const labelTest = test && serialize(test.node).code;
            const value = `${slot}.dictionary[${slot}.codes[datum]]`;
            const valid = `(${slot}.validity[datum >>> 3] & (1 << (datum & 7)))`;
            Object.assign(member, {
                type: "Literal",
                raw: `(${slot}.kind === 'dictionary'
                    ? (!${slot}.validity || ${valid} ? ${value} : null)
                    : ${slot}[datum])`,
            });
            if (!test) continue;

            const { node, parameter } = test;
            const mask = allocateSlot();
            const matches = evaluator.createBlockEvaluator("filter", labelTest);
            const fallback = serialize(node).code;
            const lookup = `(${mask}[${slot}.codes[datum]] !== 0)`;
            const literal = Object.assign(node, {
                type: "Literal",
                raw: lookup,
            });
            fallbacks.push({
                literal,
                raw: `(${mask} ? ${lookup} : ${fallback})`,
            });
            bindMasks.push((block, globals) => {
                const column = getRepeatedDictionaryColumn(block, read.path[0]);
                if (
                    !column ||
                    column.validity ||
                    (parameter && !isPrimitive(globals[parameter]))
                ) {
                    globals[mask] = undefined;
                    return false;
                }
                const { dictionary } = column;
                const flags = new Uint8Array(dictionary.length);
                for (const code of matches(
                    { ...globals, [slot]: dictionary },
                    dictionary.length,
                    undefined
                ))
                    flags[code] = 1;
                globals[mask] = flags;
                return true;
            });
        }

        // Keep the mask check outside the row loop when all predicates qualify.
        // One fallback handles every other combination of columns and parameters.
        const compileLoop = () =>
            evaluator.createBlockEvaluator(kind, serialize(tree).code);
        const direct = compileLoop();
        for (const { literal, raw } of fallbacks) literal.raw = raw;
        /** @type {typeof evaluateBlock} */
        let mixed;
        return (
            /** @type {Block} */ block,
            /** @type {Record<string, unknown>} */ globals
        ) => {
            let allMasked = true;
            for (const bind of bindMasks)
                if (!bind(block, globals)) allMasked = false;
            return allMasked ? direct : (mixed ??= compileLoop());
        };
    }

    const fieldCall =
        tree.type === "CallExpression" &&
        tree.callee.type === "Identifier" &&
        tree.arguments.length === 1 &&
        tree.arguments[0].type === "MemberExpression" &&
        fieldReads.has(tree.arguments[0]) &&
        tree.callee.name;
    const dictionaryCase =
        kind === "formula" && (fieldCall === "lower" || fieldCall === "upper");
    const candidate =
        dictionaryCase && columns.size === 1 && columns.values().next().value;
    const dictionaryRead =
        candidate && "path" in candidate && candidate.path.length === 1
            ? candidate
            : undefined;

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
            getRepeatedDictionaryColumn(block, dictionaryRead.path[0]);
        if (encoded) {
            const { codes, dictionary, validity } = encoded;
            const labels = validity ? [...dictionary, null] : dictionary;
            globals[dictionaryRead.slot] = labels;
            const evaluate = evaluator.createEvaluator(globals);
            const results = Array.from(labels, (_, i) => evaluate(i));
            if (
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
        const loop = useBlockLoop && evaluateBlock;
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
                    if (!loop || !isDictionaryColumn(storage)) return false;
                    mixed = true;
                }
                globals[read.slot] = storage;
                return true;
            });
        if (indexed && loop) {
            if (mixed) bindMixed ??= compileMixedLoops();
            const run = mixed ? bindMixed(block, globals) : loop;
            return { run: () => run(globals, block.length, block.selection) };
        }
        if (indexed) return { evaluate: evaluator.createEvaluator(globals) };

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
        // A computed lookup can select another root on a future parameter change.
        datumRoots: observesRecord || computedReads.size ? undefined : required,
        // Avoid decoding every row on parameter changes. A dictionary loop
        // evaluates once per label instead, so it needs no such preference.
        plainFields:
            parameters.length && evaluateBlock && !dictionaryRead
                ? plainFields
                : undefined,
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

import { parseExpression } from "vega-expression";

/** @typedef {import("estree").Node} Node */
/** @typedef {ReturnType<typeof parseExpression> & {visit: (visitor: (node: Node) => void) => void}} Tree */
/** @typedef {"input" | "cache" | "snapshot"} Kind */

// Only deterministic calls returning non-null scalars qualify. Unknown calls,
// arbitrary property reads, and expressions producing objects are barriers.
const scalarCalls = new Set(
    `abs acos asin atan atan2 ceil cos exp floor log max min pow round sin sqrt tan
     clamp sign linearstep smoothstep`.split(/\s+/)
);

// V8 can move simple math such as sqrt(width * height) out of hot
// loops. Reserve a lazy cache for work that benefits from explicit reuse.
/** @type {Map<string, Kind>} */
const costlyCalls = new Map([
    ["hypot", "cache"],
    ["tickStep", "cache"],
    ["zoomLevel", "cache"],
    ["unitsPerPixel", "cache"],
    ["bandwidth", "cache"],
    ["bandstep", "cache"],
    ["domain", "snapshot"],
    ["range", "snapshot"],
]);

// These scalar consumers only read the snapshot and cannot expose its identity.
const snapshotArgument = new Map([
    ["span", 0],
    ["center", 0],
    ["inrange", 1],
]);

/** @param {import("estree").CallExpression} node */
export function mayBenefitFromReuse(node) {
    return (
        node.callee.type === "Identifier" && costlyCalls.has(node.callee.name)
    );
}

/**
 * Classify children before parents. "input" means invariant but cheap,
 * "cache" includes work worth caching, and "snapshot" needs a private
 * consumer. Unclassified nodes may vary by row or have side effects.
 * @param {Tree} tree
 */
function classify(tree) {
    /** @type {Node[]} */
    const nodes = [];
    tree.visit((node) => {
        nodes.push(node);
    });

    /** @type {Map<Node, Kind>} */
    const kinds = new Map();
    for (const node of nodes.reverse()) {
        if (
            (node.type === "Identifier" && node.name !== "datum") ||
            (node.type === "Literal" && !(node.value instanceof RegExp))
        ) {
            kinds.set(node, "input");
            continue;
        }

        /** @type {Node[]} */
        let operands;

        /** @type {Kind} */
        let result = "input";
        if (node.type === "UnaryExpression") {
            operands = [node.argument];
        } else if (node.type === "BinaryExpression") {
            operands = [node.left, node.right];
        } else if (
            node.type === "CallExpression" &&
            node.callee.type === "Identifier"
        ) {
            const name = node.callee.name;
            operands = node.arguments;
            const index = snapshotArgument.get(name);
            if (index !== undefined) {
                // A private snapshot is reusable even if another argument varies.
                if (kinds.get(operands[index]) !== "snapshot") continue;
                kinds.set(operands[index], "cache");
            } else if (!scalarCalls.has(name)) {
                result = costlyCalls.get(name);
                if (!result) continue;
            }
        } else {
            continue;
        }

        // Even ignored extra arguments may have observable effects.
        const inputs = operands.map((operand) => kinds.get(operand));
        if (inputs.every((kind) => kind === "input" || kind === "cache")) {
            if (result === "input" && inputs.includes("cache"))
                result = "cache";
            kinds.set(node, result);
        }
    }
    return kinds;
}

/**
 * Use a private tree so ordinary accessors need not retain their AST. The
 * original generator already validated the expression and bound its scales.
 * @param {string} expr
 * @param {() => ReturnType<typeof import("vega-expression").codegenExpression>} createGenerator
 */
export default function generateBlockExpression(expr, createGenerator) {
    const tree = /** @type {Tree} */ (parseExpression(expr));
    const kinds = classify(tree);

    /** @type {string[]} */
    const declarations = [];

    // Vega accumulates globals during traversal. Keep each candidate's
    // bindings separate from those of the surrounding expression.
    const generate = createGenerator();

    /** @param {Node} node */
    function cache(node) {
        const { code, globals } = generate(node);
        const name = "cached" + declarations.length;
        declarations.push(`let ${name};`);

        // Block globals are plain bindings. Object coercion, however, may
        // run user code on every row. Check each binding once per block.
        if (!globals.length) return `(${name} ??= ${code})`;

        const safe = globals.map((key) => {
            const value = `globalObject[${JSON.stringify(key)}]`;
            return `typeof ${value} !== "object" && typeof ${value} !== "function"`;
        });
        declarations.push(`const ${name}Safe = ${safe.join(" && ")};`);
        return `(${name}Safe && ${name} !== undefined ? ${name} : (${name} = ${code}))`;
    }

    tree.visit((node) => {
        if (kinds.get(node) !== "cache") return;
        // A literal stops descent into the selected subtree. Only emit its
        // source if Vega consumes this argument (e.g. length ignores extras).
        const original = { ...node };
        Object.assign(node, { type: "Literal" });
        Object.defineProperty(node, "raw", { get: () => cache(original) });
    });
    const { code } = createGenerator()(tree);
    return { code, declarations: declarations.join("\n") };
}

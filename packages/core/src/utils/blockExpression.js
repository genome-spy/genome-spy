import { parseExpression } from "vega-expression";

/** @typedef {import("estree").Node} Node */

// Only deterministic calls returning non-null scalars qualify. Unknown calls,
// arbitrary property reads, and expressions producing objects are barriers.
const scalarCalls = new Set([
    "abs",
    "acos",
    "asin",
    "atan",
    "atan2",
    "ceil",
    "cos",
    "exp",
    "floor",
    "log",
    "max",
    "min",
    "pow",
    "round",
    "sin",
    "sqrt",
    "tan",
    "clamp",
    "sign",
    "linearstep",
    "smoothstep",
]);

// V8 can move simple math such as sqrt(width * height) out of hot
// loops. Reserve a lazy cache for work that benefits from explicit reuse.
const costlyCalls = new Set([
    "hypot",
    "tickStep",
    "zoomLevel",
    "bandwidth",
    "bandstep",
]);
const snapshotCalls = new Set(["domain", "range"]);

// These scalar consumers only read the snapshot and cannot expose its identity.
const snapshotArgument = new Map([
    ["span", 0],
    ["center", 0],
    ["inrange", 1],
]);

/** @param {import("estree").CallExpression} node */
export function mayBenefitFromReuse(node) {
    return (
        node.callee.type === "Identifier" &&
        (costlyCalls.has(node.callee.name) ||
            snapshotCalls.has(node.callee.name))
    );
}

/**
 * Classify children before parents. "input" means invariant but cheap,
 * "cache" includes work worth caching, and "snapshot" needs a private
 * consumer. Unclassified nodes may vary by row or have side effects.
 * @param {Node[]} nodes Preorder traversal.
 */
function findCandidates(nodes) {
    /** @type {Map<Node, "input" | "cache" | "snapshot">} */
    const invariant = new Map();

    for (const node of nodes.reverse()) {
        /** @type {Node[]} */
        let operands;
        let costly = false;
        let snapshot = false;
        if (node.type === "Identifier" && node.name !== "datum") {
            invariant.set(node, "input");
            continue;
        } else if (node.type === "Literal" && !(node.value instanceof RegExp)) {
            invariant.set(node, "input");
            continue;
        } else if (node.type === "UnaryExpression") {
            operands = [node.argument];
        } else if (node.type === "BinaryExpression") {
            operands = [node.left, node.right];
        } else if (
            node.type === "CallExpression" &&
            node.callee.type === "Identifier"
        ) {
            const name = node.callee.name;
            operands = node.arguments;
            costly = costlyCalls.has(name);
            snapshot = snapshotCalls.has(name);
            const index = snapshotArgument.get(name);
            if (index !== undefined) {
                if (invariant.get(operands[index]) !== "snapshot") continue;
                // Each AST node has one parent. This argument cannot escape,
                // even if another argument depends on the current row.
                invariant.set(operands[index], "cache");
            } else if (!costly && !snapshot && !scalarCalls.has(name)) {
                continue;
            }
        } else {
            continue;
        }

        // Even ignored extra arguments may have observable effects.
        const kinds = operands.map((operand) => invariant.get(operand));
        if (kinds.every((kind) => kind === "input" || kind === "cache")) {
            const reuse = costly || kinds.includes("cache");
            invariant.set(
                node,
                snapshot ? "snapshot" : reuse ? "cache" : "input"
            );
        }
    }

    return (/** @type {Node} */ node) => invariant.get(node) === "cache";
}

/**
 * Use a private tree so ordinary accessors need not retain their AST. The
 * original generator already validated the expression and bound its scales.
 * @param {string} expr
 * @param {() => ReturnType<typeof import("vega-expression").codegenExpression>} createGenerator
 */
export default function generateBlockExpression(expr, createGenerator) {
    const tree = /** @type {ReturnType<typeof parseExpression> & {
        visit: (visitor: (node: Node) => void) => void
    }} */ (parseExpression(expr));
    /** @type {Node[]} */
    const nodes = [];
    tree.visit((node) => {
        nodes.push(node);
    });
    const eligible = findCandidates(nodes);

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
        let raw = `(${name} ??= ${code})`;
        if (globals.length) {
            const safe = globals.map((key) => {
                const value = `globalObject[${JSON.stringify(key)}]`;
                return `typeof ${value} !== "object" && typeof ${value} !== "function"`;
            });
            declarations.push(`const ${name}Safe = ${safe.join(" && ")};`);
            raw = `(${name}Safe && ${name} !== undefined ? ${name} : (${name} = ${code}))`;
        }

        return raw;
    }

    tree.visit((node) => {
        if (!eligible(node)) return;
        // A literal stops descent into the selected subtree. Only emit its
        // source if Vega consumes this argument (e.g. length ignores extras).
        const original = { ...node };
        Object.assign(node, { type: "Literal" });
        Object.defineProperty(node, "raw", { get: () => cache(original) });
    });
    const { code } = createGenerator()(tree);
    return { code, declarations: declarations.join("\n") };
}

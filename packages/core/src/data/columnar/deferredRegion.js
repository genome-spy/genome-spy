/** @typedef {import("./graph.js").Transform} Transform */

/**
 * Trace the primary paths before installing any placement. Membership stays
 * fixed. Only explicit exports can acquire new consumers after installation.
 * @param {ReadonlyMap<symbol, import("./graph.js").Source | Transform>} relations
 * @param {ReadonlyMap<symbol, {input: symbol}>} collectors
 * @param {symbol} first
 * @param {readonly symbol[]} outputs
 */
export function planRegion(relations, collectors, first, outputs) {
    if (!outputs.length || new Set(outputs).size !== outputs.length)
        throw new Error("Expected distinct deferred outputs.");

    /** @type {Map<symbol, Transform>} */
    const members = new Map();
    /** @type {symbol | undefined} */
    let parameter;
    for (const output of outputs) {
        let handle = output;
        while (!members.has(handle)) {
            const node = relations.get(handle);
            if (node?.kind !== "transform" || node.cache || node.boundary)
                throw new Error(
                    "Expected a connected region of new, unplaced transforms."
                );
            if (
                node.sides.length ||
                node.deferred ||
                node.operator.output ||
                node.operator.ready
            )
                throw new Error("Expected ordinary single-input transforms.");
            for (const [, input] of node.parameters) {
                if (parameter)
                    throw new Error("Expected at most one external parameter.");
                parameter = input;
            }
            members.set(handle, node);
            if (handle === first) break;
            handle = node.primary;
        }
    }

    /** @param {symbol} handle */
    function check(handle) {
        if (members.has(handle) && !outputs.includes(handle))
            throw new Error("Cannot consume an unexported deferred relation.");
    }
    for (const [handle, node] of relations) {
        if (node.kind === "source" || members.has(handle)) continue;
        check(node.primary);
        // A selected input also reads the table backing its row indices.
        if (node.boundary) check(node.boundary.base);
        for (const [, input] of node.sides) check(input);
    }
    for (const { input } of collectors.values()) check(input);
    return { members, primary: members.get(first).primary, parameter };
}

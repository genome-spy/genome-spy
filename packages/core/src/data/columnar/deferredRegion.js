/** @typedef {import("./graph.js").Transform} Transform */

/**
 * Trace the primary paths before installing any placement. Membership stays
 * fixed. Only explicit exports can acquire new consumers after installation.
 * @param {ReadonlyMap<symbol, import("./graph.js").Source | Transform>} relations
 * @param {ReadonlyMap<symbol, {input: symbol}>} collectors
 * @param {symbol} first
 * @param {readonly symbol[]} outputs
 * @param {boolean} exclusiveSource
 */
export function planRegion(
    relations,
    collectors,
    first,
    outputs,
    exclusiveSource
) {
    if (!outputs.length || new Set(outputs).size !== outputs.length)
        throw new Error("Expected distinct deferred outputs.");

    /** @type {Map<symbol, Transform>} */
    const members = new Map();
    for (const output of outputs) {
        let handle = output;
        while (!members.has(handle)) {
            const node = relations.get(handle);
            if (node?.kind !== "transform" || node.cache || node.boundary)
                throw new Error(
                    "Expected a connected region of new, unplaced transforms."
                );
            if (node.deferred || node.operator.output || node.operator.ready)
                throw new Error("Expected ordinary deferred transforms.");
            for (const [, input] of node.sides)
                if (relations.get(input).kind !== "source")
                    throw new Error(
                        "Deferred side inputs must be direct sources."
                    );
            members.set(handle, node);
            if (handle === first) break;
            handle = node.primary;
        }
    }

    const primary = members.get(first).primary;
    if (exclusiveSource && relations.get(primary).kind !== "source")
        throw Error("Expected a direct source for exclusive placement.");

    /** @param {symbol} handle */
    function check(handle) {
        if (exclusiveSource && handle === primary)
            throw Error("Cannot consume a private deferred source.");
        if (members.has(handle) && !outputs.includes(handle))
            throw new Error("Cannot consume an unexported deferred relation.");
    }
    for (const [handle, node] of relations) {
        if (node.kind === "source") continue;
        for (const [, input] of node.sides) check(input);
        if (members.has(handle)) continue;
        check(node.primary);
        // A selected input also reads the table backing its row indices.
        if (node.boundary) check(node.boundary.base);
    }
    for (const { input } of collectors.values()) check(input);
    // Relations are inserted after their inputs. Assign portable slots once,
    // preserving handle identity even across views with identical local names.
    const slots = new Map([[primary, 0]]);
    /** @type {Map<symbol, number>} */
    const parameters = new Map();
    /** @type {Map<symbol, number>} */
    const sides = new Map();

    const steps = [];
    for (const [handle, node] of relations) {
        if (node.kind !== "transform" || !members.has(handle)) continue;
        slots.set(
            handle,
            steps.push({
                handle,
                parent: slots.get(node.primary),
                parameters: bindSlots(node.parameters, parameters),
                sides: bindSlots(node.sides, sides),
            })
        );
    }
    return {
        members,
        primary,
        parameters: Array.from(parameters.keys()),
        sides: Array.from(sides.keys()),
        steps,
        exports: outputs.map((handle) => slots.get(handle)),
    };
}

/** @param {[string,symbol][]} bindings @param {Map<symbol,number>} slots */
function bindSlots(bindings, slots) {
    return Object.fromEntries(
        bindings.map(([name, handle]) => {
            if (!slots.has(handle)) slots.set(handle, slots.size);
            return [name, slots.get(handle)];
        })
    );
}

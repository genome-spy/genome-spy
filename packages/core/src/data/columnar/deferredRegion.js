import DeferredWork from "./deferredWork.js";

/** @typedef {import("./graph.js").Transform} Transform */

/** @typedef {ReadonlyMap<symbol, import("./graph.js").Source | Transform>} Relations */
/** @typedef {{members:ReadonlySet<symbol>, publications?:ReadonlySet<symbol>, sourceHandle?:symbol}} Region */

/**
 * The host supplies this planner only when it installs a region. Validate
 * the complete plan before Graph assigns ownership to any relation.
 * @param {Relations} relations
 * @param {ReadonlyMap<symbol, {input: symbol}>} collectors
 * @param {Region} region
 * @param {import("./graph.js").Source} [source]
 */
export function createRegion(relations, collectors, region, source) {
    const { members, publications, sourceHandle } = region;
    const leaves = new Set(members);
    // A named relation can acquire external readers even when another
    // transform already uses it inside this region.
    const exposed = new Set(publications);

    /** @type {Map<symbol, number>} */
    const slots = new Map();
    /** @type {Map<symbol, number>} */
    const parameters = new Map();
    /** @type {Map<symbol, number>} */
    const sides = new Map();
    const steps = [];
    /** @type {symbol | undefined} */
    let primary = sourceHandle;

    for (const [handle, node] of relations) {
        if (node.kind === "source") continue;
        if (!members.has(handle)) {
            if (members.has(node.primary)) exposed.add(node.primary);
            for (const [, input] of node.sides)
                if (members.has(input)) exposed.add(input);
            continue;
        }

        if (node.cache || node.boundary)
            throw new Error("Expected new, unplaced transforms.");
        if (node.deferred || node.operator.output || node.operator.ready)
            throw new Error("Expected ordinary deferred transforms.");
        for (const [, input] of node.sides)
            if (
                relations.get(input).kind !== "source" ||
                input === sourceHandle
            )
                throw new Error("Deferred side inputs must be direct sources.");

        if (members.has(node.primary)) leaves.delete(node.primary);
        else {
            if (primary && node.primary !== sourceHandle)
                throw new Error(
                    "Worker transforms must share one first transform."
                );
            primary = node.primary;
        }
        slots.set(
            handle,
            steps.push({
                handle,
                parent: slots.get(node.primary) ?? 0,
                parameters: bindSlots(node.parameters, parameters),
                sides: bindSlots(node.sides, sides),
            })
        );
    }
    if (!primary || slots.size !== members.size)
        throw new Error("Worker execution requires bound transforms.");
    // Only collectors may read these leaves. The host still has to rule
    // out future attachments and account for each collector.
    /** @type {Map<symbol, number>} */
    const terminal = new Map();
    for (const { input } of collectors.values()) {
        if (!members.has(input)) continue;
        if (!leaves.has(input)) exposed.add(input);
        else if (!exposed.has(input))
            terminal.set(input, (terminal.get(input) ?? 0) + 1);
    }

    // A reader can later expose the input itself, even with no transforms.
    if (sourceHandle) {
        slots.set(sourceHandle, 0);
        exposed.add(sourceHandle);
    }
    // A leaf may acquire its first reader after placement.
    const outputs = Array.from(leaves.union(exposed));
    const boundary = new DeferredWork({
        primary,
        outputs,
        source,
        parameters: Array.from(parameters.keys()),
        sides: Array.from(sides.keys()),
        steps: steps.map((step) => step.handle),
    });
    return {
        boundary,
        output: boundary.output,
        terminal,
        steps,
        outputs: outputs.map((handle) => slots.get(handle)),
        parameterCount: parameters.size,
        sideCount: sides.size,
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

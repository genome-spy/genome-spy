/** @typedef {import("./graph.js").Transform} Transform */

/** @typedef {ReadonlyMap<symbol, import("./graph.js").Source | Transform>} Relations */
/** @typedef {{first:symbol, last:symbol | readonly symbol[], selectedInput?:boolean, exclusiveSource?:boolean}} ExperimentalSpan */
/** @typedef {{members:ReadonlySet<symbol>, publications?:ReadonlySet<symbol>} | ExperimentalSpan} Region */

/**
 * Only the partial-placement demos specify endpoints. Recover their members
 * along primary paths and keep the requested export order.
 * @param {Relations} relations
 * @param {ExperimentalSpan} span
 */
function traceSpan(relations, { first, last, selectedInput, exclusiveSource }) {
    const outputs = typeof last === "symbol" ? [last] : Array.from(last);
    if (!outputs.length || new Set(outputs).size !== outputs.length)
        throw new Error("Expected distinct deferred outputs.");
    const members = new Set([first]);
    for (let handle of outputs) {
        while (!members.has(handle)) {
            const node = relations.get(handle);
            if (node?.kind !== "transform")
                throw new Error("Expected a connected region of transforms.");
            members.add(handle);
            handle = node.primary;
        }
    }
    const root = relations.get(first);
    if (root?.kind !== "transform")
        throw new Error("Expected a transform at the start of the span.");
    const input = relations.get(root.primary);
    if (exclusiveSource && input.kind !== "source")
        throw Error("Expected a direct source for exclusive placement.");
    if (selectedInput && input.kind !== "transform")
        throw Error("Expected an upstream selection transform.");
    return {
        members,
        outputs,
        privateSource: exclusiveSource ? root.primary : undefined,
        selectionBase:
            selectedInput && input.kind === "transform"
                ? input.primary
                : undefined,
    };
}

/**
 * Relations follow their inputs. Assign slots and discover consumers in
 * that order, before changing any ownership in the graph.
 * @param {Relations} relations
 * @param {ReadonlyMap<symbol, {input: symbol}>} collectors
 * @param {Region} region
 */
export function planRegion(relations, collectors, region) {
    const span = "first" in region ? traceSpan(relations, region) : undefined;
    const members = "members" in region ? region.members : span.members;
    const leaves = new Set(members);
    // A named relation can acquire external readers even when another
    // transform already uses it inside this region.
    const publications = "members" in region ? region.publications : undefined;
    const exposed = new Set(publications);

    /** @param {symbol} input */
    function consume(input) {
        if (input === span?.privateSource)
            throw Error("Cannot consume a private deferred source.");
        if (!members.has(input)) return;
        if (span && !span.outputs.includes(input))
            throw new Error("Cannot consume an unexported deferred relation.");
        exposed.add(input);
    }

    /** @type {Map<symbol, number>} */
    const slots = new Map();
    /** @type {Map<symbol, number>} */
    const parameters = new Map();
    /** @type {Map<symbol, number>} */
    const sides = new Map();
    const steps = [];
    /** @type {symbol | undefined} */
    let primary;

    for (const [handle, node] of relations) {
        if (node.kind === "source") continue;
        for (const [, input] of node.sides) consume(input);
        if (!members.has(handle)) {
            consume(node.primary);
            // Row indices also depend on their backing table.
            if (node.boundary) consume(node.boundary.base);
            continue;
        }

        if (node.cache || node.boundary)
            throw new Error("Expected new, unplaced transforms.");
        if (node.deferred || node.operator.output || node.operator.ready)
            throw new Error("Expected ordinary deferred transforms.");
        for (const [, input] of node.sides)
            if (relations.get(input).kind !== "source")
                throw new Error("Deferred side inputs must be direct sources.");

        if (members.has(node.primary)) leaves.delete(node.primary);
        else {
            if (primary)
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
    for (const { input } of collectors.values()) consume(input);

    // These are eligible slots. Named slots wait for an external reader.
    const outputs = span?.outputs ?? Array.from(leaves.union(exposed));
    return {
        primary,
        outputs,
        outputIndices: publications?.size
            ? outputs
                  .keys()
                  .filter((i) => !publications.has(outputs[i]))
                  .toArray()
            : undefined,
        selectionBase: span?.selectionBase,
        privateSource: span?.privateSource,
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

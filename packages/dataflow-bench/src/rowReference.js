/** @typedef {import("../../core/src/spec/transform.js").TransformParams} Spec */
/** @typedef {import("../../core/src/data/dataReadout.js").Datum} Datum */
/** @typedef {import("../../core/src/spec/channel.js").Scalar} Scalar */
/** @typedef {{key: Scalar[] | null, files: readonly {file?: string, rows: readonly Datum[]}[]}} InputFacet */

/** @typedef {import("../../core/src/types/flowBatch.js").FlowBatch} FlowBatch */
/** @typedef {{behavior: number, addChild: (child: RowNode) => void, initializeOnce: () => void}} RowNode */
/**
 * @typedef {RowNode & {
 *   reset: () => void,
 *   beginBatch: (batch: FlowBatch) => void,
 *   handle: (row: Datum) => void,
 *   complete: () => void,
 *   visit: (visitor: (node: RowNode) => void) => void,
 *   getData: () => Iterable<Datum>,
 *   disposeSubtree: () => void,
 * }} RowCollector
 */

/**
 * @typedef {[
 *   { default: new (params: undefined, view: import("../../core/src/view/view.js").default) => RowCollector },
 *   { BEHAVIOR_MODIFIES: number },
 *   { optimizeFlowGraph(root: RowNode): void },
 *   { default: new () => RowNode },
 *   { default(spec: Spec, view: import("../../core/src/view/view.js").default): RowNode },
 *   typeof import("../../core/src/paramRuntime/viewParamRuntime.js")
 * ]} RowModules
 */

/** @param {URL} core */
export async function loadRowReference(core) {
    // Follow the static import order through Core's transform registration cycle.
    const modules = /** @type {RowModules} */ ([
        await import(new URL("data/collector.js", core).href),
        await import(new URL("data/flowNode.js", core).href),
        await import(new URL("data/flowOptimizer.js", core).href),
        await import(new URL("data/transforms/clone.js", core).href),
        await import(new URL("data/transforms/transformFactory.js", core).href),
        await import(new URL("paramRuntime/viewParamRuntime.js", core).href),
    ]);
    /**
     * Run Core's ordinary buffered replay with the chosen source checkout.
     * @param {readonly Spec[]} specs
     * @param {Readonly<Record<string, unknown>>} [initial]
     */
    return (specs, initial = {}) => createRowReference(modules, specs, initial);
}

/**
 * Adapted from the paused columnar PoC's dataflow-bench row harness.
 * @param {RowModules} modules
 * @param {readonly Spec[]} specs
 * @param {Readonly<Record<string, unknown>>} initial
 */
function createRowReference(modules, specs, initial) {
    const [
        { default: Collector },
        { BEHAVIOR_MODIFIES },
        { optimizeFlowGraph },
        { default: Clone },
        { default: createTransform },
        { default: ViewParamRuntime },
    ] = modules;
    const paramRuntime = new ViewParamRuntime(undefined, undefined, undefined);
    const view = /** @type {import("../../core/src/view/view.js").default} */ (
        /** @type {unknown} */ ({ paramRuntime })
    );
    const setters = Object.fromEntries(
        Object.entries(initial).map(([name, value]) => [
            name,
            paramRuntime.allocateSetter(name, value),
        ])
    );
    const source = new Collector(undefined, view);
    /** @type {RowNode} */
    let previous = source;
    for (const spec of specs) {
        const transform = createTransform(spec, view);
        if (transform.behavior & BEHAVIOR_MODIFIES) {
            const clone = new Clone();
            previous.addChild(clone);
            previous = clone;
        }
        previous.addChild(transform);
        previous = transform;
    }
    const collector = new Collector(undefined, view);
    previous.addChild(collector);
    optimizeFlowGraph(source);
    source.visit((node) => node.initializeOnce());

    /** @param {readonly InputFacet[]} facets */
    function submit(facets) {
        source.reset();
        for (const { key, files } of facets) {
            if (key !== null)
                source.beginBatch({ type: "facet", facetId: key });
            for (const { file, rows } of files) {
                source.beginBatch({ type: "file", url: file });
                for (const row of rows) source.handle(row);
            }
        }
        source.complete();
    }

    /** @param {Readonly<Record<string, unknown>>} parameters */
    function replay(parameters) {
        paramRuntime.runInTransaction(() => {
            for (const [name, value] of Object.entries(parameters))
                setters[name](value);
        });
        paramRuntime.flushNow();
    }

    return {
        submit,
        replay,
        read() {
            return Array.from(collector.getData());
        },
        dispose() {
            source.disposeSubtree();
            paramRuntime.dispose();
        },
    };
}

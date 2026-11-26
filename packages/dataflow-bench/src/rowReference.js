import Collector from "../../core/src/data/collector.js";
import { BEHAVIOR_MODIFIES } from "../../core/src/data/flowNode.js";
import { optimizeFlowGraph } from "../../core/src/data/flowOptimizer.js";
import Clone from "../../core/src/data/transforms/clone.js";
import createTransform from "../../core/src/data/transforms/transformFactory.js";
import ViewParamRuntime from "../../core/src/paramRuntime/viewParamRuntime.js";

/** @typedef {import("../../core/src/spec/transform.js").TransformParams} Spec */
/** @typedef {import("../../core/src/data/flowNode.js").Datum} Datum */
/** @typedef {import("../../core/src/spec/channel.js").Scalar} Scalar */
/** @typedef {{key: Scalar[] | null, files: readonly {file?: string, rows: readonly Datum[]}[]}} InputFacet */

/**
 * Run the pinned Core row transforms through their ordinary buffered replay.
 * Adapted from the paused columnar PoC's dataflow-bench row harness.
 * @param {readonly Spec[]} specs
 * @param {Readonly<Record<string, unknown>>} [initial]
 */
export function rowReference(specs, initial = {}) {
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
    /** @type {import("../../core/src/data/flowNode.js").default} */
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

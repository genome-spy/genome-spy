/* global Worker, URL, performance, structuredClone */
import { createHeadlessEngine } from "../src/genomeSpy/headlessBootstrap.js";
import { awaitSubtreeLazyReady } from "../src/view/dataReadiness.js";

/** Count distinct backing buffers in these numeric replies. This excludes
 * object headers, ordinary arrays and message framing.
 * @param {unknown} value
 * @param {Set<ArrayBufferLike>} [seen]
 */
function bufferBytes(value, seen = new Set()) {
    if (ArrayBuffer.isView(value)) {
        if (seen.has(value.buffer)) return 0;
        seen.add(value.buffer);
        return value.buffer.byteLength;
    }
    let bytes = 0;
    if (value && typeof value === "object")
        for (const child of Object.values(value))
            bytes += bufferBytes(child, seen);
    return bytes;
}

/**
 * Run from an idle demo tab. One job at a time, no drawing or artificial
 * delay. Time the installed Core handler separately from reading event.data.
 * @param {"count"|"unused"|"unchanged"|"selection"} scenario
 * @param {number} [size]
 * @param {number} [iterations]
 * @param {boolean} [typed] Replace the inline array with a Float64 column.
 */
export async function measureExports(
    scenario,
    size = 200000,
    iterations = 100,
    typed = false
) {
    /** @type {Worker} */
    let worker;
    const sibling = scenario === "unchanged";
    const filter = /** @type {const} */ ({
        type: "filter",
        expr: "datum.x < cutoff",
    });
    /** @type {import("../src/data/worker/region.js").Spec[]} */
    const pipeline = [filter];
    if (scenario === "unused")
        pipeline.push({ type: "publish", dataset: "selected" });
    if (scenario !== "selection") pipeline.push({ type: "aggregate" });

    const { view, context } = await createHeadlessEngine(
        {
            data: { values: Array.from({ length: size }, (_, x) => ({ x })) },
            params: [{ name: "cutoff", value: 1 }],
            execution: "worker",
            transform: sibling
                ? [{ type: "filter", expr: "datum.x >= 0" }]
                : pipeline,
            layer: [
                {
                    name: "changing",
                    transform: sibling ? pipeline : [],
                    mark: "point",
                },
                ...(sibling
                    ? [{ name: "stable", mark: /** @type {const} */ ("point") }]
                    : []),
            ],
        },
        {
            contextOptions: {
                dataflowWorkerFactory: () => {
                    worker = new Worker(
                        new URL("../src/worker.js", import.meta.url),
                        { type: "module" }
                    );
                    return worker;
                },
            },
        }
    );
    try {
        if (typed) {
            const [source] = context.dataFlow.dataSources;
            const x = Float64Array.from({ length: size }, (_, i) => i);
            source.reset();
            source.acceptColumnBlock(
                { type: "file" },
                { length: size, columns: { x } }
            );
            source.complete();
            await awaitSubtreeLazyReady(context, view, undefined);
        }
        const handle = worker.onmessage;
        const totals = { worker: 0, read: 0, publish: 0, elapsed: 0 };
        let publications = 0;
        let replies = 0;
        let transfer = 0;
        /** @type {unknown} */
        let last;
        const changing = view
            .getDescendants()
            .find((v) => v.name === "changing")
            .getDataReadout();
        if (sibling)
            view.getDescendants()
                .find((v) => v.name === "stable")
                .getDataReadout()
                .observe(() => publications++);

        /** @param {number} i */
        async function change(i) {
            const cutoff = 2 - (i % 2);
            view.paramRuntime.setValue("cutoff", cutoff);
            await view.paramRuntime.whenPropagated();
            await awaitSubtreeLazyReady(context, view, undefined);
            const count =
                scenario === "selection"
                    ? changing.getItemCount()
                    : changing.getData()[Symbol.iterator]().next().value.count;
            if (count !== cutoff) throw Error("Unexpected cutoff result");
        }

        for (let i = 0; i < 10; i++) await change(i);
        publications = 0;
        worker.onmessage = (event) => {
            const start = performance.now();
            const data = event.data;
            const read = performance.now();
            handle.call(worker, event);
            totals.publish += performance.now() - read;
            totals.read += read - start;
            totals.worker += data.ms;
            transfer = data.bytes;
            last = data.outcome;
            replies++;
        };
        const start = performance.now();
        for (let i = 0; i < iterations; i++) await change(i);
        totals.elapsed = performance.now() - start;
        if (replies !== iterations) throw Error("Unexpected reply count");

        // A separate local clone estimates the cost of copying this payload.
        // It does not isolate serialization inside postMessage.
        const cloneStart = performance.now();
        for (let i = 0; i < iterations; i++) structuredClone(last);
        const clone = performance.now() - cloneStart;
        return {
            scenario,
            typed,
            replies,
            publications,
            bufferBytes: bufferBytes(last),
            transfer,
            ...Object.fromEntries(
                Object.entries({ ...totals, clone }).map(([key, ms]) => [
                    key,
                    Math.round((ms * 1000) / iterations),
                ])
            ),
        };
    } finally {
        view.disposeSubtree();
    }
}

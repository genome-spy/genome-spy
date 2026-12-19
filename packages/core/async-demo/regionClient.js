/* global Worker, URL, performance */
import { mapBlocks } from "../src/data/columnar/block.js";
import { cigarRecipe, cigarRegion } from "./region.js";

/** @typedef {import("../src/data/columnar/graph.js").DeferredRequest} Request */
/** @typedef {import("../src/data/columnar/block.js").Table} Table */
/** @typedef {{recipe?: ReturnType<typeof cigarRecipe>, table?: Table, value: unknown, delay: number}} Job */

/**
 * The binding starts at most one job at a time and owns the waiting input.
 * The worker retains the installed columns across cutoff changes.
 * @param {import("../src/data/columnarViewBinding.js").default} binding
 * @param {()=>number} delay
 * @param {(error: unknown) => void} report
 * @param {(sentTable:boolean, postMs:number, computeMs:number)=>void} measure
 */
export function placeSummaries(binding, delay, report, measure) {
    const span = cigarRegion(binding);
    const recipe = cigarRecipe(binding, span);
    const first = recipe.steps[0].operation;
    if (first.type !== "flattenCigar" || !first.copyFields)
        throw Error("Expected CIGAR expansion with explicit input fields.");
    const fields = new Set([
        first.start ?? "start",
        first.cigar ?? "cigar",
        ...first.copyFields,
    ]);

    // Preserve physical indices and selections. Other BAM columns include
    // lazy strings whose readers cannot be cloned.
    /** @param {Table} table */
    function project(table) {
        return mapBlocks(table, (block) => ({
            ...block,
            columns: Object.fromEntries(
                Object.entries(block.columns).filter(([name]) =>
                    fields.has(name)
                )
            ),
        }));
    }

    const output = binding.defer(
        span,
        ({ start }) => {
            if (start) send(start);
        },
        report
    );

    /** @type {Worker | undefined} */
    let worker;
    let revision = -1;
    binding.root.registerDisposer(dispose);

    function createWorker() {
        const instance = new Worker(
            new URL("./regionWorker.js", import.meta.url),
            {
                type: "module",
            }
        );
        instance.onerror = (event) => {
            event.preventDefault();
            stop(event.message || "Summary worker stopped.");
        };
        instance.onmessageerror = () =>
            stop("Cannot read the summary worker reply.");
        return instance;
    }

    /** @param {Request} request */
    function send(request) {
        // The binding treats synchronous startup and send failures as fatal
        // for this region while continuing to publish the other tracks.
        worker ??= createWorker();
        const { input, parameter } = request;
        const start = performance.now();
        const sentTable = input.revision !== revision;
        try {
            /** @type {Job} */
            const job = {
                recipe: revision === -1 ? recipe : undefined,
                table: sentTable ? project(input.table) : undefined,
                value: parameter?.value,
                delay: delay(),
            };
            worker.postMessage(job);
            revision = input.revision;
            const postMs = performance.now() - start;
            worker.onmessage = ({ data }) => {
                worker.onmessage = null;
                measure(sentTable, postMs, data.ms);
                binding.completeDeferred(
                    new Map([[output, { request, outcome: data.outcome }]])
                );
            };
        } catch (error) {
            dispose();
            throw error;
        }
    }

    function dispose() {
        if (!worker) return;
        worker.onmessage = worker.onerror = worker.onmessageerror = null;
        worker.terminate();
        worker = undefined;
    }

    /** @param {string} message */
    function stop(message) {
        dispose();
        binding.completeDeferred(
            new Map([[output, { fatal: Error(message) }]])
        );
    }
}

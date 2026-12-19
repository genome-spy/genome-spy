/* global Worker, URL, performance */
import { mapBlocks } from "../src/data/columnar/block.js";
import { workerRecipe, cigarRegion, pileupRegion } from "./region.js";
import { projections } from "./bamPileupSpec.js";
import { unpack } from "./pileupColumns.js";

/** @typedef {import("../src/data/columnar/graph.js").DeferredRequest} Request */
/** @typedef {import("../src/data/columnar/block.js").Table} Table */
/** @typedef {{recipe?: ReturnType<typeof workerRecipe>, fields?:string[][], table?:Table, values:unknown[], sides:(Table | undefined)[], delay:number}} Job */

/**
 * The binding starts at most one job at a time and owns the waiting input.
 * The worker retains the installed columns across cutoff changes.
 * @param {import("../src/data/columnarViewBinding.js").default} binding
 * @param {()=>number} delay
 * @param {(error: unknown) => void} report
 * @param {(sentTable:boolean, postMs:number, computeMs:number)=>void} measure
 * @param {boolean} [full]
 */
export function placeRegion(binding, delay, report, measure, full = false) {
    const span = full
        ? pileupRegion(binding, Array.from(projections.keys()))
        : cigarRegion(binding);
    const plan = binding.defer(
        span,
        ({ start }) => {
            if (start) send(start);
        },
        report
    );
    const { output } = plan;
    const recipe = workerRecipe(plan);
    const first = recipe.steps[0].operation;
    const fields =
        first.type === "flattenCigar" && first.copyFields
            ? new Set([
                  first.start ?? "start",
                  first.cigar ?? "cigar",
                  ...first.copyFields,
              ])
            : undefined;
    if (!full && !fields)
        throw Error("Expected CIGAR expansion with explicit input fields.");

    // Full mode receives cloneable string backings from the reader worker.
    /** @param {Table} table */
    function project(table) {
        if (full) return table;
        return mapBlocks(table, (block) => ({
            ...block,
            columns: Object.fromEntries(
                Object.entries(block.columns).filter(([name]) =>
                    fields.has(name)
                )
            ),
        }));
    }

    /** @type {number[]} */
    let sideRevisions = [];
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
            stop(event.message || "Region worker stopped.");
        };
        instance.onmessageerror = () =>
            stop("Cannot read the region worker reply.");
        return instance;
    }

    /** @param {Request} request */
    function send(request) {
        // The binding treats synchronous startup and send failures as fatal
        // for this region while continuing to publish the other tracks.
        worker ??= createWorker();
        const { input, parameters, sides } = request;
        const start = performance.now();
        const sentTable = input.revision !== revision;
        try {
            /** @type {Job} */
            const job = {
                recipe: revision === -1 ? recipe : undefined,
                table: sentTable ? project(input.table) : undefined,
                values: parameters.map((p) => p.value),
                sides: sides.map((s, i) =>
                    s.revision === sideRevisions[i] ? undefined : s.table
                ),
                fields:
                    full && revision === -1
                        ? Array.from(projections.values())
                        : undefined,
                delay: delay(),
            };
            worker.postMessage(job);
            revision = input.revision;
            sideRevisions = sides.map((s) => s.revision);
            const postMs = performance.now() - start;
            worker.onmessage = ({ data }) => {
                worker.onmessage = null;
                measure(sentTable, postMs, data.ms);
                const outcome = data.packed
                    ? {
                          status: /** @type {const} */ ("batch"),
                          tables: restoreTables(
                              data.packed,
                              request.input.table
                          ),
                      }
                    : data.outcome;
                binding.completeDeferred(
                    new Map([[output, { request, outcome }]])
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

/** The lab has a single file and facet. Carry their host identity through projection.
 * @param {import("./pileupColumns.js").ExportTable[]} packed @param {Table} input
 * @returns {Table[]}
 */
function restoreTables(packed, input) {
    const [facet] = input;
    return packed.map((table) => [
        {
            ...facet,
            blocks: [{ ...unpack(table), file: facet.blocks[0]?.file }],
        },
    ]);
}

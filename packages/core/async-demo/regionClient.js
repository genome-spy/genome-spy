/* global performance */
import { createSession } from "./workerSession.js";
import { WorkerBamSource } from "./workerBamSource.js";
import { mapBlocks } from "../src/data/columnar/block.js";
import { workerRecipe } from "../src/data/worker/region.js";
import { cigarRegion, pileupRegion } from "./region.js";
import { projections } from "./bamPileupSpec.js";
import { unpack } from "./pileupColumns.js";

/** @typedef {import("../src/data/columnar/graph.js").DeferredRequest} Request */
/** @typedef {import("../src/data/columnar/block.js").Table} Table */
/** @typedef {{recipe?: ReturnType<typeof workerRecipe>, fields?:string[][], table?:Table, windowId?:number, values:unknown[], sides:(Table | undefined)[], delay:number}} Job */

/**
 * The binding starts at most one job at a time and owns the waiting input.
 * The worker retains the installed columns across cutoff changes.
 * @param {import("../src/data/columnarViewBinding.js").default} binding
 * @param {()=>number} delay
 * @param {(error: unknown) => void} report
 * @param {(sentTable:boolean, postMs:number, computeMs:number)=>void} measure
 * @param {"summary" | "full" | "resident"} [mode]
 */
export function placeRegion(binding, delay, report, measure, mode = "summary") {
    const full = mode !== "summary";
    const resident = mode === "resident";
    const span = full
        ? pileupRegion(binding, Array.from(projections.keys()))
        : cigarRegion(binding);
    const plan = binding.defer(
        { ...span, exclusiveSource: resident },
        ({ start }) => {
            // Only transport and decode failures stop the region. A host observer
            // can throw after the next job has already been dispatched.
            if (start) void send(start).then(publish, stop).catch(report);
        },
        report
    );
    const { output } = plan;
    const source =
        plan.source instanceof WorkerBamSource ? plan.source : undefined;
    if (resident && !source) throw Error("Expected a worker BAM source.");
    if (source) source.resident = true;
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
    /** @type {ReturnType<typeof createSession> | undefined} */
    let owned;
    let revision = -1;
    binding.root.registerDisposer(() =>
        owned?.close(Error("Region disposed."))
    );

    /** @param {Request} request */
    async function send(request) {
        const session = source ? source.session : (owned ??= createSession());
        const { input, parameters, sides } = request;
        const start = performance.now();
        const changed = input.revision !== revision;
        const [facet] = input.table;
        /** @type {Job} */
        const job = {
            recipe: revision === -1 ? recipe : undefined,
            table: changed && !resident ? project(input.table) : undefined,
            windowId:
                changed && resident
                    ? /** @type {number} */ (
                          facet.blocks[0].columns.windowId[0]
                      )
                    : undefined,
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
        const pending = session.request({ type: "compute", job });
        const postMs = performance.now() - start;
        revision = input.revision;
        sideRevisions = sides.map((s) => s.revision);
        const { result } = await pending;
        if (binding.root.isDisposed) return;
        const outcome = result.packed
            ? {
                  status: /** @type {const} */ ("batch"),
                  results: restoreResults(result.packed, input.table),
              }
            : result.outcome;
        return { request, outcome, changed, postMs, computeMs: result.ms };
    }

    /** @param {Awaited<ReturnType<typeof send>>} reply */
    function publish(reply) {
        if (!reply || binding.root.isDisposed) return;
        const { request, outcome, changed, postMs, computeMs } = reply;
        binding.completeDeferred(new Map([[output, { request, outcome }]]));
        measure(changed, postMs, computeMs);
    }

    /** @param {unknown} fatal */
    function stop(fatal) {
        if (binding.root.isDisposed) return;
        binding.completeDeferred(new Map([[output, { fatal }]]));
    }
}

/** The lab has a single file and facet. Carry their host identity through projection.
 * @param {import("./pileupColumns.js").PackedResult[]} packed @param {Table} input
 * @returns {import("../src/data/columnar/graph.js").ExportResult[]}
 */
function restoreResults(packed, input) {
    const [facet] = input;
    return packed.map((table) => {
        if ("status" in table) return table;
        const block = { ...unpack(table), file: facet.blocks[0]?.file };
        return { status: "ready", table: [{ ...facet, blocks: [block] }] };
    });
}

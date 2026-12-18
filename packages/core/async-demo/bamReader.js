/* global performance */
import { BamFile } from "@gmod/bam";
import { packBamReads } from "../src/data/sources/lazy/bamSource.js";
import { createBamGraph } from "./bamGraph.js";
import { sameRegion } from "./bamWindow.js";

/** @typedef {import("./bamWindow.js").Request & {intervals:import("./bamGraph.js").Interval[]}} Query */

/** Keep one index and one packed window alive per source session.
 * @param {string} bamUrl
 * @param {AbortSignal} signal
 */
export function createReader(bamUrl, signal) {
    const bam = new BamFile({ bamUrl, baiUrl: bamUrl + ".bai" });
    /** @type {Awaited<ReturnType<typeof load>>} */
    let cached;

    /** @param {Query} query */
    async function load({ region, intervals }) {
        const start = performance.now();
        await bam.getHeader({ signal });
        const chunks = await Promise.all(
            intervals.map(async ({ chrom, start, end }) => ({
                chrom,
                records: await bam.getRecordsForRange(chrom, start, end, {
                    signal,
                }),
            }))
        );
        signal.throwIfAborted();
        const loaded = performance.now();
        const block = packBamReads(
            chunks,
            [],
            true,
            (field) => field === "name" || field === "cigar"
        );
        const packed = performance.now();
        const compute = createBamGraph(block, intervals);
        return {
            region,
            compute,
            source: {
                records: block.length,
                loadMs: loaded - start,
                packMs: packed - loaded,
            },
        };
    }
    /** @param {Query} query */
    return async (query) => {
        if (!cached || !sameRegion(cached.region, query.region))
            cached = await load(query);
        signal.throwIfAborted();
        return { ...cached.compute(query.minMapq), source: cached.source };
    };
}
/** @typedef {Awaited<ReturnType<ReturnType<typeof createReader>>>} WindowResult */

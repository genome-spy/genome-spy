/* global performance */
import { BamFile } from "@gmod/bam";
import { packBamReads } from "../src/data/sources/lazy/bamSource.js";
import { locus, createBamGraph } from "./bamGraph.js";

/** Fetch exactly one genomic interval. Use the same in-realm BGZF decoding
 * in both placements to avoid introducing another pool into the comparison.
 * @param {string} bamUrl
 * @param {AbortSignal} signal
 */
export async function openWindow(bamUrl, signal) {
    const start = performance.now();
    const bam = new BamFile({ bamUrl, baiUrl: bamUrl + ".bai" });
    await bam.getHeader({ signal });
    const { chrom, start: lo, end: hi } = locus;
    const records = await bam.getRecordsForRange(chrom, lo, hi, { signal });
    signal.throwIfAborted();
    const loaded = performance.now();
    const block = packBamReads(
        [{ chrom, records }],
        [],
        true,
        (field) => field === "name" || field === "cigar"
    );
    const packed = performance.now();
    const graph = createBamGraph(block);
    const source = {
        records: records.length,
        loadMs: loaded - start,
        packMs: packed - loaded,
    };
    /** @param {number} minMapq */
    return (minMapq) => ({ ...graph(minMapq), source });
}

/** @typedef {ReturnType<Awaited<ReturnType<typeof openWindow>>>} WindowResult */

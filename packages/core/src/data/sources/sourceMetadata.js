import { annotateSpecError } from "../../utils/specError.js";

/**
 * @param {import("./lazy/bamSource.js").ReadChunk[]} chunks
 * @param {number} windowSpan
 */
export function bamMetadata(chunks, windowSpan) {
    const stats = { readCount: 0, totalBases: 0, cigarOpCount: 0, windowSpan };
    for (const { records } of chunks) {
        stats.readCount += records.length;
        for (const record of records) {
            stats.totalBases += record.seq_length;
            stats.cigarOpCount += record.num_cigar_ops;
        }
    }
    return Object.freeze(stats);
}

/**
 * Reserve the name before view expressions bind, without loading the reader.
 * @param {import("../../spec/data.js").Data | undefined} data
 * @param {import("../../paramRuntime/viewParamRuntime.js").default} runtime
 */
export function bindMetadata(data, runtime) {
    if (!data || !("lazy" in data) || data.lazy.type !== "bam") return;
    const name = data.lazy.metadataParam;
    if (name === undefined) return;

    try {
        if (typeof name !== "string" || name === "datum") {
            throw new Error("Expected a parameter name other than datum.");
        }
        return runtime.registerSourceParam(name, bamMetadata([], 0));
    } catch (error) {
        throw annotateSpecError(
            error,
            runtime.getSpecLocation(data, ["lazy", "metadataParam"])
        );
    }
}

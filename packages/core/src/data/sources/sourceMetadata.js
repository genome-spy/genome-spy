import { annotateSpecError } from "../../utils/specError.js";

/**
 * @param {import("./lazy/bamWindow.js").ReadChunk[]} chunks
 */
export function bamMetadata(chunks) {
    const stats = { readCount: 0, totalBases: 0, cigarOpCount: 0 };
    for (const { records } of chunks) {
        stats.readCount += records.length;
        for (const record of records) {
            stats.totalBases += record.seq_length;
            stats.cigarOpCount += record.num_cigar_ops;
        }
    }
    return stats;
}

/** @param {import("../../spec/data.js").LazyDataParams["type"]} type */
export function initialMetadata(type) {
    switch (type) {
        case "bam":
            return bamMetadata([]);
        case "higlass":
            return { binSize: 0, tileCount: 0, cellCount: 0, zoomLevel: 0 };
        case "hic":
            return {
                binSize: 0,
                tileCount: 0,
                cellCount: 0,
                normalization: "",
            };
        case "bigwig":
            return {
                rowCount: 0,
                fileCount: 0,
                summaryFileCount: 0,
            };
        case "figwig":
            return {
                rowCount: 0,
                trackCount: 0,
                binSize: 0,
                useSummaries: false,
            };
        case "vcf":
            return {
                rowCount: 0,
                fileCount: 0,
                sampleCounts: Object.freeze(/** @type {number[]} */ ([])),
            };
        case "gff3":
            return {
                rowCount: 0,
                fileCount: 0,
                featureLineCount: 0,
            };
        case "tabix":
        case "bigbed":
            return { rowCount: 0, fileCount: 0 };
        default:
            throw new Error("Unsupported metadata source: " + type);
    }
}

/** @typedef {ReturnType<typeof initialMetadata>} SourceMetadata */

/**
 * Use the same linearized interval as the accepted dataflow publication.
 * Matrix tiles have no single-axis coverage.
 * @param {SourceMetadata} stats
 * @param {readonly number[] | null} [loadedDomain]
 */
export function metadataSnapshot(stats, loadedDomain = null) {
    if ("tileCount" in stats) return Object.freeze(stats);
    return Object.freeze({
        ...stats,
        loadedDomain: loadedDomain && Object.freeze(loadedDomain),
        windowSpan: loadedDomain ? loadedDomain[1] - loadedDomain[0] : 0,
    });
}

/**
 * Reserve the name before view expressions bind, without loading the reader.
 * @param {import("../../spec/data.js").Data | undefined} data
 * @param {import("../../paramRuntime/viewParamRuntime.js").default} runtime
 */
export function bindMetadata(data, runtime) {
    if (!data || !("lazy" in data) || !("metadataParam" in data.lazy)) return;
    const name = data.lazy.metadataParam;
    if (name === undefined) return;

    try {
        if (typeof name !== "string" || name === "datum") {
            throw new Error("Expected a parameter name other than datum.");
        }
        return runtime.registerSourceParam(
            name,
            metadataSnapshot(initialMetadata(data.lazy.type))
        );
    } catch (error) {
        throw annotateSpecError(
            error,
            runtime.getSpecLocation(data, ["lazy", "metadataParam"])
        );
    }
}

import { annotateSpecError } from "../../utils/specError.js";

/** @param {number} windowSpan */
export function bamMetadata(windowSpan) {
    return { readCount: 0, totalBases: 0, cigarOpCount: 0, windowSpan };
}

/**
 * Reserve the name before view expressions bind, without loading the reader.
 * @param {import("../../spec/data.js").Data | undefined} data
 * @param {import("../../paramRuntime/viewParamRuntime.js").default} runtime
 */
export function registerSourceMetadata(data, runtime) {
    if (!data || !("lazy" in data) || data.lazy.type !== "bam") return;
    const { metadataParam } = data.lazy;
    if (metadataParam === undefined) return;
    try {
        if (typeof metadataParam !== "string" || metadataParam === "datum") {
            throw new Error("Expected a parameter name other than datum.");
        }
        return runtime.registerSourceParam(
            metadataParam,
            Object.freeze(bamMetadata(0))
        );
    } catch (error) {
        throw annotateSpecError(
            error,
            runtime.getSpecLocation(data, ["lazy", "metadataParam"])
        );
    }
}

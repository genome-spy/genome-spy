import { formatRange } from "./genome/locusFormat.js";

export { parseCoordinates } from "./genome/parseCoordinates.js";

/**
 * Formats chromosome-relative half-open endpoints as one-based inclusive text.
 * Fractional positions cover the enclosing integer interval. Whole-genome
 * numeric offsets and cross-contig upper endpoints at zero require assembly
 * conversion before formatting.
 *
 * @param {import("./types/coordinates.js").CoordinateInterval} interval
 * @returns {string}
 */
export function formatCoordinates([begin, end]) {
    if (
        !begin.chrom ||
        !end.chrom ||
        !Number.isFinite(begin.pos) ||
        !Number.isFinite(end.pos) ||
        begin.pos < 0 ||
        end.pos <= 0 ||
        !Number.isSafeInteger(Math.floor(begin.pos)) ||
        !Number.isSafeInteger(Math.ceil(end.pos)) ||
        (begin.chrom === end.chrom && begin.pos >= end.pos)
    ) {
        throw new Error(
            "Expected a nonempty chromosome-relative half-open interval."
        );
    }
    return formatRange(begin, end);
}

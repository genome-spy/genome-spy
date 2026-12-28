import { passThrough } from "../derivedFields.js";
import { finishFilter, mapBlocks, physicalIndex, rowCount } from "../block.js";
import { bindDictionaryMatch, bindField, fieldPath } from "../fields.js";
import { bindChromosomeOffsets } from "./linearizeGenomicCoordinate.js";
import { preserveOrdering } from "../ordering.js";

/** @typedef {import("./linearizeGenomicCoordinate.js").LinearizationAssembly["chromosomeOffsets"]} Offsets */

export const windowInput = "\0filterViewportWindow";
export const offsetsInput = "\0filterViewportOffsets";

const empty = new Uint32Array(0);

/**
 * @param {import("../../../spec/transform.js").FilterViewportParams} spec
 * @param {import("../fields.js").LocateField} [locate]
 * @returns {import("../operator.js").Operator}
 */
export function createFilterViewport(spec, locate = fieldPath) {
    const start = locate(spec.start, "start");
    const end = spec.end !== undefined && locate(spec.end, "end");
    const chrom = spec.chrom !== undefined && locate(spec.chrom, "chrom");
    const fields = new Set([start[0]]);
    if (end) fields.add(end[0]);
    if (chrom) fields.add(chrom[0]);

    return {
        name: "filterViewport",
        parameters: chrom ? [windowInput, offsetsInput] : [windowInput],
        ...passThrough(fields),
        run(input, values) {
            const window = /** @type {number[] | null} */ (values[windowInput]);
            const offsets = /** @type {Offsets} */ (values[offsetsInput]);
            const getOffset = chrom && bindChromosomeOffsets(offsets);

            const output = mapBlocks(input, (block) => {
                const count = rowCount(block);
                if (!count) return block;
                if (!window) return { ...block, selection: empty };

                const [lower, upper] = window;
                const readStart = bindField(block, start);
                const readEnd = end && bindField(block, end);
                const readChrom = chrom && bindField(block, chrom);
                const byCode = chrom
                    ? bindDictionaryMatch(block, chrom, offsets)
                    : undefined;
                const positions = new Uint32Array(count);
                let size = 0;
                for (let i = 0; i < count; i++) {
                    const row = physicalIndex(block, i);
                    const offset =
                        byCode?.(row) ??
                        (readChrom ? getOffset(readChrom(row)) : 0);
                    const a = readStart(row);
                    const b = readEnd ? readEnd(row) : a;
                    if (
                        !Number.isFinite(a) ||
                        (readEnd && (!Number.isFinite(b) || b <= a))
                    )
                        throw new Error(
                            "filterViewport requires finite positions and nonempty intervals."
                        );

                    const left = offset + a;
                    if (
                        left < upper &&
                        (readEnd ? offset + b > lower : left >= lower)
                    )
                        positions[size++] = row;
                }
                return finishFilter(block, positions, size, { compact: true });
            });
            return preserveOrdering(input, output, { filtered: true });
        },
    };
}

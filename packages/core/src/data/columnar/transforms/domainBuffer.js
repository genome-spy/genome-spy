import { mapBlocks, physicalIndex, rowCount } from "../block.js";
import { bindField, fieldPath } from "../fields.js";
import { bindChromosomeOffsets } from "./linearizeGenomicCoordinate.js";
import { preserveOrdering } from "../ordering.js";

/** @typedef {{lo:number, hi:number, span:number}} BufferWindow */

/** @typedef {import("./linearizeGenomicCoordinate.js").LinearizationAssembly["chromosomeOffsets"]} Offsets */

export const windowInput = "\0domainBufferWindow";
export const offsetsInput = "\0domainBufferOffsets";

const empty = new Uint32Array(0);

/**
 * @param {import("../../../spec/transform.js").DomainBufferParams} spec
 * @param {import("../fields.js").LocateField} [locate]
 * @returns {import("../graph.js").Operator}
 */
export function createDomainBuffer(spec, locate = fieldPath) {
    const start = locate(spec.start, "start");
    const end = spec.end !== undefined && locate(spec.end, "end");
    const chrom = spec.chrom !== undefined && locate(spec.chrom, "chrom");
    const fields = new Set([start[0]]);
    if (end) fields.add(end[0]);
    if (chrom) fields.add(chrom[0]);

    return {
        name: "domainBuffer",
        parameters: chrom ? [windowInput, offsetsInput] : [windowInput],
        fieldOrigin: () => "input",
        inputFields: (demand) => (demand === "*" ? "*" : demand.union(fields)),
        run(input, values) {
            const window = /** @type {BufferWindow | null} */ (
                values[windowInput]
            );
            const getOffset =
                chrom &&
                bindChromosomeOffsets(
                    /** @type {Offsets} */ (values[offsetsInput])
                );

            const output = mapBlocks(input, (block) => {
                const count = rowCount(block);
                if (!count) return block;
                if (!window) return { ...block, selection: empty };

                const readStart = bindField(block, start);
                const readEnd = end && bindField(block, end);
                const readChrom = chrom && bindField(block, chrom);
                const positions = new Uint32Array(count);
                let size = 0;
                for (let i = 0; i < count; i++) {
                    const row = physicalIndex(block, i);
                    const offset = readChrom ? getOffset(readChrom(row)) : 0;
                    const a = readStart(row);
                    const b = readEnd ? readEnd(row) : a;
                    const finite = Number.isFinite(a) && Number.isFinite(b);
                    if (!finite || (readEnd && b <= a))
                        throw new Error(
                            "domainBuffer requires finite positions and nonempty intervals."
                        );

                    const pastLeft = readEnd
                        ? offset + b > window.lo
                        : offset + a >= window.lo;
                    if (pastLeft && offset + a < window.hi)
                        positions[size++] = row;
                }
                return size === count
                    ? block
                    : { ...block, selection: positions.slice(0, size) };
            });
            return preserveOrdering(input, output, { filtered: true });
        },
    };
}

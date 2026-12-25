import { mapBlocks, physicalIndex, rowCount } from "../block.js";
import { bindField, fieldPath } from "../fields.js";
import { preserveOrdering } from "../ordering.js";

/** @typedef {{lo:number, hi:number, span:number}} BufferWindow */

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
            const offsets =
                /** @type {ReadonlyMap<string | number, number>} */ (
                    values[offsetsInput]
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
                    let offset = 0;
                    if (readChrom) {
                        const name = readChrom(row);
                        offset = offsets.get(name);
                        if (offset === undefined)
                            throw new Error(
                                'Unknown chromosome/contig "' + name + '".'
                            );
                    }
                    const a = readStart(row);
                    const b = readEnd ? readEnd(row) : a;
                    if (
                        !Number.isFinite(a) ||
                        !Number.isFinite(b) ||
                        (readEnd && b <= a)
                    ) {
                        throw new Error(
                            "domainBuffer requires finite positions and nonempty intervals."
                        );
                    }
                    if (
                        offset + a < window.hi &&
                        (readEnd
                            ? offset + b > window.lo
                            : offset + a >= window.lo)
                    ) {
                        positions[size++] = row;
                    }
                }
                return size === count
                    ? block
                    : { ...block, selection: positions.slice(0, size) };
            });
            return preserveOrdering(input, output, { filtered: true });
        },
    };
}

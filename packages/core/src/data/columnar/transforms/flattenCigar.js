import { bindField, fieldPath } from "../fields.js";
import { walkCigar } from "../kernels/cigarUtils.js";
import { expandBlock } from "./expandBlock.js";

/** @param {{start?: string, cigar?: string, copyFields?: string[]}} [spec] @param {import("../fields.js").LocateField} [locate] */
export function createFlattenCigar(
    { start = "start", cigar = "cigar", copyFields } = {},
    locate = fieldPath
) {
    const names = [
        "cigarOp",
        "cigarStart",
        "cigarEnd",
        "cigarLength",
        "readStart",
        "readEnd",
        "cigarType",
    ];
    const startPath = locate(start, "start");
    const cigarPath = locate(cigar, "cigar");
    return expandBlock(
        "flattenCigar",
        names,
        (block) => {
            const readStart = bindField(block, startPath);
            const readCigar = bindField(block, cigarPath);
            return (row, emit) => {
                const start = readStart(row);
                if (!Number.isFinite(start))
                    throw new Error(`Invalid CIGAR start coordinate: ${start}`);
                const cigar = readCigar(row);
                if (typeof cigar !== "string" || !cigar.length)
                    throw new Error(
                        `Malformed CIGAR string: ${JSON.stringify(cigar)}`
                    );
                for (const op of walkCigar(cigar, start)) {
                    emit(
                        op.cigarOp,
                        op.cigarStart,
                        op.cigarEnd,
                        op.cigarLength,
                        op.readStart,
                        op.readEnd,
                        op.cigarType
                    );
                }
            };
        },
        { copyFields, fixedFileShape: true }
    );
}

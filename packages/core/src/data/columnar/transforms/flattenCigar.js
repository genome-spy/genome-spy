import { bindField, fieldPath } from "../fields.js";
import { walkCigar } from "../kernels/cigarUtils.js";
import { expandBlock } from "./expandBlock.js";

/** @param {{start?: string, cigar?: string, copyFields?: string[]}} [spec] */
export function createFlattenCigar({
    start = "start",
    cigar = "cigar",
    copyFields,
} = {}) {
    const names = [
        "cigarOp",
        "cigarStart",
        "cigarEnd",
        "cigarLength",
        "readStart",
        "readEnd",
        "cigarType",
    ];
    const startPath = fieldPath(start);
    const cigarPath = fieldPath(cigar);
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
                for (const op of walkCigar(cigar, start))
                    emit(
                        ...names.map(
                            (name) => op[/** @type {keyof typeof op} */ (name)]
                        )
                    );
            };
        },
        { copyFields, fixedFileShape: true }
    );
}

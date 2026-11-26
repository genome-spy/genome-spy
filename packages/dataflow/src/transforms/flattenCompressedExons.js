import { bindField, fieldPath } from "../fields.js";
import numberExtractor from "../kernels/numberExtractor.js";
import { expandBlock } from "./expandBlock.js";

/** @param {{exons?: string, start?: string, as?: [string, string]}} [spec] */
export function createFlattenCompressedExons({
    exons = "exons",
    start = "start",
    as = ["exonStart", "exonEnd"],
} = {}) {
    const exonsPath = fieldPath(exons);
    const startPath = fieldPath(start);
    return expandBlock("flattenCompressedExons", as, (block) => {
        const readExons = bindField(block, exonsPath);
        const readStart = bindField(block, startPath);
        return (row, emit) => {
            let position = readStart(row);
            let startOfExon = false;
            for (const size of numberExtractor(readExons(row))) {
                const next = position + size;
                if (startOfExon) emit(position, next);
                position = next;
                startOfExon = !startOfExon;
            }
        };
    });
}

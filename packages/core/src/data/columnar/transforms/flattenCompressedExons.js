import { bindField, fieldPath } from "../fields.js";
import numberExtractor from "../kernels/numberExtractor.js";
import { expandBlock } from "./expandBlock.js";

/** @param {Omit<import("../../../spec/transform.js").FlattenCompressedExonsParams, "type">} [spec] @param {import("../fields.js").LocateField} [locate] */
export function createFlattenCompressedExons(
    { exons = "exons", start = "start", as = ["exonStart", "exonEnd"] } = {},
    locate = fieldPath
) {
    const exonsPath = locate(exons, "exons");
    const startPath = locate(start, "start");
    const paths = [exonsPath, startPath];
    return expandBlock("flattenCompressedExons", as, paths, (block) => {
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

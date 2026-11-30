import { bindField, fieldPath } from "../fields.js";
import { expandBlock } from "./expandBlock.js";

/** @param {{field?: string, as?: [string, string]}} [spec] @param {import("../fields.js").LocateField} [locate] */
export function createFlattenSequence(
    { field = "sequence", as = ["pos", "sequence"] } = {},
    locate = fieldPath
) {
    const path = locate(field, "field");
    return expandBlock("flattenSequence", as, (block) => {
        const read = bindField(block, path);
        return (row, emit) => {
            const sequence = read(row);
            for (let i = 0; i < sequence.length; i++)
                emit(i, sequence.charAt(i));
        };
    });
}

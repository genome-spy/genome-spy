import { bindField, fieldPath } from "../fields.js";
import { expandBlock, expansionFields } from "./expandBlock.js";

/** @param {{field?: string, as?: [string, string]}} [spec] @param {import("../fields.js").LocateField} [locate] */
export function createFlattenSequence(
    { field = "sequence", as = ["pos", "sequence"] } = {},
    locate = fieldPath
) {
    const path = locate(field, "field");
    const operator = expandBlock("flattenSequence", as, (block) => {
        const read = bindField(block, path);
        return (row, emit) => {
            const sequence = read(row);
            for (let i = 0; i < sequence.length; i++)
                emit(i, sequence.charAt(i));
        };
    });
    operator.collectorProjection = expansionFields(new Set(as), [path]);
    return operator;
}

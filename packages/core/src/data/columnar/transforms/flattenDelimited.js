import { bindField, fieldPath } from "../fields.js";
import { expandBlock } from "./expandBlock.js";

/** @param {{field: string | string[], separator: string | string[], as?: string | string[]}} spec @param {import("../fields.js").LocateField} [locate] */
export function createFlattenDelimited(
    { field, separator, as = field },
    locate = fieldPath
) {
    const paths = [field].flat().map((name, i) => locate(name, "field", i));
    const separators = [separator].flat();
    const names = [as].flat();
    if (
        !paths.length ||
        paths.length !== names.length ||
        paths.length !== separators.length
    ) {
        throw new Error(
            'FlattenDelimited "field", "separator", and "as" must have matching lengths.'
        );
    }
    return expandBlock("flattenDelimited", names, paths, (block) => {
        const reads = paths.map((path) => bindField(block, path));
        return (row, emit) => {
            const values = reads.map((read) => read(row));
            if (values.some((value) => !value)) return;
            const parts = values.map((value, i) => value.split(separators[i]));
            const count = parts[0].length;
            if (parts.some((part) => part.length !== count))
                throw new Error(
                    "Mismatching number of elements in the fields to be split."
                );
            for (let i = 0; i < count; i++)
                emit(...parts.map((part) => part[i]));
        };
    });
}

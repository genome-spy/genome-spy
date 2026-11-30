import { markDenseColumn } from "./fields.js";

/**
 * Snapshot the field mapping and borrow the buffers under the public
 * immutability contract. Sparse ordinary arrays keep their absent cells.
 * @param {import("../../types/embedApi.js").ColumnarDataset} data
 * @returns {import("./block.js").Block}
 */
export function borrowColumns(data) {
    const { length, columns } = data ?? {};
    if (!Number.isSafeInteger(length) || length < 0 || length > 0xffffffff) {
        throw new TypeError("Columnar dataset length must be a uint32.");
    }
    if (
        !columns ||
        Object.prototype.toString.call(columns) !== "[object Object]"
    ) {
        throw new TypeError(
            "Columnar dataset columns must be a field mapping."
        );
    }

    /** @type {Record<string, import("./block.js").Column>} */
    const fields = Object.create(null);
    for (const [name, column] of Object.entries(columns)) {
        const typed = ArrayBuffer.isView(column) && "length" in column;
        if (
            !Array.isArray(column) &&
            (!typed ||
                Object.prototype.toString
                    .call(column)
                    .startsWith("[object Big"))
        ) {
            throw new TypeError(
                `Column "${name}" must be an array or numeric typed array.`
            );
        }
        if (column.length !== length) {
            throw new TypeError(`Column "${name}" must have length ${length}.`);
        }
        fields[name] = column;
        if (typed) markDenseColumn(column);
    }
    return { length, columns: fields };
}

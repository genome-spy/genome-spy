/** @typedef {readonly (string | null | undefined)[]} StringValues */
/** @typedef {{read: (row: number) => string | null, decodeAll: () => StringValues}} StringDecoder */
/** @typedef {{data: StringDecoder | StringValues}} StringBacking */
/** @typedef {ArrayLike<unknown> & Readonly<{kind: "lazyString", length: number, backing: StringBacking, selection?: ArrayLike<number>}>} LazyStringColumn */

/**
 * @param {number} length
 * @param {StringDecoder | StringValues} data
 * @returns {LazyStringColumn}
 */
export function lazyStringColumn(length, data) {
    return { kind: "lazyString", length, backing: { data } };
}

/** @param {import("./block.js").Column | undefined} column @returns {column is LazyStringColumn} */
export function isLazyStringColumn(column) {
    return (
        /** @type {LazyStringColumn | undefined} */ (column)?.kind ===
        "lazyString"
    );
}

/** @param {LazyStringColumn} column @param {number} row */
export function readLazyString({ backing, length, selection }, row) {
    if (row < 0 || row >= length) return;
    const sourceRow = selection?.[row] ?? row;
    if (sourceRow < 0) return null;
    const { data } = backing;
    return "read" in data ? data.read(sourceRow) : data[sourceRow];
}

/** @param {import("./block.js").Column | undefined} column */
export function decodedStringValues(column) {
    if (isLazyStringColumn(column) && !column.selection) {
        const { data } = column.backing;
        if (!("decodeAll" in data)) return data;
    }
}

/**
 * Switch the shared backing only after decoding succeeds. Existing readers and
 * gathered columns keep their row mappings and release the original decoder.
 * @param {LazyStringColumn} column
 */
export function materializeStringBacking({ backing }) {
    const { data } = backing;
    return "decodeAll" in data ? (backing.data = data.decodeAll()) : data;
}

/** @param {LazyStringColumn} column @param {ArrayLike<number>} order @returns {LazyStringColumn} */
export function gatherLazyStrings(column, order) {
    const selection = Array.from(order, (row) =>
        row < 0 ? -1 : (column.selection?.[row] ?? row)
    );
    return { ...column, length: order.length, selection };
}

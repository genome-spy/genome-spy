/** @typedef {Int8Array | Uint8Array | Int16Array | Uint16Array | Int32Array | Uint32Array} DictionaryCodes */
/** @typedef {readonly (string | null)[]} Dictionary */
/** @typedef {ArrayLike<unknown> & Readonly<{kind: "dictionary", codes: DictionaryCodes, dictionary: Dictionary, validity?: Uint8Array}>} DictionaryColumn */

/**
 * Codes and validity are borrowed immutable buffers. Invalid bits represent
 * present null values. A missing field is represented by the block schema.
 * @param {DictionaryCodes} codes
 * @param {Dictionary} dictionary
 * @param {Uint8Array} [validity] Least-significant bit first, as in Arrow.
 * @returns {DictionaryColumn}
 */
export function dictionaryColumn(codes, dictionary, validity) {
    return {
        kind: "dictionary",
        length: codes.length,
        codes,
        dictionary,
        validity,
    };
}

/** @param {import("./block.js").Column} column @returns {column is DictionaryColumn} */
export function isDictionaryColumn(column) {
    return (
        /** @type {DictionaryColumn | undefined} */ (column)?.kind ===
        "dictionary"
    );
}

/** @param {Uint8Array} validity @param {number} row */
export function isValidCode(validity, row) {
    return (validity[row >>> 3] & (1 << (row & 7))) !== 0;
}

/** @param {DictionaryColumn} column */
export function bindDictionaryField({ codes, dictionary, validity }) {
    return validity
        ? (/** @type {number} */ row) =>
              isValidCode(validity, row) ? dictionary[codes[row]] : null
        : (/** @type {number} */ row) => dictionary[codes[row]];
}

/** @param {DictionaryColumn} column @param {ArrayLike<number>} order */
export function gatherDictionaryColumn({ codes, dictionary, validity }, order) {
    const Codes = /** @type {new (length: number) => DictionaryCodes} */ (
        codes.constructor
    );
    const output = new Codes(order.length);
    /** @type {Uint8Array | undefined} */
    let valid;
    for (let i = 0; i < order.length; i++) {
        const row = order[i];
        if (row < 0 || (validity && !isValidCode(validity, row))) {
            if (!valid) {
                valid = new Uint8Array(Math.ceil(order.length / 8));
                valid.fill(255);
            }
            valid[i >>> 3] &= ~(1 << (i & 7));
        } else {
            output[i] = codes[row];
        }
    }
    return dictionaryColumn(output, dictionary, valid);
}

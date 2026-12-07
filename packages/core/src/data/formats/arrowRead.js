import { Column, tableFromIPC, Type } from "@uwdata/flechette";
import { dictionaryColumn } from "../columnar/dictionaryColumn.js";
import { markDenseColumn } from "../columnar/fields.js";
import { packRows } from "../columnar/fromRows.js";
import { lazyStringColumn } from "../columnar/lazyStringColumn.js";

/** @typedef {import("../columnar/block.js").Block} Block */
/** @typedef {import("../columnar/dictionaryColumn.js").Dictionary} Dictionary */
/** @typedef {import("../columnar/dictionaryColumn.js").DictionaryCodes} DictionaryCodes */
/** @typedef {import("@uwdata/flechette").Batch<string> & {dictionary: Column<string>}} DictionaryBatch */

/**
 * @param {ArrayBuffer | Uint8Array | Uint8Array[]} data
 */
export function readArrow(data) {
    // Flechette creates typed-array views over the input. Copy misaligned views
    // so Arrow's 8-byte alignment does not depend on the caller's byte offset.
    if (data instanceof Uint8Array && data.byteOffset % 8 !== 0) {
        data = new Uint8Array(data);
    }

    return tableFromIPC(data).toArray();
}

/**
 * Decode an engine-owned Arrow IPC payload. Flechette can use typed views
 * into that buffer for columns with matching layout.
 * @param {ArrayBuffer} buffer
 * @returns {Block | Block[]}
 */
export function readArrowColumns(buffer) {
    const table = tableFromIPC(buffer);
    const length = table.numRows;
    if (!length) return { length, columns: {} };

    // Flechette assigns fields onto an ordinary object in both materializers.
    // Keep the existing row boundary behavior for this special property name.
    if (table.names.includes("__proto__")) return packRows(table.toArray());

    if (table.children.some(({ type }) => isStringDictionary(type))) {
        return readDictionaryBatches(table);
    }

    const columns = Object.fromEntries(
        table.names.map((name, i) => [name, readColumn(table.getChildAt(i))])
    );
    return { length, columns };
}

/** @param {Column<unknown>} column @returns {Block["columns"][string]} */
function readColumn(column) {
    const type = column.type.typeId;
    if (
        type === Type.Utf8 ||
        type === Type.LargeUtf8 ||
        type === Type.Utf8View
    ) {
        const strings = /** @type {Column<string>} */ (column);
        return lazyStringColumn(strings.length, {
            read: (row) => strings.at(row),
            decodeAll: () =>
                /** @type {(string | null)[]} */ (strings.toArray()),
        });
    }

    const values = column.toArray();
    markDenseColumn(values);
    return values;
}

/** @param {Column<unknown>["type"]} type */
function isStringDictionary(type) {
    if (type.typeId !== Type.Dictionary) return false;
    const { dictionary, indices } = type;
    return (
        (dictionary.typeId === Type.Utf8 ||
            dictionary.typeId === Type.LargeUtf8 ||
            dictionary.typeId === Type.Utf8View) &&
        indices.bitWidth <= 32
    );
}

/** @param {ReturnType<typeof tableFromIPC>} table @returns {Block[]} */
function readDictionaryBatches(table) {
    return table.children[0].data.map(({ length }, index) => {
        const columns = Object.fromEntries(
            table.names.map((name, i) => {
                const column = table.getChildAt(i);
                const batch = column.data[index];
                if (isStringDictionary(column.type)) {
                    const { dictionary, values, validity, nullCount } =
                        /** @type {DictionaryBatch} */ (batch);
                    // Flechette gives each vocabulary its own cached label array.
                    const labels = /** @type {Dictionary} */ (
                        Object.freeze(dictionary.cache())
                    );
                    const codes = /** @type {DictionaryCodes} */ (
                        values
                    ).subarray(0, length);
                    return [
                        name,
                        dictionaryColumn(
                            codes,
                            labels,
                            nullCount ? validity : undefined
                        ),
                    ];
                }

                return [name, readColumn(new Column([batch], column.type))];
            })
        );
        return { length, columns };
    });
}

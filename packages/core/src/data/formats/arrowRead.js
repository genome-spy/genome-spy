import { Column, tableFromIPC, Type } from "@uwdata/flechette";
import { dictionaryColumn } from "../columnar/dictionaryColumn.js";
import { markDenseColumn } from "../columnar/fields.js";
import { packRows } from "../columnar/fromRows.js";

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
 * Decode a URL response owned by the source. Flechette can use typed views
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

    const columns = table.toColumns();
    for (const column of Object.values(columns)) markDenseColumn(column);
    return { length, columns };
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
    /** @type {WeakMap<Column<string>, Dictionary>} */
    const dictionaries = new WeakMap();

    return table.children[0].data.map(({ length }, index) => {
        const columns = Object.fromEntries(
            table.names.map((name, i) => {
                const column = table.getChildAt(i);
                const batch = column.data[index];
                if (isStringDictionary(column.type)) {
                    const { dictionary, values, validity, nullCount } =
                        /** @type {DictionaryBatch} */ (batch);
                    let labels = dictionaries.get(dictionary);
                    if (!labels) {
                        labels = Object.freeze(Array.from(dictionary.cache()));
                        dictionaries.set(dictionary, labels);
                    }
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

                const values = new Column([batch], column.type).toArray();
                markDenseColumn(values);
                return [name, values];
            })
        );
        return { length, columns };
    });
}

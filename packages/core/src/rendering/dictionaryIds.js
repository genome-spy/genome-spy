import { isValidCode } from "../data/columnar/dictionaryColumn.js";
import { fieldPath, getDictionaryColumn } from "../data/columnar/fields.js";

/** @typedef {(value: any) => number} CategoryIndexer */
/** @typedef {import("../data/columnar/dictionaryColumn.js").Dictionary} Dictionary */

/** @type {WeakMap<CategoryIndexer, WeakMap<Dictionary, number[]>>} */
const byIndexer = new WeakMap();

/**
 * Bind a dictionary lane to the scale's stable IDs. An explicit domain or
 * a selection can omit levels, so intern codes only as the rows use them.
 * @param {import("../data/columnar/block.js").Block} block
 * @param {Pick<import("../types/encoder.js").Accessor, "fieldBinding">} accessor
 * @param {CategoryIndexer} [indexer]
 */
export function bindDictionaryIds(block, accessor, indexer) {
    const binding = accessor.fieldBinding;
    if (!indexer || !binding || binding.normalize) return;
    const path = fieldPath(binding.field);
    const column = path.length === 1 && getDictionaryColumn(block, path[0]);
    if (!column) return;

    const { codes, dictionary, validity } = column;
    let byDictionary = byIndexer.get(indexer);
    if (!byDictionary) byIndexer.set(indexer, (byDictionary = new WeakMap()));
    let ids = byDictionary.get(dictionary);
    if (!ids) byDictionary.set(dictionary, (ids = []));

    const read = (/** @type {number} */ row) => {
        const code = codes[row];
        return (ids[code] ??= indexer(dictionary[code]));
    };
    return validity
        ? (/** @type {number} */ row) =>
              isValidCode(validity, row) ? read(row) : indexer(null)
        : read;
}

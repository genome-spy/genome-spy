import { rowCount } from "../block.js";
import { isDictionaryColumn } from "../dictionaryColumn.js";
import { getColumn } from "../fields.js";

/** @typedef {import("../block.js").Block} Block */
/** @typedef {import("../dictionaryColumn.js").Dictionary} Dictionary */
/** @typedef {{codes: import("../dictionaryColumn.js").DictionaryCodes, dictionary?: Dictionary}} CodeColumn */

const maxBins = 65_536;

/** @param {Block} block @param {string} key @returns {CodeColumn | undefined} */
function getCountCodes(block, key) {
    const column = getColumn(block, key);
    if (column?.length !== block.length) return;
    if (column instanceof Uint8Array) return { codes: column };
    if (isDictionaryColumn(column) && !column.validity) return column;
}

/**
 * @param {Dictionary | undefined} dictionary
 * @param {number} code
 */
function readKey(dictionary, code) {
    const value = dictionary ? dictionary[code] : code;
    return value === 0 ? 0 : value;
}

/**
 * @param {CodeColumn} column
 * @param {Uint32Array | undefined} selection
 * @param {Dictionary} [secondDictionary] An equally sized dictionary sharing the codes.
 */
function countCodes({ codes, dictionary }, selection, secondDictionary) {
    const size = dictionary?.length ?? 256;
    if (size > maxBins) return;
    const counts = new Uint32Array(size);
    /** @type {number[]} */
    const used = [];
    for (let i = 0, count = selection?.length ?? codes.length; i < count; i++) {
        const code = codes[selection ? selection[i] : i];
        const previous = counts[code]++;
        if (previous) continue;
        // An out-of-range increment yields NaN. Let the caller fall back.
        if (previous !== 0) return;
        used.push(code);
    }
    if (!dictionary) return [used, used.map((code) => counts[code])];
    if (secondDictionary) {
        return [
            used.map((code) => readKey(dictionary, code)),
            used.map((code) => readKey(secondDictionary, code)),
            used.map((code) => counts[code]),
        ];
    }

    // Merge aliases in first-use order after counting the physical codes.
    /** @type {Map<import("../dictionaryColumn.js").DictionaryValue, number>} */
    const groups = new Map();
    for (const code of used) {
        const label = dictionary[code];
        groups.set(label, (groups.get(label) ?? 0) + counts[code]);
    }
    return [Array.from(groups.keys()), Array.from(groups.values())];
}

/**
 * Record each pair once in nested first-use order.
 * @param {CodeColumn} outer
 * @param {CodeColumn} inner
 * @param {Uint32Array | undefined} selection
 * @param {number} count
 */
function countPairs(outer, inner, selection, count) {
    const outerWidth = outer.dictionary?.length ?? 256;
    const innerWidth = inner.dictionary?.length ?? 256;
    const size = outerWidth * innerWidth;
    if (!size || size > Math.min(maxBins, count)) return;
    if (
        (outer.dictionary && new Set(outer.dictionary).size !== outerWidth) ||
        (inner.dictionary && new Set(inner.dictionary).size !== innerWidth)
    )
        return;

    const counts = new Uint32Array(size);
    /** @type {Map<number, number[]>} */
    const groups = new Map();
    for (let i = 0; i < count; i++) {
        const row = selection ? selection[i] : i;
        const a = outer.codes[row];
        const b = inner.codes[row];
        if (!(a >= 0 && a < outerWidth && b >= 0 && b < innerWidth)) return;
        if (counts[a * innerWidth + b]++) continue;

        let children = groups.get(a);
        if (!children) groups.set(a, (children = []));
        children.push(b);
    }

    /** @type {unknown[][]} */
    const columns = [[], [], []];
    for (const [a, children] of groups) {
        for (const b of children) {
            columns[0].push(readKey(outer.dictionary, a));
            columns[1].push(readKey(inner.dictionary, b));
            columns[2].push(counts[a * innerWidth + b]);
        }
    }
    return columns;
}

/**
 * Count one or two flat keys with bounded histograms in logical row order.
 * @param {Block} block
 * @param {string} firstKey
 * @param {string} [secondKey]
 * @returns {unknown[][] | undefined}
 */
export function countCompactKeys(block, firstKey, secondKey) {
    const count = rowCount(block);
    if (count > 0xffffffff) return;

    const first = getCountCodes(block, firstKey);
    if (!first) return;
    if (secondKey === undefined) return countCodes(first, block.selection);

    const second = getCountCodes(block, secondKey);
    if (!second) return;
    if (
        first.codes === second.codes &&
        first.dictionary &&
        second.dictionary?.length === first.dictionary.length &&
        new Set(first.dictionary).size === first.dictionary.length
    ) {
        // A unique outer key makes code order the nested group's first-use order.
        return countCodes(first, block.selection, second.dictionary);
    }
    return countPairs(first, second, block.selection, count);
}

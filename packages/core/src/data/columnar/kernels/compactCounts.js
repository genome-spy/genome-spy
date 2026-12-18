import { rowCount } from "../block.js";
import { isDictionaryColumn } from "../dictionaryColumn.js";
import { commonPrimitiveRunWidth, getColumn } from "../fields.js";

/** @typedef {import("../block.js").Block} Block */
/** @typedef {import("../dictionaryColumn.js").Dictionary} Dictionary */
/** @typedef {import("../dictionaryColumn.js").DictionaryCodes} DictionaryCodes */
/** @typedef {{codes: DictionaryCodes[], dictionary?: Dictionary}} CodeColumn */

const maxBins = 65_536;

/** @param {readonly Block[]} blocks @param {string} key @returns {CodeColumn | undefined} */
function getCountCodes(blocks, key) {
    /** @type {DictionaryCodes[]} */
    const codes = [];
    /** @type {Dictionary | undefined} */
    let dictionary;

    for (const block of blocks) {
        const column = getColumn(block, key);
        if (column?.length !== block.length) return;
        if (isDictionaryColumn(column) && !column.validity) {
            if (!codes.length) dictionary = column.dictionary;
            if (column.dictionary !== dictionary) return;
            codes.push(column.codes);
        } else if (!dictionary && column instanceof Uint8Array) {
            codes.push(column);
        } else return;
    }
    return { codes, dictionary };
}

/**
 * @param {Dictionary | undefined} dictionary
 * @param {number} code
 */
function readKey(dictionary, code) {
    const value = dictionary ? dictionary[code] : code;
    return value === 0 ? 0 : value;
}

/** @param {readonly Block[]} blocks @param {CodeColumn} key @param {Dictionary} [secondDictionary] */
function countCodes(blocks, key, secondDictionary) {
    const { dictionary } = key;
    const counts = new Uint32Array(dictionary?.length ?? 256);
    /** @type {number[]} */
    const used = [];

    for (let batch = 0; batch < blocks.length; batch++) {
        const { selection } = blocks[batch];
        const codes = key.codes[batch];
        const length = selection?.length ?? codes.length;
        for (let i = 0; i < length; i++) {
            const code = codes[selection ? selection[i] : i];
            const previous = counts[code]++;
            if (previous) continue;
            // An out-of-range increment yields NaN. Let the caller fall back.
            if (previous !== 0) return;
            used.push(code);
        }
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
 * @param {readonly Block[]} blocks
 * @param {CodeColumn} outer
 * @param {CodeColumn} inner
 * @param {number} count
 */
function countPairs(blocks, outer, inner, count) {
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
    for (let batch = 0; batch < blocks.length; batch++) {
        const { selection } = blocks[batch];
        const first = outer.codes[batch];
        const second = inner.codes[batch];
        const length = selection?.length ?? first.length;
        for (let i = 0; i < length; i++) {
            const row = selection ? selection[i] : i;
            const a = first[row];
            const b = second[row];
            if (!(a >= 0 && a < outerWidth && b >= 0 && b < innerWidth)) return;
            if (counts[a * innerWidth + b]++) continue;

            let children = groups.get(a);
            if (!children) groups.set(a, (children = []));
            children.push(b);
        }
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
 * Count one or two flat keys with one bounded histogram per facet.
 * Require dictionary identity before comparing codes across blocks.
 * Mixed vocabularies and nullable codes use Aggregate's general grouping.
 * @param {readonly Block[]} blocks
 * @param {readonly (readonly string[])[]} keys One or two flat field paths.
 * @returns {unknown[][] | undefined}
 */
export function countCompactKeys(blocks, keys) {
    const first = getCountCodes(blocks, keys[0][0]);
    if (!first) return;
    const second = keys[1] && getCountCodes(blocks, keys[1][0]);
    if (keys[1] && !second) return;

    let count = 0;
    for (const block of blocks) {
        if (commonPrimitiveRunWidth(block, keys) > 1) return;
        count += rowCount(block);
        if (count > 0xffffffff) return;
    }

    // A small selection should not need a scan of a large vocabulary.
    const { dictionary } = first;
    if (dictionary && dictionary.length > Math.min(count, maxBins)) return;
    if (!second) return countCodes(blocks, first);

    // Identical codes in every block let one tally serve both keys.
    if (
        dictionary &&
        second.dictionary?.length === dictionary.length &&
        first.codes.every((codes, i) => codes === second.codes[i]) &&
        new Set(dictionary).size === dictionary.length
    )
        return countCodes(blocks, first, second.dictionary);
    return countPairs(blocks, first, second, count);
}

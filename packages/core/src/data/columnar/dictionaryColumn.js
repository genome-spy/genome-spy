/** @typedef {import("./table.js").DictionaryCodes} DictionaryCodes */
/** @typedef {import("./table.js").DictionaryValue} DictionaryValue */
/** @typedef {import("./table.js").Dictionary} Dictionary */
/** @typedef {import("./table.js").DictionaryColumn} DictionaryColumn */
/** @typedef {{ remaining: number }} DictionaryBudget */

const booleanValues = Object.freeze([false, true]);
const nullableBooleans = Object.freeze([...booleanValues, null]);

/** Store false and true as 0 and 1, with code 2 reserved for nullable inputs.
 * @param {Uint8Array} codes
 * @param {boolean} [nullable]
 */
export function booleanColumn(codes, nullable = false) {
    return dictionaryColumn(codes, nullable ? nullableBooleans : booleanValues);
}

/** @type {WeakMap<DictionaryColumn, Dictionary>} */
const physicalDomains = new WeakMap();

// Keep the additional synchronous work bounded across the columns of one
// publication or transform execution. Interactive replays have a smaller budget.
/** @param {boolean} [interactive] @returns {DictionaryBudget} */
export function dictionaryBudget(interactive = false) {
    return { remaining: interactive ? 262_144 : 2_000_000 };
}

/** @param {number} length @param {number} levels */
export function allocateDictionaryCodes(length, levels) {
    const Codes =
        levels <= 256
            ? Uint8Array
            : levels <= 65_536
              ? Uint16Array
              : Uint32Array;
    return new Codes(length);
}

/**
 * Fold keys repeat once per input row. Keep short outputs and rarely reused
 * labels plain, as in the category encoder.
 * @param {number} length
 * @param {Dictionary} labels
 */
export function repeatedDictionary(length, labels) {
    if (length >= 128 && length >= 8 * labels.length)
        return allocateDictionaryColumn(length, labels);
}

/** @param {number} length @param {Dictionary} dictionary */
export function allocateDictionaryColumn(length, dictionary) {
    return dictionaryColumn(
        allocateDictionaryCodes(length, dictionary.length),
        dictionary
    );
}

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

/** @param {import("./table.js").Column | undefined} column @returns {column is DictionaryColumn} */
export function isDictionaryColumn(column) {
    return column?.kind === "dictionary";
}

/**
 * Require eight rows per label on average and at most 16 bits per code.
 * @param {number} length
 */
export function dictionaryLevelLimit(length) {
    return Math.min(65_536, Math.floor(length / 8));
}

/** @param {unknown} value @returns {value is string | boolean | null} */
function isCategory(value) {
    const type = typeof value;
    return value === null || type === "string" || type === "boolean";
}

/** @param {unknown} value @returns {value is number | null | undefined} */
function isOptionalNumber(value) {
    // Map merges signed zeros.
    return value == null || (Number.isFinite(value) && !Object.is(value, -0));
}

/**
 * Assign codes in first-seen order. Return undefined to keep the original
 * array if any cell is unsuitable or the dictionary would cost too much.
 *
 * Source publications share a row budget across candidate columns and limit
 * the total text in each dictionary. Worker replies instead compare the cost
 * of transferring codes with cloning repeated array entries.
 * @param {readonly unknown[]} values
 * @param {DictionaryBudget & {transfer?: boolean}} budget
 * @returns {DictionaryColumn | undefined}
 */
export function encodeCategoryColumn(values, budget) {
    const length = values.length;
    if (length < 128 || length > budget.remaining) return;

    // Only the worker tries optional numbers, after ruling out typed storage.
    // Leading nulls could precede either numbers or categories. A hole ends
    // the search because every code, even one for undefined, implies presence.
    const { transfer } = budget;
    const sample = transfer
        ? values.find((v, row) => v != null || !Object.hasOwn(values, row))
        : values[0];
    const numeric = transfer && typeof sample === "number";
    const accept = numeric ? isOptionalNumber : isCategory;
    if (!accept(sample)) return;

    const maxText = transfer ? Infinity : length;
    const limit = dictionaryLevelLimit(length);
    // Keep optional numbers to one byte per row. Long repeated strings
    // can justify wider codes, so let their dictionary grow past 256 labels.
    const maxLevels = numeric ? Math.min(256, limit) : limit;

    // Let an all-unique column hit the level cap before allocating full codes.
    const prefixLength = Math.min(length, Math.max(512, maxLevels));
    let codes = allocateDictionaryCodes(prefixLength, 0);
    /** @type {DictionaryValue[]} */
    const dictionary = [];
    /** @type {Map<DictionaryValue, number>} */
    const slots = new Map();
    let textUnits = 0;
    let repeatedBytes = 0;

    let row = 0;
    for (; row < length; row++) {
        const label = values[row];
        if (!accept(label)) break;
        if (label === undefined && !Object.hasOwn(values, row)) break;
        const labelUnits = typeof label === "string" ? label.length + 1 : 1;
        if (labelUnits > maxText) break;
        let code = slots.get(label);
        if (code === undefined) {
            textUnits += labelUnits;
            if (dictionary.length === maxLevels || textUnits > maxText) break;
            code = dictionary.length;
            if (code === 256) codes = new Uint16Array(codes);
            dictionary.push(label);
            slots.set(label, code);
        } else if (transfer) {
            // Each distinct label is sent once either way. Estimate one byte
            // per code unit plus a tag for each occurrence we can omit.
            repeatedBytes += labelUnits;
        }
        if (row === prefixLength) {
            const full = allocateDictionaryCodes(length, dictionary.length);
            full.set(codes);
            codes = full;
        }
        codes[row] = code;
    }

    // Charge through the first rejected cell so later columns can use the
    // rest of the scan budget.
    budget.remaining -= Math.min(row + 1, length);
    if (row !== length) return;

    // The byte estimate misses the cost of cloning individual JS values.
    // Prefer byte codes for optional numbers and flags even without text savings.
    if (transfer && !numeric && repeatedBytes <= codes.byteLength) {
        // A single flag in a wide string dictionary cannot justify wider codes.
        const flags =
            (slots.has(false) || slots.has(true)) &&
            dictionary.every((label) => typeof label !== "string");
        if (!flags) return;
    }

    const column = dictionaryColumn(codes, Object.freeze(dictionary));
    // Every level was observed in first-encounter order during encoding.
    physicalDomains.set(column, dictionary);
    return column;
}

/** @param {Uint8Array} validity @param {number} row */
export function isValidCode(validity, row) {
    return (validity[row >>> 3] & (1 << (row & 7))) !== 0;
}

/** @param {Uint8Array | undefined} validity @param {number} length @param {number} row */
export function invalidateCode(validity, length, row) {
    validity ??= new Uint8Array(Math.ceil(length / 8)).fill(255);
    validity[row >>> 3] &= ~(1 << (row & 7));
    return validity;
}

/**
 * Inspect codes in logical order. A selection can exclude or reorder levels,
 * even when it shares the physical column with an unselected block.
 * @param {DictionaryColumn} column
 * @param {Uint32Array} [selection]
 */
export function usedDictionaryValues(column, selection) {
    const cached = !selection && physicalDomains.get(column);
    if (cached) return cached;

    const { codes, dictionary, validity } = column;
    const seen = new Uint8Array(dictionary.length);
    /** @type {DictionaryValue[]} */
    const values = [];
    const count = selection?.length ?? codes.length;
    for (let i = 0; i < count; i++) {
        const row = selection ? selection[i] : i;
        if (validity && !isValidCode(validity, row)) continue;
        const code = codes[row];
        if (seen[code] === 0) {
            seen[code] = 1;
            values.push(dictionary[code]);
            if (values.length === dictionary.length) break;
        }
    }
    if (!selection) physicalDomains.set(column, values);
    return values;
}

/** @param {DictionaryColumn} column @param {number} row */
export function readDictionaryCell({ codes, dictionary, validity }, row) {
    if (validity && !isValidCode(validity, row))
        return row < codes.length ? null : undefined;
    return dictionary[codes[row]];
}

/** @param {DictionaryColumn} column */
export function bindDictionaryField(column) {
    const { codes, dictionary, validity } = column;
    return validity
        ? (/** @type {number} */ row) => readDictionaryCell(column, row)
        : (/** @type {number} */ row) => dictionary[codes[row]];
}

/**
 * Compare only the codes we copy. Grouping can call this once per small
 * group, so scanning whole dictionaries here could be quadratic.
 * @param {DictionaryColumn[]} sources
 * @param {ArrayLike<number>} rows
 * @param {Uint32Array} [slots] Omitted when gathering one source.
 */
export function gatherDictionaryColumn(sources, rows, slots) {
    const { dictionary } = sources[0];
    const codes = allocateDictionaryCodes(rows.length, dictionary.length);
    /** @type {Uint8Array | undefined} */
    let validity;
    for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const source = sources[slots ? slots[i] : 0];
        const code = source.codes[row];
        // Padding is null, but a short column has no cell here.
        if (code === undefined && row >= 0) return;
        if (
            row < 0 ||
            (source.validity && !isValidCode(source.validity, row))
        ) {
            validity = invalidateCode(validity, rows.length, i);
        } else {
            if (
                source.dictionary !== dictionary &&
                (code >= dictionary.length ||
                    !Object.is(source.dictionary[code], dictionary[code]))
            )
                return;
            codes[i] = code;
        }
    }
    return dictionaryColumn(codes, dictionary, validity);
}

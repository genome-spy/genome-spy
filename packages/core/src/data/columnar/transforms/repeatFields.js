import { physicalIndex, rowCount } from "../block.js";
import {
    allocateDictionaryColumn,
    isDictionaryColumn,
} from "../dictionaryColumn.js";
import { getColumn, markDenseColumn, markPrimitiveRuns } from "../fields.js";
import { allocateTypedColumn, gatherColumn } from "../nestedColumns.js";

/** @typedef {import("../table.js").DictionaryCodes | Float64Array} Numeric */

/**
 * Repeat each selected row a fixed number of times. Only build a shared
 * index for columns that need a gather. File schemas can require explicit
 * undefined for missing cells, otherwise preserve holes.
 * @param {import("../table.js").Block} block
 * @param {number} width
 * @param {string[]} [fields]
 * @param {boolean} [missingAsUndefined]
 * @returns {Record<string, import("../table.js").Column>}
 */
export function repeatFields(
    block,
    width,
    fields = Object.keys(block.columns),
    missingAsUndefined = false
) {
    const count = rowCount(block);
    const length = count * width;
    /** @type {Uint32Array | undefined} */
    let parents;

    /** @param {Numeric} source @param {Numeric} target */
    function repeat(source, target) {
        for (let i = 0, start = 0; i < count; i++, start += width)
            target.fill(source[physicalIndex(block, i)], start, start + width);
        return target;
    }

    /** @param {string} name */
    function expand(name) {
        // A field from an earlier block of the same file can be entirely absent.
        const source = getColumn(block, name) ?? [];

        // An unprojected fold also repeats each original measure. Short
        // runs are faster to copy directly than to gather or fill per row.
        if (source instanceof Float64Array && source.length === block.length) {
            const column = new Float64Array(length);
            if (width >= 32) return repeat(source, column);

            for (let i = 0, out = 0; i < count; i++) {
                const value = source[physicalIndex(block, i)];
                for (let j = 0; j < width; j++) column[out++] = value;
            }
            return column;
        }

        if (width >= 32 && source.length === block.length) {
            if (isDictionaryColumn(source) && !source.validity) {
                const result = allocateDictionaryColumn(
                    length,
                    source.dictionary
                );
                repeat(source.codes, result.codes);
                return result;
            }
            if (source instanceof Uint32Array)
                return repeat(source, new Uint32Array(length));
        }

        if (Array.isArray(source)) {
            const column = new Array(length);
            let dense = true;
            let primitive = true;
            for (let i = 0; i < count; i++) {
                const row = physicalIndex(block, i);
                if (!missingAsUndefined && !Object.hasOwn(source, row)) {
                    dense = false;
                    continue;
                }
                const value = source[row];
                const type = typeof value;
                if (type === "function" || (value && type === "object"))
                    primitive = false;
                for (let j = 0; j < width; j++) column[i * width + j] = value;
            }
            if (dense) {
                markDenseColumn(column);
                if (primitive && width > 1) markPrimitiveRuns(column, width);
            }
            return column;
        }

        if (!parents) {
            parents = new Uint32Array(length);
            for (let i = 0, out = 0; i < count; i++) {
                const row = physicalIndex(block, i);
                for (let j = 0; j < width; j++) parents[out++] = row;
            }
        }
        return gatherColumn(source, parents, missingAsUndefined);
    }

    return Object.fromEntries(
        fields.map((name) => {
            const column = expand(name);
            if (
                width > 1 &&
                (isDictionaryColumn(column) || ArrayBuffer.isView(column))
            )
                markPrimitiveRuns(column, width);
            return [name, column];
        })
    );
}

/**
 * Double the initialized prefix until the entire typed column is filled.
 * @param {import("../table.js").TypedColumn} column
 * @param {number} width
 */
export function repeatPattern(column, width) {
    for (let end = width; end < column.length; end *= 2)
        column.copyWithin(end, 0, end);
}

/** @param {readonly unknown[] | import("../table.js").TypedColumn} values @param {number} length */
export function repeatValues(values, length) {
    if (ArrayBuffer.isView(values)) {
        const column = allocateTypedColumn(values, length);
        column.set(values);
        repeatPattern(column, values.length);
        return column;
    }

    const column = new Array(length);
    for (let start = 0; start < length; start += values.length) {
        for (let i = 0; i < values.length; i++) column[start + i] = values[i];
    }
    markDenseColumn(column);
    return column;
}

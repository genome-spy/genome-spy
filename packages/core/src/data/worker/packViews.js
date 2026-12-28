import createIndexer from "../../utils/indexer.js";
import {
    allocateDictionaryCodes,
    isValidCode,
} from "../columnar/dictionaryColumn.js";
import { materializeStringBacking } from "../columnar/lazyStringColumn.js";
import { allocateTypedColumn, readCell } from "../columnar/nestedColumns.js";

/** @typedef {import("../columnar/table.js").TypedColumn} TypedColumn */
/** @typedef {Record<string, unknown>} Storage */
/** @typedef {Map<TypedColumn, [Storage, string][]>} Views */
/** @typedef {import("../columnar/table.js").DictionaryColumn | import("../columnar/table.js").LazyStringColumn} Labels */

/**
 * Structured clone copies a backing buffer once per message. Remember the
 * slots in outgoing records that refer to each view, then decide once all
 * exports have been packed. Never patch a retained column or block.
 * @param {ArrayBuffer[]} transfer
 * @param {number} minRows
 */
export function createViewPacker(transfer, minRows) {
    /** @type {Map<ArrayBuffer, Views | null>} */
    const groups = new Map();

    /** @type {Map<object, object>} */
    const descriptors = new Map();

    /** @type {Map<{length:number}, Map<Labels,Storage>>} */
    const labels = new Map();

    // A dense sibling or many small runs can justify sharing one backing.
    function finishLabels() {
        for (const [backing, columns] of labels) {
            let count = 0;
            for (const column of columns.keys()) count += column.length;
            if (backing.length >= minRows && count * 4 < backing.length) {
                compactLabels(columns, count);
                continue;
            }
            for (const [column, output] of columns) {
                if (column.kind === "dictionary") {
                    track(output, "codes", column.codes);
                } else {
                    materializeStringBacking(column);
                    if (column.selection && column.length >= minRows) {
                        // Preserve negative padding and unsigned source indices.
                        const selection = new Float64Array(column.selection);
                        transfer.push(selection.buffer);
                        output.selection = selection;
                    }
                }
            }
        }
    }

    /**
     * Remap source indices once per backing. Repeated rows can share long
     * labels and sequences without copying their text into every slot.
     * @param {Map<Labels,Storage>} columns @param {number} count
     */
    function compactLabels(columns, count) {
        const index = createIndexer();
        /** @type {unknown[]} */
        const values = [];
        const backing = { data: values, length: 0 };
        for (const [column, output] of columns) {
            const dictionary = column.kind === "dictionary";
            const rows = dictionary ? column.codes : column.selection;
            const codes = allocateDictionaryCodes(column.length, count);
            for (let i = 0; i < column.length; i++) {
                if (
                    dictionary &&
                    column.validity &&
                    !isValidCode(column.validity, i)
                )
                    continue;
                const code = index(rows[i]);
                if (code === values.length) values.push(readCell(column, i));
                codes[i] = code;
            }
            if (column.length >= minRows) transfer.push(codes.buffer);
            if (dictionary) {
                output.dictionary = values;
                output.codes = codes;
            } else {
                output.backing = backing;
                output.selection = codes;
            }
        }
        backing.length = values.length;
    }

    /** @param {Storage} target @param {string} key @param {ArrayBufferView} value */
    function track(target, key, value) {
        const { buffer, byteLength } = value;
        if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < 64 * 1024)
            return;
        let views = groups.get(buffer);
        if (views === null) return;
        if (byteLength * 2 > buffer.byteLength) {
            groups.set(buffer, null);
            return;
        }
        if (!views) {
            views = new Map();
            groups.set(buffer, views);
        }
        const view = /** @type {TypedColumn} */ (value);
        if (!views.has(view)) views.set(view, []);

        // A sort can split one buffer into thousands of one-row selections.
        if (views.size > 64) groups.set(buffer, null);
        else views.get(view).push([target, key]);
    }

    /** Fields, nested column descriptors and indexed source lists are the
     * only containers. Never descend into cell values or lazy backings.
     * @template {object} T @param {T} source @returns {T}
     */
    function storage(source) {
        if (descriptors.has(source))
            return /** @type {T} */ (descriptors.get(source));
        const result = /** @type {Storage} */ (
            Array.isArray(source) ? source.slice() : { ...source }
        );
        descriptors.set(source, result);
        if (result.kind === "lazyString" || result.kind === "dictionary") {
            const column = /** @type {Labels} */ (source);
            const backing =
                column.kind === "dictionary"
                    ? column.dictionary
                    : column.backing;
            if (!labels.has(backing)) labels.set(backing, new Map());
            labels.get(backing).set(column, result);
            if (column.kind === "dictionary" && column.validity)
                track(result, "validity", column.validity);
            return /** @type {T} */ (result);
        }
        for (const key of Object.keys(result)) {
            const value = result[key];
            if (ArrayBuffer.isView(value)) track(result, key, value);
            else if (
                value &&
                typeof value === "object" &&
                ("kind" in value ||
                    (result.kind === "struct" && key === "fields") ||
                    (result.kind === "indexed" && key === "sources"))
            )
                result[key] = storage(value);
        }
        return /** @type {T} */ (result);
    }

    function finish() {
        finishLabels();
        for (const [buffer, views] of groups) {
            if (!views) continue;
            let bytes = 0;
            for (const view of views.keys()) bytes += view.byteLength;
            if (bytes * 2 > buffer.byteLength) continue;
            for (const [view, slots] of views) {
                const copy = allocateTypedColumn(view, view.length);
                copy.set(view);
                transfer.push(/** @type {ArrayBuffer} */ (copy.buffer));
                for (const [target, key] of slots) target[key] = copy;
            }
        }
    }

    /** @param {import("../columnar/table.js").Block} block */
    function prepare(block) {
        const output = { ...block, columns: storage(block.columns) };
        if (block.root) output.root = storage(block.root);
        if (block.selection) track(output, "selection", block.selection);
        return output;
    }

    return { prepare, finish };
}

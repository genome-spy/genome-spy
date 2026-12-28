import createIndexer from "../../utils/indexer.js";
import {
    allocateDictionaryCodes,
    isValidCode,
} from "../columnar/dictionaryColumn.js";
import { materializeStringBacking } from "../columnar/lazyStringColumn.js";
import { allocateTypedColumn, readCell } from "../columnar/nestedColumns.js";

/** @typedef {import("../columnar/table.js").TypedColumn} TypedColumn */
/** @typedef {Record<string, unknown>} Storage */
/** @typedef {[Storage, string]} Slot */
/** @typedef {Map<TypedColumn, Slot[]>} Views */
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

    /** @type {Map<{length:number}, Map<Labels, Slot[]>>} */
    const labels = new Map();

    /** @param {Storage} target @param {string} key @param {Labels} column */
    function trackLabels(target, key, column) {
        const backing =
            column.kind === "dictionary" ? column.dictionary : column.backing;
        if (!labels.has(backing)) labels.set(backing, new Map());
        const columns = labels.get(backing);
        if (!columns.has(column)) columns.set(column, []);
        columns.get(column).push([target, key]);
    }

    // Decide across all exports. A dense sibling or many small runs can
    // justify sharing the backing, even if a single selection is tiny.
    function finishLabels() {
        for (const [backing, columns] of labels) {
            let count = 0;
            for (const column of columns.keys()) count += column.length;
            const sparse =
                backing.length >= minRows && count * 4 < backing.length;
            const index = createIndexer();
            /** @type {unknown[]} */
            const values = [];
            const compact = { data: values, length: 0 };
            for (const [column, slots] of columns) {
                let output;
                if (sparse) {
                    // Remap source indices once per backing. A repeated row
                    // may contain a very long label or sequence.
                    const codes = allocateDictionaryCodes(column.length, count);
                    for (let i = 0; i < column.length; i++) {
                        const source =
                            column.kind === "dictionary"
                                ? column.validity &&
                                  !isValidCode(column.validity, i)
                                    ? -1
                                    : column.codes[i]
                                : column.selection[i];
                        const code = index(source);
                        if (code === values.length)
                            values.push(readCell(column, i));
                        codes[i] = code;
                    }
                    if (column.length >= minRows) transfer.push(codes.buffer);
                    output =
                        column.kind === "dictionary"
                            ? {
                                  ...column,
                                  dictionary: values,
                                  codes,
                                  validity: undefined,
                              }
                            : { ...column, selection: codes, backing: compact };
                } else {
                    if (column.kind === "lazyString")
                        materializeStringBacking(column);
                    output = storage(column);
                    if (
                        column.kind === "lazyString" &&
                        column.selection &&
                        column.length >= minRows
                    ) {
                        // Preserve negative padding and unsigned source indices.
                        const selection = new Float64Array(column.selection);
                        transfer.push(selection.buffer);
                        output = { ...output, selection };
                    }
                }
                for (const [target, key] of slots) target[key] = output;
            }
            compact.length = values.length;
        }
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
        for (const key of Object.keys(result)) {
            const value = result[key];
            if (ArrayBuffer.isView(value)) track(result, key, value);
            else if (
                value &&
                typeof value === "object" &&
                ("kind" in value ||
                    (result.kind === "struct" && key === "fields") ||
                    (result.kind === "indexed" && key === "sources"))
            ) {
                if (
                    "kind" in value &&
                    (value.kind === "lazyString" || value.kind === "dictionary")
                )
                    trackLabels(result, key, /** @type {Labels} */ (value));
                else result[key] = storage(value);
            }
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

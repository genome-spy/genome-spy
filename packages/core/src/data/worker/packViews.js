import { allocateTypedColumn } from "../columnar/nestedColumns.js";

/** @typedef {import("../columnar/table.js").TypedColumn} TypedColumn */
/** @typedef {Record<string, unknown>} Storage */
/** @typedef {Map<TypedColumn, [Storage, string][]>} Views */

/**
 * Structured clone copies a backing buffer once per message. Remember the
 * slots in outgoing records that refer to each view, then decide once all
 * exports have been packed. Never patch a retained column or block.
 * @param {ArrayBuffer[]} transfer
 */
export function createViewPacker(transfer) {
    /** @type {Map<ArrayBuffer, Views | null>} */
    const groups = new Map();

    /** @type {Map<object, object>} */
    const descriptors = new Map();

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
            )
                result[key] = storage(value);
        }
        return /** @type {T} */ (result);
    }

    function finish() {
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

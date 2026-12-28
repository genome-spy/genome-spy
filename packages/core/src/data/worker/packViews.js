import {
    allocateTypedColumn,
    isIndexed,
    isList,
    isStruct,
} from "../columnar/nestedColumns.js";

/** @typedef {import("../columnar/table.js").Column} Column */
/** @typedef {import("../columnar/table.js").TypedColumn} TypedColumn */
/** @typedef {import("../columnar/table.js").Columns} Columns */
/** @typedef {import("../columnar/table.js").Block} Block */

/**
 * Structured cloning a subarray copies the whole backing once per message.
 * Count distinct views across all projected exports before copying any.
 * @param {Block[][]} facets Private block arrays created by the packer.
 * @param {ArrayBuffer[]} transfer
 */
export function compactViews(facets, transfer) {
    /** @type {Map<ArrayBuffer, Set<TypedColumn> | null>} */
    const groups = new Map();

    /** @type {Map<object, object>} */
    const copies = new Map();

    /** @template {ArrayLike<unknown> | Column | undefined} T @param {T} value @returns {T} */
    function view(value) {
        if (!ArrayBuffer.isView(value)) return value;
        if (copies.size) return /** @type {T} */ (copies.get(value) ?? value);
        const { buffer, byteLength } = value;
        if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < 64 * 1024)
            return value;
        let group = groups.get(buffer);
        if (group === undefined) {
            group = new Set();
            groups.set(buffer, group);
        }
        // A sort can split one buffer into thousands of one-row selections.
        // Leave those shared, even when the visible rows cover little space.
        if (
            group &&
            (byteLength * 2 > buffer.byteLength ||
                group.add(/** @type {TypedColumn} */ (value)).size > 64)
        )
            groups.set(buffer, null);
        return value;
    }

    // Adjacent runs often share columns. Avoid keeping a set of every
    // short-lived block just to skip this common repeat.
    /** @type {Columns} */
    let previous;

    /** @param {Columns} source @returns {Columns} */
    function fields(source) {
        if (!copies.size) {
            if (source !== previous) {
                previous = source;
                for (const name in source)
                    if (Object.hasOwn(source, name)) column(source[name]);
            }
            return source;
        }
        if (!copies.has(source)) {
            const result = Object.create(null);
            for (const key of Object.keys(source))
                result[key] = column(source[key]);
            copies.set(source, result);
        }
        return /** @type {Columns} */ (copies.get(source));
    }

    /** @param {Column} source @returns {Column} */
    function column(source) {
        if (!source.kind) return view(source);
        if (copies.has(source))
            return /** @type {Column} */ (copies.get(source));
        const result = { ...source };
        if (isStruct(result)) result.fields = fields(result.fields);
        else if (result.kind === "dictionary") {
            result.codes = view(result.codes);
            result.validity = view(result.validity);
        } else if (isIndexed(result)) {
            result.sources = result.sources.map(column);
            result.slots = view(result.slots);
            result.rows = view(result.rows);
        } else if (isList(result)) {
            result.values = column(result.values);
            result.offsets = view(result.offsets);
            result.indices = view(result.indices);
            result.selection = view(result.selection);
        } else if (result.kind === "lazyString")
            result.selection = view(result.selection);
        if (copies.size) copies.set(source, result);
        return result;
    }

    // The first pass collects views. Only if there are copies to install
    // do we repeat the walk with the replacements, memoizing shared fields.
    function walk() {
        for (const blocks of facets)
            for (let i = 0; i < blocks.length; i++) {
                const block = blocks[i];
                const columns = fields(block.columns);
                const selection = block.selection && view(block.selection);
                const root =
                    block.root &&
                    /** @type {Block["root"]} */ (column(block.root));
                if (copies.size)
                    blocks[i] = { ...block, columns, selection, root };
            }
    }

    walk();
    for (const [buffer, group] of groups) {
        if (!group) continue;
        let bytes = 0;
        for (const array of group) bytes += array.byteLength;
        if (bytes * 2 > buffer.byteLength) continue;
        for (const array of group) {
            const copy = allocateTypedColumn(array, array.length);
            copy.set(array);
            copies.set(array, copy);
            transfer.push(/** @type {ArrayBuffer} */ (copy.buffer));
        }
    }
    // Preserve table and block array identity for domains and range indexes.
    if (copies.size) walk();
}

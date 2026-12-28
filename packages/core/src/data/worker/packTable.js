import { mapBlocks, rowCount } from "../columnar/block.js";
import { encodeStringColumn } from "../columnar/dictionaryColumn.js";
import { isLazyStringColumn } from "../columnar/lazyStringColumn.js";
import { hasCompleteFields } from "../columnar/fields.js";
import { gatherColumn } from "../columnar/nestedColumns.js";
import { buildColumnarBins } from "../columnarXIndex.js";
import { scanFieldDomain } from "../fieldDomain.js";
import { compactViews } from "./packViews.js";
import { prepareTable } from "./prepareTable.js";

/** @typedef {import("../columnar/table.js").Block} Block */
/** @typedef {import("../columnar/table.js").Column} Column */
/** @typedef {import("../columnar/table.js").Columns} Columns */
/** @typedef {import("../columnar/table.js").Table} Table */

// Avoid scanning small columns or copying almost-complete selections.
// These are transport heuristics, independent of the source and operators.
const MIN_ROWS = 512;

/**
 * Pack one reply across all changed exports. A column can appear in several
 * branches, sometimes with a different logical row order. Transfer only
 * newly allocated buffers so another request can reuse the retained graph.
 */
export function createTablePacker() {
    /** @type {Block[][]} */
    const facets = [];
    /** @type {ArrayBuffer[]} */
    const transfer = [];

    /** @type {Map<Table, import("../fieldDomain.js").Summary[]>} */
    const domains = new Map();

    /** @type {Map<readonly Block[], import("../columnarXIndex.js").PreparedIndex>} */
    const indexes = new Map();

    /** @type {Map<Uint32Array | undefined, Map<Column, Column>>} */
    const packed = new Map();

    /** @param {Column} column */
    function encode(column) {
        if (column.length < MIN_ROWS) return column;
        if (isLazyStringColumn(column) && column.selection) {
            // Preserve negative padding and the full unsigned row range.
            const selection = new Float64Array(column.selection);
            transfer.push(selection.buffer);
            return { ...column, selection };
        }
        if (!Array.isArray(column)) return column;

        const encoded = encodeStringColumn(column, {
            remaining: column.length,
            transfer: true,
        });
        if (encoded) {
            transfer.push(/** @type {ArrayBuffer} */ (encoded.codes.buffer));
            return encoded;
        }

        // Array.every would skip holes. A missing cell must stay missing.
        let compact = true;
        for (let i = 0; i < column.length; i++) {
            const value = column[i];
            if (typeof value !== "number") return column;
            compact &&= Object.is(value, value >>> 0);
        }
        const Storage = compact ? Uint32Array : Float64Array;
        const numbers = new Storage(column);
        transfer.push(numbers.buffer);
        return numbers;
    }

    /** @param {Column} column @param {Uint32Array | undefined} order */
    function packColumn(column, order) {
        if (!order) return encode(column);
        const gathered = gatherColumn(column, order);
        if (gathered.length >= MIN_ROWS && ArrayBuffer.isView(gathered))
            transfer.push(/** @type {ArrayBuffer} */ (gathered.buffer));
        return encode(gathered);
    }

    /**
     * @param {Columns} source
     * @param {Uint32Array | undefined} order
     * @param {import("./region.js").Projection | undefined} projection
     */
    function packColumns(source, order, projection) {
        let cache = packed.get(order);
        if (!cache) {
            cache = new Map();
            packed.set(order, cache);
        }

        // Filter before gathering or encoding. Only retained lazy backings
        // should reach prepareTable, even for small blocks.
        /** @type {Record<string, Column>} */
        const columns = Object.create(null);
        for (const [name, column] of Object.entries(source)) {
            if (
                projection &&
                !projection.fields.has(name) &&
                (!projection.named || name.startsWith("_"))
            )
                continue;
            if (!cache.has(column))
                cache.set(column, packColumn(column, order));
            columns[name] = cache.get(column);
        }
        // Preserve logical names for retain diagnostics, without the values.
        return projection
            ? {
                  columns,
                  unprojectedFields: Object.keys(source),
              }
            : { columns };
    }

    /** @param {Table} table @param {import("./region.js").OutputRequest} [request] */
    function pack(table, request) {
        const projection = request?.projection;
        // Count rows across runs. A sorted file can contribute thousands of
        // one-row selections that together cover its entire backing storage.
        /** @type {Map<Columns, number>} */
        const rows = new Map();
        for (const { blocks } of table)
            for (const block of blocks)
                if (block.length >= MIN_ROWS)
                    rows.set(
                        block.columns,
                        (rows.get(block.columns) ?? 0) + rowCount(block)
                    );

        /** @type {Map<Columns, ReturnType<typeof packColumns>>} */
        const shared = new Map();
        /** @type {typeof shared} */
        const full = new Map();
        /** @param {Block} block @returns {Block} */
        function packBlock(block) {
            if (block.root || (!projection && block.length < MIN_ROWS))
                return block;
            const { selection, columns } = block;
            // Runs sharing storage may differ in which fields have gaps.
            const fields =
                projection && hasCompleteFields(block, projection.fields)
                    ? projection
                    : undefined;
            if (
                selection &&
                block.length >= MIN_ROWS &&
                rows.get(columns) * 3 < block.length * 2
            )
                return {
                    ...block,
                    ...packColumns(columns, selection, fields),
                    length: selection.length,
                    selection: undefined,
                };

            const cache = fields ? shared : full;
            if (!cache.has(columns))
                cache.set(columns, packColumns(columns, undefined, fields));
            return { ...block, ...cache.get(columns) };
        }

        const result = mapBlocks(table, packBlock);
        prepareTable(result);
        for (const { blocks } of result) facets.push(blocks);
        const index = request?.index;
        if (index) {
            const { domain } = index;
            const x = { field: index.x };
            const x2 = { field: index.x2 };
            for (const { blocks } of result) {
                const count = blocks.reduce((n, b) => n + rowCount(b), 0);
                if (count < MIN_ROWS) continue;
                let bins;
                try {
                    bins = buildColumnarBins(blocks, count, domain, x, x2);
                } catch {
                    // Let the host attach the encoding location for missing fields.
                    continue;
                }
                if (!bins) continue;
                indexes.set(blocks, { ...index, bins });
                transfer.push(bins.bounds.buffer);
            }
        }

        if (!request?.domains.length) return result;
        const summaries = [];
        for (const field of request.domains) {
            try {
                // Keep domain summaries small even for wider dictionaries.
                const domain = scanFieldDomain(result, field, 256);
                // Re-extending an index coerced to NaN would erase its extrema.
                if (!domain || Number.isNaN(domain[0])) continue;
                const values = Array.from(domain);
                summaries.push({ ...field, values });
            } catch {
                // Let the host attach the accessor diagnostic if this
                // field is actually read. Other outputs remain usable.
            }
        }
        if (summaries.length) domains.set(result, summaries);
        return result;
    }

    return {
        pack,
        transfer,
        domains,
        indexes,
        finish: () => compactViews(facets, transfer),
    };
}

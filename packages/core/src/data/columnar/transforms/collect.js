import { accessor, compare } from "vega-util";
import { physicalIndex, rowCount } from "../block.js";
import { bindSharedField } from "../blockRows.js";
import { fieldPath } from "../fields.js";
import partitionRows from "../kernels/partitionRows.js";
import { hasNumericOrder } from "../ordering.js";

/** @typedef {import("../block.js").Block} Block */
/** @typedef {(row: number) => any} Read */
/** @typedef {(reader: (block: Block) => Read) => Read} Bind */
/** @typedef {"ascending" | "descending"} Order */
/** @typedef {{field: string | string[], order?: Order | Order[], numeric?: boolean}} Sort */

/**
 * Give each logical occurrence an ordinal and keep its physical address in
 * typed arrays. Repeated selections still have distinct ordinals.
 * @param {readonly Block[]} blocks
 */
function indexRows(blocks) {
    const length = blocks.reduce((sum, block) => sum + rowCount(block), 0);
    /** @type {number[]} */
    const rows = new Array(length);
    const blockAt = new Uint32Array(length);
    const indexAt = new Uint32Array(length);
    let offset = 0;
    for (let blockIndex = 0; blockIndex < blocks.length; blockIndex++) {
        const block = blocks[blockIndex];
        const count = rowCount(block);
        blockAt.fill(blockIndex, offset, offset + count);
        for (let index = 0; index < count; index++, offset++) {
            rows[offset] = offset;
            indexAt[offset] = physicalIndex(block, index);
        }
    }

    return {
        rows,
        /** @type {Bind} */
        bind(reader) {
            if (blocks.length === 1) {
                const read = reader(blocks[0]);
                const { selection } = blocks[0];
                return selection ? (row) => read(selection[row]) : read;
            }
            const reads = blocks.map(reader);
            return (row) => reads[blockAt[row]](indexAt[row]);
        },
        /** @param {number[]} ordered */
        select(ordered) {
            /** @type {Block[]} */
            const output = [];
            let start = 0;
            while (start < ordered.length) {
                const block = blocks[blockAt[ordered[start]]];
                let end = start + 1;
                while (
                    end < ordered.length &&
                    blocks[blockAt[ordered[end]]] === block
                )
                    end++;
                const selection = new Uint32Array(end - start);
                for (let i = start; i < end; i++)
                    selection[i - start] = indexAt[ordered[i]];
                output.push({ ...block, selection });
                start = end;
            }
            return output;
        },
    };
}

/**
 * Compare the same keys as Core's Collector. The single top-level field path
 * uses its numeric subtraction rule, including comparisons that produce NaN.
 * @param {Sort} sort
 * @param {import("../fields.js").LocateField} locate
 */
function compileSort(sort, locate) {
    const fields = Array.isArray(sort.field) ? sort.field : [sort.field];
    const paths = fields.map((field, i) => locate(field, "field", i, sort));
    const readers = paths.map(bindSharedField);
    const firstOrder = Array.isArray(sort.order) ? sort.order[0] : sort.order;
    const numericOrder =
        sort.numeric !== false &&
        paths.length === 1 &&
        paths[0].length === 1 &&
        !fields[0].includes(".")
            ? { path: paths[0], descending: firstOrder === "descending" }
            : undefined;

    return {
        numericOrder,
        /** @param {Bind} bind */
        compare(bind) {
            const reads = readers.map(bind);
            if (numericOrder) {
                const read = reads[0];
                const sign = numericOrder.descending ? -1 : 1;
                return (/** @type {number} */ a, /** @type {number} */ b) =>
                    sign * (read(a) - read(b));
            }
            return compare(
                reads.map((read) => accessor(read, [])),
                sort.order
            );
        },
    };
}

/**
 * @param {{groupby?: readonly string[], sort?: Sort}} [spec]
 * @param {import("../fields.js").LocateField} [locate]
 * @returns {import("../graph.js").Operator}
 */
export function createCollect({ groupby = [], sort } = {}, locate = fieldPath) {
    const order = sort && compileSort(sort, locate);
    const groupReaders = groupby.map((name, i) =>
        bindSharedField(locate(name, "groupby", i))
    );

    return {
        name: "collect",
        run(table) {
            if (groupReaders.length) {
                const input = indexRows(table.flatMap(({ blocks }) => blocks));
                const groupKeys = groupReaders.map(input.bind);
                const compareRows = order?.compare(input.bind);
                /** @type {Map<string, {key: unknown[], rows: number[]}>} */
                const groups = new Map();
                for (const group of partitionRows(input.rows, groupKeys)) {
                    const key = groupKeys.map((read) => read(group[0]));
                    const identity = JSON.stringify(key);
                    const previous = groups.get(identity);
                    groups.set(identity, {
                        key: previous?.key ?? key,
                        rows: group,
                    });
                }
                return Array.from(groups.values(), ({ key, rows }) => ({
                    key,
                    blocks: input.select(
                        compareRows ? rows.sort(compareRows) : rows
                    ),
                }));
            }
            if (!order) return table;
            return table.map((facet) => {
                if (
                    order.numericOrder &&
                    hasNumericOrder(facet, order.numericOrder)
                )
                    return facet;
                const input = indexRows(facet.blocks);
                return input.rows.length < 2
                    ? facet
                    : {
                          ...facet,
                          blocks: input.select(
                              input.rows.sort(order.compare(input.bind))
                          ),
                      };
            });
        },
    };
}

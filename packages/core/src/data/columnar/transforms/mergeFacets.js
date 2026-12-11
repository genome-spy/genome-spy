import FlatQueue from "flatqueue";
import { physicalIndex, rowCount } from "../block.js";
import { bindSharedField } from "../blockRows.js";
import { fieldPath, firstMissingCell, markDenseColumn } from "../fields.js";
import { isLazyStringColumn } from "../lazyStringColumn.js";
import { bindCellReader, isList, isStruct } from "../nestedColumns.js";
import { isDictionaryColumn } from "../dictionaryColumn.js";

/** @typedef {import("../block.js").Block} Block */
/** @typedef {Readonly<{key: readonly unknown[], members: readonly (readonly unknown[])[]}>} MergeGroup */
/** @typedef {ReturnType<typeof describeBlock>} MergeBlock */
/** @typedef {{blocks: readonly Block[], blockIndex: number, block?: Block, layout?: MergeBlock, offset: number, count: number, read?: (row: number) => number}} Cursor */

const batchSize = 4096;

/** @param {Block} block */
function describeBlock(block) {
    const names = Object.keys(block.columns);
    const columns = names.map((name) => block.columns[name]);
    // Preserve the source layout when copying would change its shape or
    // unpack structural columns. Ordinary complete fields can share a batch.
    const complete =
        !block.root &&
        columns.every(
            (column) =>
                !isList(column) &&
                !isStruct(column) &&
                firstMissingCell(block, column) === undefined
        );
    return {
        block,
        names,
        columns,
        readers: columns.some(
            (column) => isDictionaryColumn(column) || isLazyStringColumn(column)
        )
            ? columns.map(bindCellReader)
            : undefined,
        shape: complete ? JSON.stringify(names) : undefined,
    };
}

/** @param {Cursor} cursor @param {ReturnType<typeof bindSharedField>} position */
function advanceBlock(cursor, position) {
    while (++cursor.blockIndex < cursor.blocks.length) {
        const block = cursor.blocks[cursor.blockIndex];
        const count = rowCount(block);
        if (!count) continue;
        cursor.block = block;
        cursor.layout = describeBlock(block);
        cursor.offset = 0;
        cursor.count = count;
        cursor.read = position(block);
        return true;
    }
    return false;
}

/** @param {Block} left @param {Block} right */
function sharesRowStorage(left, right) {
    return (
        left.columns === right.columns &&
        left.length === right.length &&
        left.root === right.root
    );
}

/**
 * Merge through one cursor per member. Interleaved rows with the same file
 * and field layout can share an output block. Runs over shared storage borrow
 * the original columns, including any dictionaries.
 * @param {readonly (readonly Block[])[]} runs
 * @param {ReturnType<typeof bindSharedField>} position
 */
function mergeRuns(runs, position) {
    /** @type {FlatQueue<number>} */
    const queue = new FlatQueue();
    /** @type {Cursor[]} */
    const cursors = runs.map((blocks) => ({
        blocks,
        blockIndex: -1,
        offset: 0,
        count: 0,
    }));
    let length = 0;
    for (const [i, cursor] of cursors.entries()) {
        if (advanceBlock(cursor, position)) {
            queue.push(i, cursor.read(physicalIndex(cursor.block, 0)));
            for (const block of cursor.blocks) length += rowCount(block);
        }
    }

    const indices = new Uint32Array(length);
    /** @type {Block[]} */
    const blocks = [];
    /** @type {MergeBlock | undefined} */
    let current;
    /** @type {unknown[][] | undefined} */
    let gathered;
    let start = 0;
    let end = 0;

    function publish() {
        const { block, names } = current;
        if (gathered) {
            const length = end - start;
            const columns = Object.fromEntries(
                names.map((name, i) => {
                    const values = gathered[i];
                    markDenseColumn(values);
                    return [name, values];
                })
            );
            blocks.push({ length, columns, file: block.file });
            return;
        }

        const previous = blocks.at(-1);
        if (
            previous?.selection &&
            previous.file === block.file &&
            sharesRowStorage(previous, block)
        ) {
            // Both selections occupy adjacent ranges in the merge index buffer.
            // Keep one output block so transforms allocate once for these columns.
            blocks[blocks.length - 1] = {
                ...previous,
                selection: indices.subarray(
                    start - previous.selection.length,
                    end
                ),
            };
        } else {
            blocks.push({ ...block, selection: indices.subarray(start, end) });
        }
    }

    let member;
    while ((member = queue.pop()) !== undefined) {
        const cursor = cursors[member];
        const block = cursor.block;
        const layout = cursor.layout;
        if (
            !current ||
            (current.shape !== undefined && end - start === batchSize) ||
            (block !== current.block &&
                (current.shape === undefined ||
                    current.shape !== layout.shape ||
                    current.block.file !== block.file))
        ) {
            if (current) publish();
            current = layout;
            gathered = undefined;
            start = end;
        }

        const row = physicalIndex(block, cursor.offset++);
        if (
            !gathered &&
            block !== current.block &&
            !sharesRowStorage(block, current.block)
        ) {
            gathered = current.columns.map((column, j) => {
                const values = [];
                const read = current.readers?.[j];
                for (let i = start; i < end; i++)
                    values[i - start] = read
                        ? read(indices[i])
                        : column[indices[i]];
                return values;
            });
        }
        if (gathered) {
            if (layout.readers) {
                for (let i = 0; i < gathered.length; i++)
                    gathered[i][end - start] = layout.readers[i](row);
            } else {
                for (let i = 0; i < gathered.length; i++)
                    gathered[i][end - start] = layout.columns[i][row];
            }
        } else {
            indices[end] = row;
        }
        end++;
        if (cursor.offset < cursor.count || advanceBlock(cursor, position)) {
            queue.push(
                member,
                cursor.read(physicalIndex(cursor.block, cursor.offset))
            );
        }
    }
    if (current) publish();
    return blocks;
}

/**
 * App supplies group members in sample order. A merge field requires each
 * input facet to be sorted by that field. Without one, append the input facets
 * in member order.
 * @param {{field?: string | import("../fields.js").FieldPath}} spec
 * @param {string} [membership]
 * @returns {import("../graph.js").Operator}
 */
export function createMergeFacets({ field }, membership = "groups") {
    const path = typeof field === "string" ? fieldPath(field) : field;
    const position = path && bindSharedField(path);
    return {
        name: "mergeFacets",
        parameters: [membership],
        run(table, values) {
            const facets = new Map(
                table.map((facet) => [JSON.stringify(facet.key), facet.blocks])
            );
            const groups = /** @type {readonly MergeGroup[]} */ (
                values[membership]
            );
            return groups.map(({ key, members }) => {
                const runs = members.map(
                    (member) => facets.get(JSON.stringify(member)) ?? []
                );
                return {
                    key,
                    blocks: position ? mergeRuns(runs, position) : runs.flat(),
                    metadata: { sampleCount: members.length },
                };
            });
        },
    };
}

import FlatQueue from "flatqueue";
import { physicalIndex, rowCount } from "../block.js";
import { bindSharedField } from "../blockRows.js";
import { fieldPath } from "../fields.js";

/** @typedef {import("../block.js").Block} Block */
/** @typedef {Readonly<{key: readonly unknown[], members: readonly (readonly unknown[])[]}>} Group */
/** @typedef {{blocks: readonly Block[], blockIndex: number, block?: Block, offset: number, count: number, read?: (row: number) => number}} Cursor */

/** @param {Cursor} cursor @param {ReturnType<typeof bindSharedField>} position */
function advanceBlock(cursor, position) {
    while (++cursor.blockIndex < cursor.blocks.length) {
        const block = cursor.blocks[cursor.blockIndex];
        const count = rowCount(block);
        if (!count) continue;
        cursor.block = block;
        cursor.offset = 0;
        cursor.count = count;
        cursor.read = position(block);
        return true;
    }
    return false;
}

/**
 * Merge through one cursor per member. Output runs borrow source columns and
 * file metadata, with their indices stored in one shared allocation per group.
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
    /** @type {Block | undefined} */
    let current;
    let start = 0;
    let end = 0;
    let member;
    while ((member = queue.pop()) !== undefined) {
        const cursor = cursors[member];
        const block = cursor.block;
        if (block !== current) {
            if (current)
                blocks.push({
                    ...current,
                    selection: indices.subarray(start, end),
                });
            current = block;
            start = end;
        }
        indices[end++] = physicalIndex(block, cursor.offset++);
        if (cursor.offset < cursor.count || advanceBlock(cursor, position)) {
            queue.push(
                member,
                cursor.read(physicalIndex(cursor.block, cursor.offset))
            );
        }
    }
    if (current)
        blocks.push({ ...current, selection: indices.subarray(start, end) });
    return blocks;
}

/**
 * App supplies ordered group definitions. Each original facet is start sorted.
 * @param {{field: string}} spec
 * @param {string} [membership]
 * @returns {import("../graph.js").Operator}
 */
export function createMergeFacets({ field }, membership = "groups") {
    const position = bindSharedField(fieldPath(field));
    return {
        name: "mergeFacets",
        parameters: [membership],
        run(table, values) {
            const facets = new Map(
                table.map((facet) => [JSON.stringify(facet.key), facet.blocks])
            );
            const groups = /** @type {readonly Group[]} */ (values[membership]);
            return groups.map(({ key, members }) => ({
                key,
                blocks: mergeRuns(
                    members.map(
                        (member) => facets.get(JSON.stringify(member)) ?? []
                    ),
                    position
                ),
                metadata: { sampleCount: members.length },
            }));
        },
    };
}

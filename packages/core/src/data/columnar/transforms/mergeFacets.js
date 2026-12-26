import facetKey from "../facetKey.js";
import FlatQueue from "flatqueue";
import { physicalIndex, rowCount } from "../block.js";
import { bindSharedField, orderedOutput } from "../blockRows.js";
import { fieldPath } from "../fields.js";

/** @typedef {import("../table.js").Block} Block */
/** @typedef {Readonly<{key: readonly unknown[], members: readonly (readonly unknown[])[]}>} MergeGroup */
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

    const output = orderedOutput(length);
    let member;
    while ((member = queue.pop()) !== undefined) {
        const cursor = cursors[member];
        output.add(cursor.block, physicalIndex(cursor.block, cursor.offset++));
        if (cursor.offset < cursor.count || advanceBlock(cursor, position)) {
            queue.push(
                member,
                cursor.read(physicalIndex(cursor.block, cursor.offset))
            );
        }
    }
    return output.finish();
}

/**
 * App supplies group members in sample order. A merge field requires each
 * input facet to be sorted by that field. Without one, append the input facets
 * in member order.
 * @param {{field?: string | import("../fields.js").FieldPath}} spec
 * @param {string} [membership]
 * @returns {import("../operator.js").Operator}
 */
export function createMergeFacets({ field }, membership = "groups") {
    const path = typeof field === "string" ? fieldPath(field) : field;
    const position = path && bindSharedField(path);
    return {
        name: "mergeFacets",
        parameters: [membership],
        run(table, values) {
            const facets = new Map(
                table.map((facet) => [facetKey(facet.key), facet.blocks])
            );
            const groups = /** @type {readonly MergeGroup[]} */ (
                values[membership]
            );
            return groups.map(({ key, members }) => {
                const runs = members.map(
                    (member) => facets.get(facetKey(member)) ?? []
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

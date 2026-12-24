import { getColumn } from "../fields.js";
import {
    compactSparseBlock,
    mapBlocks,
    physicalIndex,
    rowCount,
    separateRepeatedRows,
} from "../block.js";
import IdentifierAllocator, {
    UNIQUE_ID_KEY,
} from "../kernels/identifierAllocator.js";

/**
 * @param {import("../kernels/identifierAllocator.js").IdentifierPool | undefined} pool
 * @param {boolean} [preserveExisting] The bound ancestry contains an authored identifier.
 */
export function createIdentifier(pool, preserveExisting = false) {
    const allocator = new IdentifierAllocator(pool);

    /** @param {import("../block.js").Block} block */
    function inherited(block) {
        return preserveExisting && getColumn(block, UNIQUE_ID_KEY);
    }

    return {
        name: "identifier",
        collectorProjection: {
            /** @param {import("../graph.js").FieldDemand} demand */
            inputFields(demand) {
                if (demand === "*") return "*";
                const id = new Set([UNIQUE_ID_KEY]);
                return preserveExisting
                    ? demand.union(id)
                    : demand.difference(id);
            },
        },

        /** @param {import("../block.js").Table} table */
        missingBlocks(table) {
            let rows = 0;
            for (const facet of table)
                for (const block of facet.blocks)
                    if (!inherited(block)) rows += rowCount(block);
            return allocator.missingBlocks(rows);
        },

        grant: allocator.grant.bind(allocator),

        /** @param {import("../block.js").Table} table */
        run(table) {
            allocator.reset();
            return mapBlocks(table, (input) => {
                if (inherited(input)) return input;
                const block = separateRepeatedRows(
                    compactSparseBlock(input, 1)
                );
                const ids = new Uint32Array(block.length);
                for (let i = 0, count = rowCount(block); i < count; i++) {
                    ids[physicalIndex(block, i)] = allocator.next();
                }
                return {
                    ...block,
                    columns: { ...block.columns, [UNIQUE_ID_KEY]: ids },
                };
            });
        },
    };
}

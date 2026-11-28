import { getColumn } from "../fields.js";
import {
    mapBlocks,
    physicalIndex,
    rowCount,
    separateRepeatedRows,
} from "../block.js";
import IdentifierAllocator, {
    UNIQUE_ID_KEY,
} from "../kernels/identifierAllocator.js";

/**
 * @param {boolean} [preserveExisting] The bound ancestry contains an authored identifier.
 * @returns {import("../graph.js").Operator}
 */
export function createIdentifier(preserveExisting = false) {
    const allocator = new IdentifierAllocator();
    return {
        name: "identifier",
        run(table) {
            allocator.reset();
            return mapBlocks(table, (input) => {
                if (preserveExisting && getColumn(input, UNIQUE_ID_KEY))
                    return input;
                const block = separateRepeatedRows(input);
                const ids = new Float64Array(block.length);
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

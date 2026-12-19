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
 * @param {ConstructorParameters<typeof IdentifierAllocator>[0]} [range] Reserved by the host for a worker.
 * @returns {import("../graph.js").Operator}
 */
export function createIdentifier(preserveExisting = false, range) {
    const allocator = new IdentifierAllocator(range);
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

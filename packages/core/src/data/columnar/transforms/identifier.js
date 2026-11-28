import {
    mapBlocks,
    physicalIndex,
    rowCount,
    separateRepeatedRows,
} from "../block.js";
import IdentifierAllocator, {
    UNIQUE_ID_KEY,
} from "../kernels/identifierAllocator.js";

/** @returns {import("../graph.js").Operator} */
export function createIdentifier() {
    const allocator = new IdentifierAllocator();
    return {
        name: "identifier",
        run(table) {
            allocator.reset();
            return mapBlocks(table, (input) => {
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

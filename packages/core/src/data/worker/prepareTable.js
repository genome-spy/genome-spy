import {
    isLazyStringColumn,
    materializeStringBacking,
} from "../columnar/lazyStringColumn.js";
import { isIndexed, isList, isStruct } from "../columnar/nestedColumns.js";

/**
 * Decoder functions cannot cross a structured clone boundary. Decode only
 * the backings referenced by exported columns. Gathered strings share
 * their backing and retain their individual row mappings.
 * @param {import("../columnar/block.js").Table} table
 */
export function prepareTable(table) {
    for (const { blocks } of table) {
        for (const block of blocks) {
            for (const column of Object.values(block.columns))
                prepareColumn(column);
            if (block.root) prepareColumn(block.root);
        }
    }
    return table;
}

/** @param {import("../columnar/block.js").Column} column */
function prepareColumn(column) {
    if (isLazyStringColumn(column)) materializeStringBacking(column);
    else if (isIndexed(column)) column.sources.forEach(prepareColumn);
    else if (isList(column)) prepareColumn(column.values);
    else if (isStruct(column))
        Object.values(column.fields).forEach(prepareColumn);
}

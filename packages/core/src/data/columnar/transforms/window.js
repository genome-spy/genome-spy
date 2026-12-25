import derivedFields from "../derivedFields.js";
import { accessor, compare } from "vega-util";
import {
    compactSparseBlock,
    rowCount,
    separateRepeatedRows,
} from "../block.js";
import { iterateFilePartitions } from "../blockRows.js";
import { bindField, fieldPath, markDenseColumn } from "../fields.js";
import partitionRows, { contiguousGroups } from "../kernels/partitionRows.js";
import {
    createWindowEvaluator,
    prepareWindow,
} from "../kernels/windowPartition.js";
import { getContiguousGroups, preserveOrdering } from "../ordering.js";

/** @typedef {import("../block.js").Block} Block */
/** @typedef {import("../../../spec/transform.js").WindowParams | import("../../../spec/transform.js").JoinAggregateParams} Spec */

/**
 * Sort logical positions in an ordinary array and resolve their physical rows
 * through parallel indices. Different occurrences of a block get distinct positions.
 * @param {readonly Block[]} blocks
 */
function windowRows(blocks) {
    const counts = blocks.map(rowCount);
    const length = counts.reduce((sum, count) => sum + count, 0);
    /** @type {number[]} */
    const rows = new Array(length);
    const blockIndices = new Uint32Array(length);
    const physicalRows = new Uint32Array(length);
    let ordinal = 0;
    for (let block = 0; block < blocks.length; block++) {
        const selection = blocks[block].selection;
        for (let row = 0; row < counts[block]; row++, ordinal++) {
            rows[ordinal] = ordinal;
            blockIndices[ordinal] = block;
            physicalRows[ordinal] = selection?.[row] ?? row;
        }
    }
    return {
        rows,
        blockIndices,
        physicalRows,
        /** @param {readonly string[]} path */
        bind(path) {
            const readers = blocks.map((block) => bindField(block, path));
            return (/** @type {number} */ row) =>
                readers[blockIndices[row]](physicalRows[row]);
        },
    };
}

/** @param {Spec} spec @param {import("../fields.js").LocateField} [locate] @returns {import("../graph.js").Operator} */
export function createWindow(spec, locate = fieldPath) {
    /** @type {Set<string>} */
    const roots = new Set();
    const prepared = prepareWindow(spec, (name, i) => {
        const path = locate(name, "fields", i);
        roots.add(path[0]);
        return path;
    });
    const groupPaths = (spec.groupby ?? []).map((name, i) =>
        locate(name, "groupby", i)
    );
    const changes = { writtenFields: prepared.outputFields };
    const sort = spec.type === "window" ? spec.sort : undefined;
    const sortPaths =
        sort &&
        [sort.field].flat().map((name, i) => locate(name, "field", i, sort));

    for (const path of groupPaths.concat(sortPaths ?? [])) roots.add(path[0]);

    /**
     * @param {import("../block.js").Facet} facet
     * @param {readonly Block[]} inputBlocks
     */
    function runPartition(facet, inputBlocks) {
        const blocks = inputBlocks.map((block) =>
            separateRepeatedRows(
                compactSparseBlock(block, prepared.outputFields.length)
            )
        );
        const { rows, blockIndices, physicalRows, bind } = windowRows(blocks);
        const plan = prepared.bind(bind);
        const groupKeys = groupPaths.map(bind);
        const compareRows = sortPaths
            ? compare(
                  sortPaths.map((path) => accessor(bind(path))),
                  sort.order
              )
            : undefined;
        // Group ends are relative to the complete facet.
        const contiguous =
            inputBlocks === facet.blocks &&
            getContiguousGroups(facet, groupPaths);
        const groups = contiguous
            ? contiguousGroups(rows, groupKeys, contiguous.ends)
            : partitionRows(rows, groupKeys);
        const outputs = blocks.map((block) =>
            plan.outputFields.map(() => new Array(block.length))
        );
        const evaluate = createWindowEvaluator(plan, compareRows);
        for (const group of groups) {
            if (!group.length) continue;
            if (compareRows && group.length > 1) group.sort(compareRows);
            const first = blockIndices[group[0]];
            const block = blocks[first];
            // The evaluator can write directly when partition and block positions agree.
            const direct =
                !plan.sharedFrame &&
                !block.selection &&
                group.length === block.length &&
                group.every(
                    (row, i) =>
                        blockIndices[row] === first && physicalRows[row] === i
                );
            const result = evaluate(group, direct ? outputs[first] : undefined);
            if (direct) continue;
            for (let index = 0; index < group.length; index++) {
                const ordinal = group[index];
                const row = physicalRows[ordinal];
                const columns = outputs[blockIndices[ordinal]];
                for (let i = 0; i < columns.length; i++)
                    columns[i][row] = result[i][plan.sharedFrame ? 0 : index];
            }
        }

        return blocks.map((block, blockIndex) => ({
            ...block,
            columns: {
                ...block.columns,
                ...Object.fromEntries(
                    plan.outputFields.map((name, i) => {
                        const column = outputs[blockIndex][i];
                        markDenseColumn(column, block.selection);
                        return [name, column];
                    })
                ),
            },
        }));
    }

    return {
        name: spec.type,
        collectorProjection: derivedFields(prepared.outputFields, roots),
        run(table) {
            const output = table.map((facet) => ({
                ...facet,
                blocks: iterateFilePartitions(facet)
                    .flatMap(({ blocks }) => runPartition(facet, blocks))
                    .toArray(),
            }));
            return preserveOrdering(table, output, changes);
        },
    };
}

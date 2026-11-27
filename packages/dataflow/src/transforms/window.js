import { compare } from "vega-util";
import { separateRepeatedRows } from "../block.js";
import { blockRows, bindBlockRowField } from "../blockRows.js";
import { fieldPath, markDenseColumn } from "../fields.js";
import partitionRows, { contiguousGroups } from "../kernels/partitionRows.js";
import { prepareWindow, evaluateWindow } from "../kernels/windowPartition.js";
import { getContiguousGroups, preserveOrdering } from "../ordering.js";

/** @typedef {import("../blockRows.js").BlockRow} BlockRow */
/** @typedef {import("../block.js").Block} Block */
/** @typedef {import("../../../core/src/spec/transform.js").WindowParams | import("../../../core/src/spec/transform.js").JoinAggregateParams} Spec */

/** @param {Spec} spec @returns {import("../graph.js").Operator} */
export function createWindow(spec) {
    const plan = prepareWindow(spec, (index) =>
        bindBlockRowField(fieldPath(spec.fields[index]))
    );
    const groupPaths = (spec.groupby ?? []).map(fieldPath);
    const groupKeys = groupPaths.map(bindBlockRowField);
    const changes = { writtenFields: plan.outputFields };
    const sort = spec.type === "window" ? spec.sort : undefined;
    const compareRows = sort
        ? compare(
              [sort.field]
                  .flat()
                  .map((name) => bindBlockRowField(fieldPath(name))),
              sort.order
          )
        : undefined;
    return {
        name: spec.type,
        run(table) {
            const output = table.map((facet) => {
                const blocks = facet.blocks.map(separateRepeatedRows);
                const rows = blockRows(blocks);
                const contiguous = getContiguousGroups(facet, groupPaths);
                const groups = contiguous
                    ? contiguousGroups(rows, groupKeys, contiguous.ends)
                    : partitionRows(Array.from(rows), groupKeys);
                /** @type {Map<Block, unknown[][]>} */
                const outputs = new Map(
                    blocks.map((block) => [
                        block,
                        plan.outputFields.map(() => new Array(block.length)),
                    ])
                );
                for (const group of groups) {
                    if (!group.length) continue;
                    if (compareRows) group.sort(compareRows);
                    const first = group[0].block;
                    // The evaluator can write directly when partition and block positions agree.
                    const direct =
                        !plan.sharedFrame &&
                        !first.selection &&
                        group.length === first.length &&
                        group.every(
                            ({ block, index }, i) =>
                                block === first && index === i
                        );
                    const result = evaluateWindow(
                        group,
                        plan,
                        compareRows,
                        direct ? outputs.get(first) : undefined
                    );
                    if (direct) continue;
                    for (const [
                        index,
                        { block, index: row },
                    ] of group.entries()) {
                        const columns = outputs.get(block);
                        for (let i = 0; i < columns.length; i++)
                            columns[i][row] =
                                result[i][plan.sharedFrame ? 0 : index];
                    }
                }
                return {
                    ...facet,
                    blocks: blocks.map((block) => ({
                        ...block,
                        columns: {
                            ...block.columns,
                            ...Object.fromEntries(
                                plan.outputFields.map((name, i) => {
                                    const column = outputs.get(block)[i];
                                    if (!block.selection)
                                        markDenseColumn(column);
                                    return [name, column];
                                })
                            ),
                        },
                    })),
                };
            });
            return preserveOrdering(table, output, changes);
        },
    };
}

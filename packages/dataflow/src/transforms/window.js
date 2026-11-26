import { compare } from "vega-util";
import { separateRepeatedRows } from "../block.js";
import { blockRows, bindBlockRowField } from "../blockRows.js";
import { fieldPath } from "../fields.js";
import partitionRows from "../kernels/partitionRows.js";
import { prepareWindow, evaluateWindow } from "../kernels/windowPartition.js";

/** @typedef {import("../blockRows.js").BlockRow} BlockRow */
/** @typedef {import("../block.js").Block} Block */
/** @typedef {import("../../../core/src/spec/transform.js").WindowParams | import("../../../core/src/spec/transform.js").JoinAggregateParams} Spec */

/** @param {Spec} spec @returns {import("../graph.js").Operator} */
export function createWindow(spec) {
    const plan = prepareWindow(spec, (index) =>
        bindBlockRowField(fieldPath(spec.fields[index]))
    );
    const groupKeys = (spec.groupby ?? []).map((name) =>
        bindBlockRowField(fieldPath(name))
    );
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
            return table.map((facet) => {
                const blocks = facet.blocks.map(separateRepeatedRows);
                const groups = partitionRows(
                    Array.from(blockRows(blocks)),
                    groupKeys
                );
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
                    const result = evaluateWindow(group, plan, compareRows);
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
                                plan.outputFields.map((name, i) => [
                                    name,
                                    outputs.get(block)[i],
                                ])
                            ),
                        },
                    })),
                };
            });
        },
    };
}

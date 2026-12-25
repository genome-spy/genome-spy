import FlatQueue from "flatqueue";
import {
    compactSparseBlock,
    physicalIndex,
    rowCount,
    separateRepeatedRows,
} from "../block.js";
import { bindField, fieldPath } from "../fields.js";

/** @param {{start: string, end: string, spacing?: number, as?: string, preference?: string, preferredOrder?: unknown[]}} spec @param {import("../fields.js").LocateField} [locate] @returns {import("../graph.js").Operator} */
export function createPileup(
    { start, end, spacing = 1, as = "lane", preference, preferredOrder },
    locate = fieldPath
) {
    if (!!preference !== !!preferredOrder)
        throw new Error(
            'Pileup requires both "preference" and "preferredOrder".'
        );
    const left = locate(start, "start");
    const right = locate(end, "end");
    const priority = preference && locate(preference, "preference");
    return {
        name: "pileup",
        run(table) {
            return table.map((facet) => {
                /** @type {FlatQueue<number>} */
                const ends = new FlatQueue();
                /** @type {FlatQueue<number>} */
                const free = new FlatQueue();
                const preferred =
                    priority && new Float64Array(65536).fill(-Infinity);
                let lastStart = -Infinity;
                let allocated = 0;
                const blocks = facet.blocks.map((input) => {
                    const block = separateRepeatedRows(
                        compactSparseBlock(input, 1)
                    );
                    const readStart = bindField(block, left);
                    const readEnd = bindField(block, right);
                    const readPreference =
                        priority && bindField(block, priority);
                    const lanes = new Uint32Array(block.length);
                    for (let i = 0, count = rowCount(block); i < count; i++) {
                        const row = physicalIndex(block, i);
                        const start = readStart(row);
                        const end = readEnd(row) + spacing;
                        let lane;
                        if (preferred) {
                            if (start < lastStart) preferred.fill(-Infinity);
                            const candidate = preferredOrder.indexOf(
                                readPreference(row)
                            );
                            lane =
                                candidate >= 0 && preferred[candidate] < start
                                    ? candidate
                                    : preferred.findIndex((end) => end < start);
                            if (lane < 0) throw new Error("Out of lanes!");
                            preferred[lane] = end;
                        } else {
                            while (
                                ends.length &&
                                (ends.peekValue() <= start || start < lastStart)
                            ) {
                                const lane = ends.pop();
                                free.push(lane, lane);
                            }
                            lane = free.pop() ?? allocated++;
                            ends.push(lane, end);
                        }
                        lastStart = start;
                        lanes[row] = lane;
                    }
                    return {
                        ...block,
                        columns: { ...block.columns, [as]: lanes },
                    };
                });
                return { ...facet, blocks };
            });
        },
    };
}

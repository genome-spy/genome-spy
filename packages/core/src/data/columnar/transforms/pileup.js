import FlatQueue from "flatqueue";
import { physicalIndex, rowCount, prepareRowOutputs } from "../block.js";
import derivedFields from "../derivedFields.js";
import { bindField, fieldPath } from "../fields.js";

/** @param {Omit<import("../../../spec/transform.js").PileupParams, "type">} spec @param {import("../fields.js").LocateField} [locate] @returns {import("../operator.js").Operator} */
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
    const inputs = [left[0], right[0]];
    if (priority) inputs.push(priority[0]);
    return {
        name: "pileup",
        ...derivedFields([as], inputs),
        run(table) {
            return table.map((facet) => {
                /** @type {FlatQueue<number>} */
                const ends = new FlatQueue();
                /** @type {FlatQueue<number>} */
                const free = new FlatQueue();
                const laneEnds =
                    priority && new Float64Array(65536).fill(-Infinity);
                let lastStart = -Infinity;
                let allocated = 0;
                const blocks = facet.blocks.map((input) => {
                    const block = prepareRowOutputs(input, 1);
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
                        if (laneEnds) {
                            if (start < lastStart) laneEnds.fill(-Infinity);
                            const candidate =
                                /** @type {readonly unknown[]} */ (
                                    preferredOrder
                                ).indexOf(readPreference(row));
                            lane =
                                candidate >= 0 && laneEnds[candidate] <= start
                                    ? candidate
                                    : laneEnds.findIndex((end) => end <= start);
                            if (lane < 0) throw new Error("Out of lanes!");
                            laneEnds[lane] = end;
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

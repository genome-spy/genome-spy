import { accessor, compare } from "vega-util";
import { blockRows, bindBlockRowField, selectBlockRuns } from "../blockRows.js";
import { fieldPath } from "../fields.js";
import partitionRows from "../kernels/partitionRows.js";
import { hasNumericOrder } from "../ordering.js";

/** @typedef {import("../blockRows.js").BlockRow} BlockRow */
/** @typedef {"ascending" | "descending"} Order */
/** @typedef {{field: string | string[], order?: Order | Order[], numeric?: boolean}} Sort */

/**
 * Compare the same keys as Core's Collector. The single top-level field path
 * uses its numeric subtraction rule, including comparisons that produce NaN.
 * @param {Sort} sort
 * @param {import("../fields.js").LocateField} locate
 */
function compileSort(sort, locate) {
    const fields = Array.isArray(sort.field) ? sort.field : [sort.field];
    const paths = fields.map((field, i) => locate(field, "field", i, sort));
    const reads = paths.map(bindBlockRowField);
    if (
        sort.numeric !== false &&
        paths.length === 1 &&
        paths[0].length === 1 &&
        !fields[0].includes(".")
    ) {
        const read = reads[0];
        const firstOrder = Array.isArray(sort.order)
            ? sort.order[0]
            : sort.order;
        const descending = firstOrder === "descending";
        const sign = descending ? -1 : 1;
        return {
            numericOrder: { path: paths[0], descending },
            compareRows: (
                /** @type {BlockRow} */ a,
                /** @type {BlockRow} */ b
            ) => sign * (read(a) - read(b)),
        };
    }
    return {
        compareRows: compare(
            reads.map((read) => accessor(read, [])),
            sort.order
        ),
    };
}

/**
 * @param {{groupby?: readonly string[], sort?: Sort}} [spec]
 * @param {import("../fields.js").LocateField} [locate]
 * @returns {import("../graph.js").Operator}
 */
export function createCollect({ groupby = [], sort } = {}, locate = fieldPath) {
    const { compareRows, numericOrder } = sort ? compileSort(sort, locate) : {};
    const groupKeys = groupby.map((name, i) =>
        bindBlockRowField(locate(name, "groupby", i))
    );

    return {
        name: "collect",
        run(table) {
            if (groupKeys.length) {
                const rows = table.flatMap(({ blocks }) =>
                    Array.from(blockRows(blocks))
                );
                /** @type {Map<string, {key: unknown[], rows: BlockRow[]}>} */
                const groups = new Map();
                for (const group of partitionRows(rows, groupKeys)) {
                    const key = groupKeys.map((read) => read(group[0]));
                    const identity = JSON.stringify(key);
                    const previous = groups.get(identity);
                    groups.set(identity, {
                        key: previous?.key ?? key,
                        rows: group,
                    });
                }
                return Array.from(groups.values(), ({ key, rows }) => ({
                    key,
                    blocks: selectBlockRuns(
                        compareRows ? rows.sort(compareRows) : rows
                    ),
                }));
            }
            if (!compareRows) return table;
            return table.map((facet) => {
                if (numericOrder && hasNumericOrder(facet, numericOrder))
                    return facet;
                const rows = Array.from(blockRows(facet.blocks));
                return rows.length < 2
                    ? facet
                    : {
                          ...facet,
                          blocks: selectBlockRuns(rows.sort(compareRows)),
                      };
            });
        },
    };
}

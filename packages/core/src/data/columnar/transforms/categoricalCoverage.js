import FlatQueue from "flatqueue";
import { physicalIndex, rowCount } from "../block.js";
import { bindSharedFields } from "../blockRows.js";
import { closedSchema, fieldPath, markDenseColumn } from "../fields.js";
import { UNIQUE_ID_KEY } from "../kernels/identifierAllocator.js";
import { withOrdering } from "../ordering.js";

/** @typedef {string | boolean | number} Category */
/** @typedef {{category: Category, count: number, delta: number, pending: boolean}} CategoryState */

// TODO(GenomeSpy v2.0): Share the groupby contract with coverage. Combine
// repeated keys within each partition and sweep contiguous, start-sorted
// groups directly.
/**
 * Sweep sorted half-open intervals, committing starts and ends at a coordinate
 * together so unchanged count vectors merge into one output span.
 * @param {import("./coverage.js").Coordinates & {category: string, as?: string[]}} spec
 * @param {import("../fields.js").LocateField} [locate]
 * @returns {import("../operator.js").Operator}
 */
export function createCategoricalCoverage(
    {
        start,
        end,
        chrom,
        category,
        asStart = start,
        asEnd = end,
        asChrom = chrom,
        as = ["category", "count", "total"],
    },
    locate = fieldPath
) {
    const names = [asStart, asEnd, ...as, ...(asChrom ? [asChrom] : [])];
    if (
        as.length !== 3 ||
        new Set(names).size !== names.length ||
        names.some((name) => !name || name === UNIQUE_ID_KEY)
    ) {
        throw new Error(
            "Categorical coverage requires distinct output field names."
        );
    }
    const bind = bindSharedFields([
        locate(start, "start"),
        locate(end, "end"),
        locate(category, "category"),
        chrom ? locate(chrom, "chrom") : undefined,
    ]);
    const numericOrder = chrom
        ? undefined
        : { path: [asStart], descending: false };
    const contiguousKeys =
        chrom && !asChrom
            ? undefined
            : [...(chrom ? [[asChrom]] : []), [asStart], [asEnd]];
    return {
        name: "categoricalCoverage",
        ...closedSchema(names),
        run(table) {
            return table.map((facet) => {
                /** @type {unknown[][]} */
                const columns = names.map(() => /** @type {unknown[]} */ ([]));
                /** @type {number[] | undefined} */
                const groupEnds = contiguousKeys ? [] : undefined;
                /** @type {Map<Category, CategoryState>} */
                const states = new Map();
                /** @type {(CategoryState | undefined)[]} */
                const pending = [];
                let pendingCount = 0;
                let changedCount = 0;
                /** @type {FlatQueue<CategoryState>} */
                const ends = new FlatQueue();
                const seen = new Set();
                let position = -Infinity;
                let spanStart = 0;
                let total = 0;
                /** @type {unknown} */
                let chromosome;

                /** @param {CategoryState} state @param {number} delta */
                function addChange(state, delta) {
                    // Keep one pending entry even if its delta cancels and changes again.
                    if (!state.pending) {
                        state.pending = true;
                        pending[pendingCount++] = state;
                    }
                    if (!state.delta) changedCount++;
                    state.delta += delta;
                    if (!state.delta) changedCount--;
                }

                /** @param {number} target */
                function advance(target) {
                    while (position < target) {
                        if (changedCount) {
                            const firstRow = columns[0].length;
                            for (const { category, count } of states.values()) {
                                if (!count) continue;
                                columns[0].push(spanStart);
                                columns[1].push(position);
                                columns[2].push(category);
                                columns[3].push(count);
                                columns[4].push(total);
                                if (asChrom) columns[5].push(chromosome);
                            }
                            if (groupEnds && columns[0].length !== firstRow)
                                groupEnds.push(columns[0].length);
                            spanStart = position;
                        }

                        for (let i = 0; i < pendingCount; i++) {
                            const state = pending[i];
                            state.count += state.delta;
                            total += state.delta;
                            state.delta = 0;
                            state.pending = false;
                            pending[i] = undefined;
                            if (!state.count) states.delete(state.category);
                        }
                        pendingCount = 0;
                        changedCount = 0;

                        position = Math.min(
                            target,
                            ends.peekValue() ?? Infinity
                        );
                        while (ends.peekValue() === position)
                            addChange(ends.pop(), -1);
                    }
                }

                for (const block of facet.blocks) {
                    const count = rowCount(block);
                    if (!count) continue;
                    const [readStart, readEnd, readCategory, readChrom] =
                        bind(block);
                    for (let i = 0; i < count; i++) {
                        const row = physicalIndex(block, i);
                        const category = readCategory(row);
                        if (category == null) continue;
                        if (
                            typeof category !== "string" &&
                            typeof category !== "boolean" &&
                            !Number.isFinite(category)
                        )
                            throw new Error(
                                "Invalid categoricalCoverage category."
                            );
                        const next = readChrom?.(row);
                        const from = readStart(row);
                        const to = readEnd(row);
                        if (
                            (chrom && typeof next !== "string") ||
                            !Number.isFinite(from) ||
                            !Number.isFinite(to) ||
                            from >= to
                        )
                            throw new Error(
                                "categoricalCoverage requires valid half-open intervals."
                            );
                        if (next !== chromosome) {
                            if (seen.has(next))
                                throw new Error(
                                    "categoricalCoverage requires contiguous chromosomes."
                                );
                            seen.add(next);
                            advance(Infinity);
                            chromosome = next;
                            position = -Infinity;
                        }
                        if (from < position)
                            throw new Error(
                                "categoricalCoverage requires start-sorted intervals."
                            );
                        advance(from);
                        // A new category enters in start order and stays invisible until commit.
                        let state = states.get(category);
                        if (!state) {
                            // Map canonicalizes negative zero when iterating keys.
                            state = {
                                category: category === 0 ? 0 : category,
                                count: 0,
                                delta: 0,
                                pending: false,
                            };
                            states.set(category, state);
                        }
                        addChange(state, 1);
                        ends.push(state, to);
                    }
                }
                advance(Infinity);
                for (const column of columns) markDenseColumn(column);
                return withOrdering(
                    {
                        ...facet,
                        blocks: [
                            {
                                length: columns[0].length,
                                columns: Object.fromEntries(
                                    names.map((name, i) => [name, columns[i]])
                                ),
                            },
                        ],
                    },
                    {
                        numericOrder,
                        contiguous: contiguousKeys && {
                            keys: contiguousKeys,
                            // Each chromosome and start identify one emitted span.
                            uniquePrefixLength: contiguousKeys.length - 1,
                            prefixContiguous: true,
                            ends: groupEnds && Uint32Array.from(groupEnds),
                        },
                    }
                );
            });
        },
    };
}

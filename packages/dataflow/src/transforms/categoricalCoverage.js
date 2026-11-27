import FlatQueue from "flatqueue";
import { physicalIndex, rowCount } from "../block.js";
import { bindSharedFields } from "../blockRows.js";
import { fieldPath, markDenseColumn } from "../fields.js";
import { UNIQUE_ID_KEY } from "../kernels/identifierAllocator.js";
import { withOrdering } from "../ordering.js";

/** @typedef {string | boolean | number} Category */

/** @param {Map<Category, number>} counts @param {Category} key @param {number} change */
function addCount(counts, key, change) {
    const count = (counts.get(key) ?? 0) + change;
    if (count) counts.set(key, count);
    else counts.delete(key);
}

/**
 * Sweep sorted half-open intervals, committing starts and ends at a coordinate
 * together so unchanged count vectors merge into one output span.
 * @param {import("./coverage.js").Coordinates & {category: string, as?: string[]}} spec
 * @returns {import("../graph.js").Operator}
 */
export function createCategoricalCoverage({
    start,
    end,
    chrom,
    category,
    asStart = start,
    asEnd = end,
    asChrom = chrom,
    as = ["category", "count", "total"],
}) {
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
        fieldPath(start),
        fieldPath(end),
        fieldPath(category),
        chrom ? fieldPath(chrom) : undefined,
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
        run(table) {
            return table.map((facet) => {
                /** @type {unknown[][]} */
                const columns = names.map(() => /** @type {unknown[]} */ ([]));
                /** @type {number[] | undefined} */
                const groupEnds = contiguousKeys ? [] : undefined;
                /** @type {Map<Category, number>} */
                const counts = new Map();
                /** @type {Map<Category, number>} */
                const changes = new Map();
                /** @type {FlatQueue<Category>} */
                const ends = new FlatQueue();
                const seen = new Set();
                let position = -Infinity;
                let spanStart = 0;
                let total = 0;
                /** @type {unknown} */
                let chromosome;

                /** @param {number} target */
                function advance(target) {
                    while (position < target) {
                        if (changes.size) {
                            for (const [category, count] of counts) {
                                columns[0].push(spanStart);
                                columns[1].push(position);
                                columns[2].push(category);
                                columns[3].push(count);
                                columns[4].push(total);
                                if (asChrom) columns[5].push(chromosome);
                            }
                            if (groupEnds && counts.size)
                                groupEnds.push(columns[0].length);
                            for (const [category, delta] of changes) {
                                addCount(counts, category, delta);
                                total += delta;
                            }
                            changes.clear();
                            spanStart = position;
                        }
                        position = Math.min(
                            target,
                            ends.peekValue() ?? Infinity
                        );
                        while (ends.peekValue() === position)
                            addCount(changes, ends.pop(), -1);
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
                        addCount(changes, category, 1);
                        ends.push(category, to);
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
                            ends: groupEnds && Uint32Array.from(groupEnds),
                        },
                    }
                );
            });
        },
    };
}

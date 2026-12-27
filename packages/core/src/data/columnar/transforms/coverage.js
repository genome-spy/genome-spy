import { physicalIndex, rowCount } from "../block.js";
import { bindSharedFields } from "../blockRows.js";
import { allocateDictionaryColumn } from "../dictionaryColumn.js";
import { closedSchema, fieldPath, markDenseColumn } from "../fields.js";
import CoverageSweep from "../kernels/coverageSweep.js";

/** @typedef {import("../table.js").Block} Block */
// TODO(GenomeSpy v2.0): Replace chrom/asChrom with groupby for both coverage
// transforms and carry the grouping fields into the output.
/** @typedef {{start: string, end: string, chrom?: string, asStart?: string, asEnd?: string, asChrom?: string}} Coordinates */

/** @param {Coordinates & {weight?: string, as?: string}} spec @param {import("../fields.js").LocateField} [locate] @returns {import("../operator.js").Operator} */
export function createCoverage(
    {
        start,
        end,
        chrom,
        weight,
        as = "coverage",
        asStart = start,
        asEnd = end,
        asChrom = chrom,
    },
    locate = fieldPath
) {
    const paths = [
        locate(start, "start"),
        locate(end, "end"),
        chrom ? locate(chrom, "chrom") : undefined,
        weight ? locate(weight, "weight") : undefined,
    ];
    const bind = bindSharedFields(paths);

    /**
     * @param {readonly Block[]} blocks
     * @returns {Block}
     */
    function cover(blocks) {
        const seen = new Set();
        /** @type {number[]} */
        const starts = [];
        /** @type {number[]} */
        const ends = [];
        /** @type {number[]} */
        const depths = [];
        /** @type {unknown[]} */
        const chromosomes = [];
        /** @type {unknown} */
        let chromosome;
        let groupStart = 0;

        const sweep = new CoverageSweep((left, right, depth) => {
            if (depth === 0) return;
            const last = ends.length - 1;
            if (
                last >= groupStart &&
                ends[last] === left &&
                depths[last] === depth
            ) {
                ends[last] = right;
            } else {
                starts.push(left);
                ends.push(right);
                depths.push(depth);
            }
        });

        function finishGroup() {
            sweep.flush();
            // The first group stays compact until a second chromosome is seen.
            if (asChrom && (seen.size > 1 || typeof chromosome !== "string")) {
                while (chromosomes.length < starts.length)
                    chromosomes.push(chromosome);
            }
            groupStart = starts.length;
        }

        for (const block of blocks) {
            const [readStart, readEnd, readChrom, readWeight] = bind(block);
            for (let i = 0, count = rowCount(block); i < count; i++) {
                const row = physicalIndex(block, i);
                const next = readChrom?.(row);
                if (readChrom && (next !== chromosome || !seen.size)) {
                    if (seen.has(next))
                        throw new Error(
                            "coverage requires contiguous chromosomes."
                        );
                    seen.add(next);
                    finishGroup();
                    chromosome = next;
                }
                sweep.add(
                    readStart(row),
                    readEnd(row),
                    readWeight ? readWeight(row) : 1
                );
            }
        }
        finishGroup();

        const labels =
            seen.size === 1 && typeof chromosome === "string"
                ? allocateDictionaryColumn(starts.length, [chromosome])
                : chromosomes;
        const columns = {
            [asStart]: starts,
            [asEnd]: ends,
            [as]: depths,
            ...(asChrom ? { [asChrom]: labels } : {}),
        };
        for (const column of Object.values(columns)) markDenseColumn(column);

        return { length: starts.length, columns };
    }

    return {
        name: "coverage",
        inputFields: () =>
            new Set(paths.filter((p) => p !== undefined).map((p) => p[0])),
        ...closedSchema([asStart, asEnd, as, ...(asChrom ? [asChrom] : [])]),
        run(table) {
            return table.map((facet) => ({
                ...facet,
                blocks: [cover(facet.blocks)],
            }));
        },
    };
}

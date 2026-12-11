import { physicalIndex, rowCount } from "../block.js";
import { bindSharedFields, iterateFilePartitions } from "../blockRows.js";
import { fieldPath, markDenseColumn } from "../fields.js";
import CoverageSweep from "../kernels/coverageSweep.js";

/** @typedef {import("../block.js").Block} Block */
// TODO(GenomeSpy v2.0): Replace chrom/asChrom with groupby for both coverage
// transforms and carry the grouping fields into the output. Define how file
// boundaries delimit sweeps within facets.
/** @typedef {{start: string, end: string, chrom?: string, asStart?: string, asEnd?: string, asChrom?: string}} Coordinates */

/** @param {Coordinates & {weight?: string, as?: string}} spec @param {import("../fields.js").LocateField} [locate] @returns {import("../graph.js").Operator} */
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
    const bind = bindSharedFields([
        locate(start, "start"),
        locate(end, "end"),
        chrom ? locate(chrom, "chrom") : undefined,
        weight ? locate(weight, "weight") : undefined,
    ]);

    /**
     * @param {{file: unknown, blocks: readonly Block[]}} partition
     * @returns {Block}
     */
    function coverPartition({ file, blocks }) {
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
        /** @type {[number, number, number] | undefined} */
        let span;

        function publish() {
            starts.push(span[0]);
            ends.push(span[1]);
            depths.push(span[2]);
            if (asChrom) chromosomes.push(chromosome);
        }

        const sweep = new CoverageSweep((left, right, depth) => {
            if (span?.[2] === depth) span[1] = right;
            else {
                if (span && span[2] !== 0) publish();
                span = [left, right, depth];
            }
        });
        function flush() {
            sweep.flush();
            if (span) publish();
            span = undefined;
        }

        for (const block of blocks) {
            const [readStart, readEnd, readChrom, readWeight] = bind(block);
            for (let i = 0, count = rowCount(block); i < count; i++) {
                const row = physicalIndex(block, i);
                const nextChromosome = readChrom?.(row);
                if (nextChromosome !== chromosome) flush();
                chromosome = nextChromosome;
                sweep.add(
                    readStart(row),
                    readEnd(row),
                    readWeight ? readWeight(row) : 1
                );
            }
        }
        flush();

        const columns = {
            [asStart]: starts,
            [asEnd]: ends,
            [as]: depths,
            ...(asChrom ? { [asChrom]: chromosomes } : {}),
        };
        for (const column of Object.values(columns)) markDenseColumn(column);

        return { file, length: starts.length, columns };
    }

    return {
        name: "coverage",
        run(table) {
            return table.map((facet) => ({
                ...facet,
                blocks: Array.from(
                    iterateFilePartitions(facet),
                    coverPartition
                ),
            }));
        },
    };
}

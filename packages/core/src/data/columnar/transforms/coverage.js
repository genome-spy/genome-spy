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
        let chromosomes = [];
        /** @type {string | undefined} */
        let singleChromosome;
        /** @type {unknown} */
        let chromosome;
        /** @type {[number, number, number] | undefined} */
        let span;

        function publish() {
            if (!span || span[2] === 0) return;

            // Defer storing repeated labels until a second chromosome emits a span.
            if (asChrom) {
                if (!starts.length && typeof chromosome === "string") {
                    singleChromosome = chromosome;
                } else if (
                    singleChromosome !== undefined &&
                    chromosome !== singleChromosome
                ) {
                    chromosomes = new Array(starts.length).fill(
                        singleChromosome
                    );
                    singleChromosome = undefined;
                }
                if (singleChromosome === undefined)
                    chromosomes.push(chromosome);
            }
            starts.push(span[0]);
            ends.push(span[1]);
            depths.push(span[2]);
        }

        const sweep = new CoverageSweep((left, right, depth) => {
            if (span?.[2] === depth) span[1] = right;
            else {
                publish();
                span = [left, right, depth];
            }
        });
        function flush() {
            sweep.flush();
            publish();
            span = undefined;
        }

        for (const block of blocks) {
            const [readStart, readEnd, readChrom, readWeight] = bind(block);
            for (let i = 0, count = rowCount(block); i < count; i++) {
                const row = physicalIndex(block, i);
                const nextChromosome = readChrom?.(row);
                if (
                    readChrom &&
                    (nextChromosome !== chromosome || !seen.size)
                ) {
                    if (seen.has(nextChromosome))
                        throw new Error(
                            "coverage requires contiguous chromosomes."
                        );
                    seen.add(nextChromosome);
                    flush();
                    chromosome = nextChromosome;
                }
                sweep.add(
                    readStart(row),
                    readEnd(row),
                    readWeight ? readWeight(row) : 1
                );
            }
        }
        flush();

        const labels =
            singleChromosome === undefined
                ? chromosomes
                : allocateDictionaryColumn(starts.length, [singleChromosome]);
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

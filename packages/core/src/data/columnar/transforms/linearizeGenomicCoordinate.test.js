import { expect, test } from "vitest";
import { packRows } from "../fromRows.js";
import { createLinearizeGenomicCoordinate } from "./linearizeGenomicCoordinate.js";

test.each([3.5, -1, 2 ** 32, NaN])(
    "preserves %s by widening only the affected coordinate column",
    (end) => {
        const linearize = createLinearizeGenomicCoordinate({
            chrom: "chrom",
            pos: ["start", "end"],
            as: ["linearStart", "linearEnd"],
            offset: [1, 0],
        });
        const input = packRows([
            { chrom: "chr1", start: 1, end: 10 },
            { chrom: "chr1", start: 2, end },
            { chrom: "chr2", start: 3, end: 1 },
        ]);
        const assembly = {
            totalSize: 20,
            chromosomeOffsets: new Map([
                ["chr1", 0],
                ["chr2", 10],
            ]),
        };

        const [facet] = linearize.run(
            [{ key: null, blocks: [input] }],
            { assembly },
            {}
        );

        expect(facet.blocks[0].columns.linearStart).toEqual(
            Uint32Array.of(0, 1, 12)
        );
        expect(facet.blocks[0].columns.linearEnd).toEqual(
            Float64Array.of(10, end, 11)
        );
    }
);

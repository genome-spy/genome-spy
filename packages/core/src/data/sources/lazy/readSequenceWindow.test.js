import { expect, test } from "vitest";
import Genome from "../../../genome/genome.js";
import readSequenceWindow from "./readSequenceWindow.js";

test("skips missing sequences while retaining the covered window and chromosome offsets", async () => {
    const genome = new Genome({
        name: "test",
        contigs: ["A", "B", "C"].map((name) => ({ name, size: 4 })),
    });
    const sequences = new Map([
        ["A", "GTAC"],
        ["C", "TTGA"],
    ]);
    const result = await readSequenceWindow(
        genome,
        [2, 12],
        async (chrom, start, end) => sequences.get(chrom)?.slice(start, end)
    );

    expect(result).toEqual({
        interval: [2, 12],
        data: [
            [
                { chrom: "A", start: 2, sequence: "AC" },
                { chrom: "C", start: 0, sequence: "TTGA" },
            ],
        ],
    });
});

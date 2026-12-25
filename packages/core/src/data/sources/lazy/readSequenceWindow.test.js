import { expect, test } from "vitest";
import readSequenceWindow from "./readSequenceWindow.js";

test("skips missing sequences while retaining the covered window and chromosome offsets", async () => {
    const intervals = ["A", "B", "C"].map((chrom, i) => ({
        chrom,
        startPos: i === 0 ? 2 : 0,
        endPos: 4,
    }));
    const genome = { continuousToDiscreteChromosomeIntervals: () => intervals };
    const result = await readSequenceWindow(
        /** @type {any} */ (genome),
        [2, 12],
        async (chrom) =>
            chrom === "B" ? undefined : chrom === "A" ? "AC" : "TTGA"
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

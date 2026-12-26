// @vitest-environment jsdom
import "@genome-spy/core/data/sources/lazy/registerCoreLazySources.js";
import { createHeadlessEngine } from "@genome-spy/core/genomeSpy/headlessBootstrap.js";
import { expect, test } from "vitest";
import example from "../../../examples/docs/tracks/sequence.js";

test("shared chunks preserve case and translate complete codons in chromosome-local lanes", async () => {
    // Replace the single FASTA reader in the published spec with chunks
    // either side of a chromosome boundary. The first starts in frame 2.
    const spec = JSON.parse(JSON.stringify(example));
    spec.data = {
        values: [
            { chrom: "chr1", start: 248956418, sequence: "aTgA" },
            { chrom: "chr2", start: 0, sequence: "CA" },
            { chrom: "chr2", start: 2, sequence: "TN" },
            // A gap separates this partial codon from the preceding bases.
            { chrom: "chr2", start: 10, sequence: "AC" },
        ],
    };
    const { view } = await createHeadlessEngine(spec);
    try {
        const units = view.getDescendants();
        const bases = units.find((unit) => unit.name === "baseLabels");
        expect(
            Array.from(
                bases.getDataReadout().getData(),
                (row) => row.base
            ).join("")
        ).toBe("aTgACATNAC");

        // TGA is a stop, CAT reads ATG on the reverse strand, and the
        // ambiguous triplet survives the lookup in both directions.
        const labels = units.find((unit) => unit.name === "aminoAcids");
        const readings = Array.from(
            labels.getDataReadout().getData(),
            (row) => [row.pos, row.lane, row.aminoAcid]
        );
        expect(readings).toEqual([
            [248956418, "forward 2", "M"],
            [248956418, "reverse 2", "H"],
            [248956419, "forward 0", "*"],
            [248956419, "reverse 0", "S"],
            [0, "forward 0", "H"],
            [0, "reverse 0", "M"],
            [1, "forward 1", "?"],
            [1, "reverse 1", "?"],
        ]);
    } finally {
        view.disposeSubtree();
    }
});

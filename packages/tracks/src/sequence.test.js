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
            { chrom: "chr2", start: 0, sequence: "CATN" },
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
        ).toBe("aTgACATN");

        // TGA is a stop, CAT reads ATG on the reverse strand, and the
        // ambiguous triplet survives the lookup in both directions.
        const labels = units.filter((unit) => unit.name === "aminoAcids");
        expect(
            labels.flatMap((unit) => {
                const field = unit.getEncoding().text.field;
                return Array.from(unit.getDataReadout().getData(), (row) => [
                    row.lane,
                    row[field],
                ]);
            })
        ).toEqual([
            ["forward 2", "M"],
            ["forward 0", "*"],
            ["forward 0", "H"],
            ["forward 1", "?"],
            ["reverse 2", "H"],
            ["reverse 0", "S"],
            ["reverse 0", "M"],
            ["reverse 1", "?"],
        ]);
    } finally {
        view.disposeSubtree();
    }
});

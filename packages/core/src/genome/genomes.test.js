import { expect, test } from "vitest";
import { getContigs } from "./genomes.js";

test("getContigs", () => {
    expect(getContigs("mm10")[0]).toEqual({ name: "chr1", size: 195471971 });
    expect(getContigs("mm10")[5]).toEqual({ name: "chr6", size: 149736546 });
    expect(getContigs("hg38")[19]).toEqual({ name: "chr20", size: 64444167 });
});

test.each([
    { assembly: "hs1", autosomes: 22, chrYSize: 62_460_029 },
    { assembly: "mm39", autosomes: 19, chrYSize: 91_455_967 },
])(
    "$assembly provides the main chromosomes in genome order",
    ({ assembly, autosomes, chrYSize }) => {
        const contigs = getContigs(assembly);

        expect(contigs.map(({ name }) => name)).toEqual([
            ...Array.from(
                { length: autosomes },
                (_, index) => `chr${index + 1}`
            ),
            "chrX",
            "chrY",
            "chrM",
        ]);
        expect(contigs[autosomes + 1].size).toBe(chrYSize);
    }
);

import { expect, test } from "vitest";
import {
    extractTabixTsvColumns,
    extractTabixTsvColumnsFromFirstLine,
    parseTabixTsvLines,
} from "./tabixTsv.js";

test("extractTabixTsvColumns reads a commented tabix header", () => {
    // The tabix header often contains metadata lines before the column line.
    const header = [
        "##fileformat=tabix-tsv",
        "##source=genome-spy",
        "#chrom\tstart\tend\tvalue",
    ].join("\n");

    expect(extractTabixTsvColumns(header)).toEqual([
        "chrom",
        "start",
        "end",
        "value",
    ]);
});

test("extractTabixTsvColumnsFromFirstLine reads an unprefixed tabix header", () => {
    const header = [
        "##fileformat=tabix-tsv",
        "##source=genome-spy",
        "chrom\tstart\tend\tvalue",
        "chr1\t10\t20\tfoo",
    ].join("\n");

    expect(extractTabixTsvColumnsFromFirstLine(header)).toEqual([
        "chrom",
        "start",
        "end",
        "value",
    ]);
});

test("parseTabixTsvLines keeps distinct numeric names while inferring other fields", () => {
    expect(
        parseTabixTsvLines(
            ["01\t10\t0.817", "1\t20\t0.823"],
            ["chromosome", "position", "score"]
        )
    ).toEqual([
        { chromosome: "01", position: 10, score: 0.817 },
        { chromosome: "1", position: 20, score: 0.823 },
    ]);
});

test("parseTabixTsvLines honors explicit parse mappings", () => {
    expect(
        parseTabixTsvLines(["01\t10\t3.5"], ["chrom", "start", "score"], {
            chrom: "number",
            score: "number",
        })
    ).toEqual([
        {
            chrom: "01",
            start: "10",
            score: 3.5,
        },
    ]);
});

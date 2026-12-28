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

test("keeps literal chromosome names while inferring numeric columns", () => {
    const { columns } = parseTabixTsvLines(
        ["01\t10\t0.817", "1\t20\t0.823"],
        ["chromosome", "position", "score"]
    );
    expect(columns.chromosome).toEqual(["01", "1"]);
    expect(columns.position).toEqual(Int32Array.of(10, 20));
    expect(columns.score).toEqual(Float64Array.of(0.817, 0.823));
});

test("explicit parse mappings leave chromosome names and unlisted fields alone", () => {
    const { columns } = parseTabixTsvLines(
        ["01\t10\t3.5"],
        ["chrom", "start", "score"],
        {
            chrom: "number",
            score: "number",
        }
    );
    expect(columns.chrom).toEqual(["01"]);
    expect(columns.start).toEqual(["10"]);
    expect(columns.score).toEqual(Float64Array.of(3.5));
});

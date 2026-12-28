import { expect, test } from "vitest";
import {
    captureSource,
    readoutForSource,
} from "../columnar/tests/sourceFixtures.js";
import InlineSource from "./inlineSource.js";
import "../formats/bed.js";
import "../formats/vcf.js";

/** @param {import("../../spec/data.js").InlineData} params */
async function collectSource(params) {
    const source = new InlineSource(params, undefined);
    const collector = readoutForSource(source);
    await source.load();
    return [...collector.getData()];
}

test("InlineSource propagates objects and wraps scalars", async () => {
    const rows = [{ x: 1 }, { x: 2 }];
    expect(await collectSource({ values: rows[0] })).toEqual([rows[0]]);
    expect(await collectSource({ values: rows })).toEqual(rows);
    expect(await collectSource({ values: [1, 2] })).toEqual([
        { data: 1 },
        { data: 2 },
    ]);
});

test("inline DSV publishes typed columns and can switch to dynamic rows", async () => {
    const source = new InlineSource(
        {
            values: "001|4\n002|5",
            format: {
                type: "dsv",
                delimiter: "|",
                columns: ["id", "value"],
                parse: { value: "number" },
            },
        },
        undefined
    );
    const publications = captureSource(source);
    const loading = source.load();
    expect(publications.at(-1)).toMatchObject({
        status: "ready",
        files: [
            {
                block: {
                    columns: { id: ["001", "002"], value: Int32Array.of(4, 5) },
                },
            },
        ],
    });
    await loading;
    source.updateDynamicData([{ id: "003", value: 6 }]);
    expect(publications.at(-1)).toMatchObject({
        status: "ready",
        files: [{ chunks: [[{ id: "003", value: 6 }]] }],
    });
});

test("InlineSource infers numbers from CSV", async () => {
    const rows = await collectSource({
        values: "a\n1\n2",
        format: { type: "csv" },
    });
    expect(rows).toEqual([{ a: 1 }, { a: 2 }]);
});

test("InlineSource accepts explicit columns for headerless CSV", async () => {
    const rows = await collectSource({
        values: "1,2\n3,4",
        format: { type: "csv", columns: ["a", "b"] },
    });
    expect(rows).toEqual([
        { a: 1, b: 2 },
        { a: 3, b: 4 },
    ]);
});

test("InlineSource requires a format for text", () => {
    expect(() => new InlineSource({ values: "a\n1" }, undefined)).toThrow(
        /format type/
    );
});

const vcfHeader =
    "##fileformat=VCFv4.3\n#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\n";

test("inline BED and VCF publish decoded records", async () => {
    const bed = await collectSource({
        values: "chr1\t2\t8",
        format: { type: "bed" },
    });
    expect(bed).toMatchObject([{ chrom: "chr1", chromStart: 2, chromEnd: 8 }]);

    const vcf = await collectSource({
        values: vcfHeader + "chr2\t5\t.\tA\tG\t.\tPASS\t.",
        format: { type: "vcf" },
    });
    expect(vcf).toMatchObject([{ CHROM: "chr2", POS: 5 }]);
});

test("invalid inline VCF rejects the load before publishing rows", async () => {
    const source = new InlineSource(
        { values: vcfHeader + "chr1\t5", format: { type: "vcf" } },
        undefined
    );
    const publications = captureSource(source);
    await expect(source.load()).rejects.toThrow("Cannot parse VCF line 3");
    expect(publications.some((p) => p.status === "ready")).toBe(false);
});

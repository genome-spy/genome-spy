import { expect, test } from "vitest";
import { read } from "vega-loader";
import { materializeRow } from "../columnar/block.js";
import { readDelimitedColumns } from "./delimitedRead.js";

/** @type {[string, string, Parameters<typeof readDelimitedColumns>[1]][]} */
const fixtures = [
    [
        "inferred types, late text, short records, and quoted line endings",
        'chr,value,date,flag,label\r\n01,1,2021-03-05,true,"café,\r\n""A"""\r\n02,0.5,2021-03-06,false,\r\nX,2',
        { type: "csv", parse: "auto" },
    ],
    [
        "headerless TSV with declared numeric and unparsed fields",
        "001\t2147483648\n002\t4294967295",
        {
            type: "tsv",
            header: ["sample", "position"],
            parse: { position: "integer" },
        },
    ],
    [
        "inferred dates and Booleans",
        "date,flag\n2021-03-05,true\n2021-03-06,false",
        { type: "csv", parse: "auto" },
    ],
    [
        "a declared UTC date pattern",
        "001\t1\t20210103\n002\t\t20210104",
        {
            type: "tsv",
            header: ["sample", "score", "date"],
            parse: { score: "number", date: "utc:'%Y%m%d'" },
        },
    ],
    [
        "duplicate headers and an unparsed short record",
        "value\tvalue\traw\n1\t2\t0001\n3",
        { type: "tsv", parse: null },
    ],
    [
        "an explicit parse field absent from the header",
        "a\n1",
        { type: "csv", parse: { missing: "number" } },
    ],
    ["header only", "x,y\n", { type: "csv", parse: "auto" }],
    ["empty file", "", { type: "csv", parse: "auto" }],
];

test.each(fixtures)("matches Vega for %s", (_name, text, format) => {
    const block = readDelimitedColumns(text, format);
    expect(
        Array.from({ length: block.length }, (_, i) => materializeRow(block, i))
    ).toEqual(read(text, format));
});

test("chooses an exact numeric width for the whole column", () => {
    const text = [
        "signed,unsigned,overflow,wide,negativeZero,nullable,fraction",
        "-2147483648,0,-1,0,1,0,0",
        "2147483647,4294967295,4294967295,4294967296,-0,,0.5",
    ].join("\n");
    const format = /** @type {const} */ ({ type: "csv", parse: "auto" });
    const block = readDelimitedColumns(text, format);

    expect(block.columns.signed).toEqual(
        Int32Array.of(-2147483648, 2147483647)
    );
    expect(block.columns.unsigned).toEqual(Uint32Array.of(0, 4294967295));
    expect(block.columns.overflow).toEqual(Float64Array.of(-1, 4294967295));
    expect(block.columns.wide).toEqual(Float64Array.of(0, 4294967296));
    expect(block.columns.negativeZero).toEqual(Float64Array.of(1, -0));
    expect(block.columns.nullable).toEqual([0, null]);
    expect(block.columns.fraction).toEqual(Float64Array.of(0, 0.5));
    expect(materializeRow(block, 1)).toEqual(read(text, format)[1]);
});

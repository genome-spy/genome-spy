import { expect, test } from "vitest";
import { materializeRows } from "../columnar/block.js";
import { readDelimitedColumns } from "./delimitedRead.js";

/** @type {[string, string, Parameters<typeof readDelimitedColumns>[1],object[]][]} */
const fixtures = [
    [
        "inferred types, late text, short records, and quoted line endings",
        'chr,value,date,flag,label\r\n01,1,2021-03-05,true,"café,\r\n""A"""\r\n02,0.5,2021-03-06,false,\r\nX,2',
        { type: "csv", parse: "auto" },
        [
            {
                chr: "01",
                value: 1,
                date: "2021-03-05",
                flag: "true",
                label: 'café,\r\n"A"',
            },
            {
                chr: "02",
                value: 0.5,
                date: "2021-03-06",
                flag: "false",
                label: null,
            },
            { chr: "X", value: 2, date: null, flag: null, label: null },
        ],
    ],
    [
        "headerless TSV with declared numeric and unparsed fields",
        "001\t2147483648\n002\t4294967295",
        {
            type: "tsv",
            columns: ["sample", "position"],
            parse: { sample: null, position: "integer" },
        },
        [
            { sample: "001", position: 2147483648 },
            { sample: "002", position: 4294967295 },
        ],
    ],
    [
        "inferred dates and Booleans",
        "date,flag\n2021-03-05,true\n2021-03-06,false",
        { type: "csv", parse: "auto" },
        [
            { date: Date.UTC(2021, 2, 5), flag: true },
            { date: Date.UTC(2021, 2, 6), flag: false },
        ],
    ],
    [
        "a declared UTC date pattern",
        "001\t1\t20210103\n002\t\t20210104",
        {
            type: "tsv",
            columns: ["sample", "score", "date"],
            parse: { score: "number", date: "utc:'%Y%m%d'" },
        },
        [
            { sample: "001", score: 1, date: new Date(Date.UTC(2021, 0, 3)) },
            {
                sample: "002",
                score: null,
                date: new Date(Date.UTC(2021, 0, 4)),
            },
        ],
    ],
    [
        "duplicate headers and an unparsed short record",
        "value\tvalue\traw\n1\t2\t0001\n3",
        { type: "tsv", parse: null },
        [
            { value: "2", raw: "0001" },
            { value: "", raw: "" },
        ],
    ],
    [
        "an explicit parse field absent from the header",
        "a\n1",
        { type: "csv", parse: { missing: "number", ignored: null } },
        [{ a: "1", missing: null }],
    ],
    ["header only", "x,y\n", { type: "csv", parse: "auto" }, []],
    ["empty file", "", { type: "csv", parse: "auto" }, []],
];

test.each(fixtures)("parses %s", (_name, text, format, expected) => {
    expect(
        Array.from(materializeRows([readDelimitedColumns(text, format)]))
    ).toStrictEqual(expected);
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
});

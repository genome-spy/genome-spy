import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { dsvFormat } from "d3-dsv";
import { readDelimitedColumns } from "../../../packages/core/src/data/formats/delimitedRead.js";
import { createWasmDelimitedReader } from "./scanner.mjs";

const binaryPath =
    process.env.GENOMESPY_DSV_WASM ?? "tmp/wasm-dsv/scanner.wasm";
const reader = await createWasmDelimitedReader(await readFile(binaryPath));
const encode = new TextEncoder();
const decode = new TextDecoder();
const csv = /** @type {const} */ ({ type: "csv", parse: "auto" });

test("matches D3 and Core conversion for rectangular files", () => {
    for (const [text, format] of [
        ["a,b\r\n1,4294967295\r\n-2,2147483648", csv],
        ['\ufeff"a",b\r\n"é, 👋\r\n""z""",9\r\n"b",', csv],
        ['"a",date\n"\ufeffx",2020-01-01\n"foo",2020-02-01', csv],
        ["a,a\n1,2\n3,4\n", csv],
        ["a\tb\tc\r-0\t01\ttrue\r3\tX\tfalse", { type: "tsv", parse: "auto" }],
        ["a,b\n1,\n2,", csv],
        ["a,b", csv],
    ]) {
        const bytes = encode.encode(text);
        const actual = reader.tryRead(bytes, format);
        assert.ok(actual, "Wasm declined a supported file");
        assert.deepEqual(
            actual,
            readDelimitedColumns(decode.decode(bytes), format)
        );
    }

    const cases = [
        "",
        "α",
        'say "yes"',
        "\n",
        "\r\n",
        "a,b",
        '"',
        " \t",
        "  ",
        "0",
        "1e5",
    ];
    const dsv = dsvFormat(",");
    for (const ending of ["\n", "\r\n", "\r"]) {
        for (const left of cases) {
            for (const right of cases) {
                const text = dsv
                    .formatRows([
                        ["left", "right"],
                        [left, right],
                        [right, left],
                    ])
                    .replaceAll("\n", ending);
                const bytes = encode.encode(text);
                assert.deepEqual(
                    reader.tryRead(bytes, csv),
                    readDelimitedColumns(text, csv)
                );
            }
        }
    }
});

test("uses D3 for unusual records and explicit header or date patterns", () => {
    for (const [text, format] of [
        ["", csv],
        ["a,b\n1\n2,3", csv],
        ['a,b\n"open,2', csv],
        ["a,b\nhello\0world,2", csv],
        [
            "0123,4\n0124,5",
            {
                type: "csv",
                header: ["id", "value"],
                parse: { value: "number" },
            },
        ],
        ["date\n20200301", { type: "csv", parse: { date: "utc:%Y%m%d" } }],
    ]) {
        const bytes = encode.encode(text);
        assert.equal(reader.tryRead(bytes, format), undefined);
        assert.deepEqual(
            reader.read(bytes, format),
            readDelimitedColumns(text, format)
        );
    }
});

test("published columns survive later reads and memory growth", () => {
    const initial = reader.tryRead(
        encode.encode("sequence,value\né,1\nß,2"),
        csv
    );
    assert.ok(initial);
    const longText = "x".repeat(400000);
    const expanded = reader.tryRead(
        encode.encode("sequence,value\n" + longText + ",3"),
        csv
    );
    assert.ok(expanded);
    assert.equal(expanded.columns.sequence[0], longText);
    assert.deepEqual(
        initial,
        readDelimitedColumns("sequence,value\né,1\nß,2", csv)
    );
});

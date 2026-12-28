import { expect, test } from "vitest";
import { materializeRows } from "../columnar/block.js";
import { packSourceFile } from "../sources/sourcePublication.js";
import "./arrow.js";
import "./parquet.js";
import { parquetExpectedRows, parquetFixture } from "./parquet.test.fixture.js";
import { readBinaryData } from "./readBinary.js";

test("loads in-memory Parquet as column blocks from an offset byte view", async () => {
    const bytes = new Uint8Array(parquetFixture.byteLength + 16);
    bytes.set(parquetFixture, 8);
    const input = new DataView(bytes.buffer, 8, parquetFixture.byteLength);

    const { files } = await readBinaryData(input, { type: "parquet" });

    bytes.fill(0);
    expect(Array.from(materializeRows(files.map(packSourceFile)))).toEqual(
        parquetExpectedRows
    );
});

test("rejects unsupported binary formats", async () => {
    await expect(
        readBinaryData(new ArrayBuffer(0), /** @type {any} */ ({ type: "csv" }))
    ).rejects.toThrow("Unsupported binary data format: csv");
});

test("rejects non-buffer inputs", async () => {
    await expect(
        readBinaryData(/** @type {any} */ ("not binary"), { type: "arrow" })
    ).rejects.toThrow("ArrayBuffer or ArrayBufferView");
});

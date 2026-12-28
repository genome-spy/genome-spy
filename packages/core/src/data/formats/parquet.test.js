import { expect, test } from "vitest";
import parquet from "./parquet.js";
import {
    emptyParquetFixture,
    parquetExpectedRows,
    parquetFixture,
} from "./parquet.test.fixture.js";

test("parses an in-memory Parquet file", async () => {
    expect(await parquet(parquetFixture)).toEqual(parquetExpectedRows);
});

test("preserves field names when a Parquet file has no rows", async () => {
    /** @type {import("../../types/flowBatch.js").FileBatch} */
    const file = { type: "file" };
    expect(await parquet(emptyParquetFixture, { file })).toEqual([]);
    expect(file.fieldNames).toEqual(["pos"]);
});

test("reads only the addressed bytes of an offset view", async () => {
    const padding = 11;
    const padded = new Uint8Array(
        padding + parquetFixture.byteLength + padding
    );
    padded.set(parquetFixture, padding);

    expect(
        await parquet(
            new Uint8Array(padded.buffer, padding, parquetFixture.byteLength)
        )
    ).toEqual(parquetExpectedRows);
});

import { expect, test } from "vitest";
import "./arrow.js";
import { readBinaryData } from "./readBinary.js";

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

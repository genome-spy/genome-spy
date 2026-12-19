import { expect, test } from "vitest";

test("the worker entry rejects a host import before installing handlers", async () => {
    const { onmessage, onmessageerror } = globalThis;
    await expect(import("./worker.js")).rejects.toThrow("dedicated worker");
    expect(globalThis.onmessage).toBe(onmessage);
    expect(globalThis.onmessageerror).toBe(onmessageerror);
});

import { expect, test, vi } from "vitest";
import { dictionaryColumn } from "../data/columnar/dictionaryColumn.js";
import { createAccessor } from "../encoder/accessor.js";
import createIndexer from "../utils/indexer.js";
import { bindDictionaryIds } from "./dictionaryIds.js";

test("keeps explicit scale IDs and only interns levels used by drawn rows", () => {
    const accessor = createAccessor(
        "color",
        { field: "sample", type: "nominal" },
        {
            createExpression: vi.fn(),
        }
    );
    const indexer = createIndexer();
    indexer.addAll(["c"]);
    const read = bindDictionaryIds(
        {
            length: 3,
            columns: {
                sample: dictionaryColumn(Uint8Array.of(0, 2, 3), [
                    "a",
                    "unused",
                    "c",
                    "a",
                ]),
            },
        },
        accessor,
        indexer
    );
    expect([read(1), read(2), read(0)]).toEqual([0, 1, 1]);
    const next = bindDictionaryIds(
        {
            length: 3,
            columns: {
                sample: dictionaryColumn(Uint8Array.of(1, 2, 0), [
                    "a",
                    "b",
                    "c",
                ]),
            },
        },
        accessor,
        indexer
    );
    expect([next(0), next(1), next(2)]).toEqual([2, 0, 1]);
    expect(indexer.domain()).toEqual(["c", "a", "b"]);
});

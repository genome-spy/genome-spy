import { expect, test } from "vitest";
import {
    bindDictionaryField,
    dictionaryBudget,
    encodeStringColumn,
    usedDictionaryValues,
} from "./dictionaryColumn.js";

test("encodes strings and present nulls without changing logical values", () => {
    const values = Array.from(
        { length: 720 },
        (_, i) => ["b", "", null, "a"][i % 4]
    );
    const column = encodeStringColumn(values, dictionaryBudget());
    expect(column.dictionary).toEqual(["b", "", null, "a"]);
    const read = bindDictionaryField(column);
    expect(values.map((_, i) => read(i))).toEqual(values);
    expect(usedDictionaryValues(column)).toEqual(["b", "", null, "a"]);
    expect(usedDictionaryValues(column, Uint32Array.of(3, 0, 3))).toEqual([
        "a",
        "b",
    ]);
});

test("keeps sparse and high-cardinality input ordinary", () => {
    const sparse = new Array(720).fill("x");
    delete sparse[600];
    const unique = Array.from({ length: 720 }, (_, i) => `id-${i}`);
    expect(encodeStringColumn(sparse, dictionaryBudget())).toBeUndefined();
    expect(encodeStringColumn(unique, dictionaryBudget())).toBeUndefined();
});

test("shares a scan budget across the columns of a publication", () => {
    const values = new Array(256).fill("x");
    const budget = { remaining: 300 };
    expect(encodeStringColumn(values, budget)).toBeDefined();
    expect(encodeStringColumn(values, budget)).toBeUndefined();
});

test("charges only the inspected prefix when rejecting mostly unique labels", () => {
    const unique = Array.from({ length: 256 }, (_, i) => `id-${i}`);
    const budget = { remaining: 300 };
    expect(encodeStringColumn(unique, budget)).toBeUndefined();
    expect(encodeStringColumn(new Array(256).fill("x"), budget)).toBeDefined();
});

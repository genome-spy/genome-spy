import { expect, test } from "vitest";
import { readoutForSource } from "../columnar/tests/sourceFixtures.js";
import InlineSource from "./inlineSource.js";

/**
 * @param {InlineSource} source
 */
async function collectSource(source) {
    const collector = readoutForSource(source);

    await source.load();

    return [...collector.getData()];
}

test("InlineSource propagates an object", async () => {
    expect(
        await collectSource(new InlineSource({ values: { x: 1 } }, undefined))
    ).toEqual([{ x: 1 }]);
});

test("InlineSource propagates an array of objects", async () => {
    expect(
        await collectSource(
            new InlineSource({ values: [{ x: 1 }, { x: 2 }] }, undefined)
        )
    ).toEqual([{ x: 1 }, { x: 2 }]);
});

test("InlineSource wraps scalars to objects", async () => {
    expect(
        await collectSource(new InlineSource({ values: [1, 2] }, undefined))
    ).toEqual([{ data: 1 }, { data: 2 }]);
});

test("InlineSource parses a string", async () => {
    expect(
        await collectSource(
            new InlineSource(
                {
                    values: "a\n1\n2\n3",
                    format: {
                        type: "csv",
                    },
                },
                undefined
            )
        )
    ).toEqual([{ a: 1 }, { a: 2 }, { a: 3 }]);
});

test("InlineSource accepts explicit columns for headerless CSV", async () => {
    expect(
        await collectSource(
            new InlineSource(
                {
                    values: "1,2\n3,4",
                    format: {
                        type: "csv",
                        columns: ["a", "b"],
                    },
                },
                undefined
            )
        )
    ).toEqual([
        { a: 1, b: 2 },
        { a: 3, b: 4 },
    ]);
});

test("InlineSource throws on a string and a missing format specifier", () => {
    expect(
        () =>
            new InlineSource(
                {
                    values: "a\n1\n2\n3",
                },
                undefined
            )
    ).toThrow();
});

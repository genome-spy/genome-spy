import { expect, test } from "vitest";
import {
    captureSource,
    readoutForSource,
} from "../columnar/tests/sourceFixtures.js";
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

test("inline DSV publishes typed columns and can switch to dynamic rows", () => {
    const source = new InlineSource(
        {
            values: "001|4\n002|5",
            format: {
                type: "dsv",
                delimiter: "|",
                columns: ["id", "value"],
                parse: { value: "number" },
            },
        },
        undefined
    );
    const publications = captureSource(source);
    source.loadSynchronously();
    expect(publications.at(-1)).toMatchObject({
        status: "ready",
        files: [
            {
                block: {
                    columns: { id: ["001", "002"], value: Int32Array.of(4, 5) },
                },
            },
        ],
    });
    source.updateDynamicData([{ id: "003", value: 6 }]);
    expect(publications.at(-1)).toMatchObject({
        status: "ready",
        files: [{ chunks: [[{ id: "003", value: 6 }]] }],
    });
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

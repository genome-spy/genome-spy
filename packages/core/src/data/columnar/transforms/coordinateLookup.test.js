import { expect, test } from "vitest";
import { locatedFieldPath } from "../fields.js";
import { packRows } from "../fromRows.js";
import { Graph } from "../graph.js";
import { readRows } from "../tests/fixtures.js";
import { createCoordinateLookup } from "./coordinateLookup.js";

test("waits for the target window before publishing clipped primary rows", () => {
    const graph = new Graph();
    const primary = graph.source("primary");
    const foreign = graph.source("foreign");
    const targetDomain = graph.parameter("targetDomain", [-1, 3]);
    const operator = createCoordinateLookup(
        { key: "pos", values: ["score"] },
        { coverageSide: "lookup", genomeSize: 2 }
    );
    const view = graph.collect(
        graph.transform(primary, operator, {
            sides: { lookup: foreign },
            parameters: { targetDomain },
        }),
        "result"
    );

    /** @param {number[]} loadedDomain @returns {import("../graph.js").SourceUpdate} */
    const side = (loadedDomain) => ({
        status: "ready",
        table: [
            {
                key: null,
                metadata: { loadedDomain },
                blocks: [packRows([{ pos: 0, score: 0.2 }])],
            },
        ],
    });
    graph.settle({
        sources: new Map([
            [
                primary,
                {
                    status: "ready",
                    table: [
                        {
                            key: null,
                            blocks: [
                                packRows([
                                    { pos: null },
                                    { pos: 0 },
                                    { pos: 1 },
                                    { pos: 3 },
                                ]),
                            ],
                        },
                    ],
                },
            ],
            [foreign, side([0, 1])],
        ]),
    });
    expect(graph.read(view).status).toBe("pending");

    graph.settle({ sources: new Map([[foreign, side([0, 2])]]) });
    const result = graph.read(view);
    if (result.status !== "ready")
        throw new Error("Expected covered viewport.");
    expect(readRows(result.snapshot.facets)).toEqual([
        { pos: 0, score: 0.2 },
        { pos: 1, score: null },
    ]);
});

test("lookup skips missing positions at a chromosome boundary", () => {
    const lookup = createCoordinateLookup({
        key: ["chrom", "pos"],
        values: ["score"],
    });
    const rows = [null, 0].map((pos) => ({ chrom: "chr2", pos }));
    const output = lookup.run(
        [{ key: null, blocks: [packRows(rows)] }],
        { loadedDomain: [10, 11], chromosomeOffsets: new Map([["chr2", 10]]) },
        {
            lookup: [
                { key: null, blocks: [packRows([{ ...rows[1], score: 42 }])] },
            ],
        }
    );
    expect(readRows(output)).toEqual([{ chrom: "chr2", pos: 0, score: 42 }]);
});

test("reports the authored field when a primary coordinate is missing", () => {
    const operator = createCoordinateLookup(
        { key: "pos", fields: "missing", values: ["score"] },
        {},
        (field, property) =>
            locatedFieldPath(field, {
                origin: "/transform/0",
                path: [property],
            })
    );
    expect(() =>
        operator.run(
            [{ key: null, blocks: [packRows([{ pos: 0 }])] }],
            { loadedDomain: [0, 1] },
            {}
        )
    ).toThrow(
        expect.objectContaining({
            message: expect.stringContaining('Invalid field "missing"'),
            specLocation: { origin: "/transform/0", path: ["fields"] },
        })
    );
});

test("requires a continuous field or chrom/pos fields", () => {
    expect(() =>
        createCoordinateLookup({
            key: ["chrom", "pos", "strand"],
            values: ["score"],
        })
    ).toThrow(/requires continuous or chrom\/pos fields/);
});

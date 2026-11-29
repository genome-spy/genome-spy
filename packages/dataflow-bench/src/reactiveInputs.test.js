import { expect, test, vi } from "vitest";
import {
    createAggregate,
    createCoordinateLookup,
    createCross,
    createLinearizeGenomicCoordinate,
    createCoverage,
    createFilter,
    createFormula,
    createIdentifier,
    createMergeFacets,
    createSample,
    createValues,
    Graph,
    packRows,
    structColumn,
} from "@genome-spy/dataflow";
import { createCategorySelection } from "../../core/src/selection/categorySelection.js";
import { makeSelectionTestExpression } from "../../core/src/selection/selection.js";
import { compileExpression } from "../../core/src/paramRuntime/expressionCompiler.js";
import { columnPipeline } from "./columnPipeline.js";
import { ready } from "./firstSlice.js";
import { rowsInput } from "./graphOutputs.js";

test("regrouped coverage uses facet membership, including members without rows", () => {
    const pipeline = columnPipeline(
        [
            createMergeFacets({ field: "start" }),
            createCoverage({ start: "start", end: "end" }),
            createFormula(
                { expr: "datum.coverage / sampleCount", as: "normalized" },
                compileExpression,
                { sampleCount: "sampleCount" }
            ),
        ],
        {
            groups: [
                { key: ["G1"], members: [["A"], ["B"]] },
                { key: ["G2"], members: [["C"]] },
            ],
        }
    );
    pipeline.submit([
        { key: ["A"], blocks: [packRows([{ start: 0, end: 2 }])] },
        { key: ["C"], blocks: [packRows([{ start: 0, end: 2 }])] },
    ]);
    expect(pipeline.read().map(({ normalized }) => normalized)).toEqual([
        0.5, 1,
    ]);
    pipeline.replay({
        groups: [{ key: ["merged"], members: [["A"], ["B"], ["C"]] }],
    });
    expect(pipeline.read().map(({ normalized }) => normalized)).toEqual([
        2 / 3,
    ]);
});

test("reports an unavailable facet expression value", () => {
    const pipeline = columnPipeline([
        createFormula(
            { expr: "sampleCount", as: "normalized" },
            compileExpression,
            { sampleCount: "sampleCount" }
        ),
    ]);
    pipeline.submit([{ key: [0], blocks: [packRows([{}])] }]);
    expect(() => pipeline.read()).toThrow(
        /Facet value "sampleCount" is unavailable/
    );
});

test("coordinate lookup distinguishes a pending viewport from ready clipped results", () => {
    const graph = new Graph();
    const primary = graph.source("points");
    const side = graph.source("coordinate annotations");
    const coverage = graph.parameter("coverage", [0, 4]);
    const target = graph.parameter("target", [0, 5]);
    const projected = graph.transform(
        primary,
        createCoordinateLookup({ key: "position", values: ["score"] }),
        {
            parameters: { loadedDomain: coverage, targetDomain: target },
            sides: { lookup: side },
        }
    );
    const result = graph.collect(projected, "covered points");
    graph.settle({
        sources: new Map([
            [primary, rowsInput([{ position: 2 }, { position: 8 }])],
            [side, rowsInput([{ position: 2, score: 3 }])],
        ]),
    });
    expect(graph.read(result).status).toBe("pending");
    const published = graph.settle({
        parameters: new Map([[coverage, [0, 6]]]),
    });
    const accepted = ready(published.collectors.get(result));
    expect(accepted.rowCount).toBe(1);
    expect(accepted.readRow(0)).toEqual({ position: 2, score: 3 });
});

test("selection expressions retain field mapping and empty-selection policy", () => {
    const selected = createCategorySelection("color", ["A"]);
    const predicate = makeSelectionTestExpression(
        {
            type: "filter",
            param: "selection",
            fields: { color: "group.name" },
            empty: false,
        },
        selected
    );
    const pipeline = columnPipeline(
        [createFilter({ expr: predicate }, compileExpression)],
        { selection: selected }
    );
    pipeline.submit([
        {
            key: null,
            blocks: [
                packRows([{ group: { name: "A" } }, { group: { name: "B" } }]),
            ],
        },
    ]);
    expect(pipeline.read()).toEqual([{ group: { name: "A" } }]);
    pipeline.replay({ selection: createCategorySelection("color") });
    expect(pipeline.read()).toEqual([]);
});

test.each(["scalar", "generated"])(
    "a scale helper replays on a scoped mapping revision in the %s evaluator",
    (mode) => {
        let pixels = 10;
        const pipeline = columnPipeline(
            [
                createFormula(
                    { expr: 'scale("x", datum.value)', as: "projected" },
                    (text) => {
                        const helpers = {};
                        const resolution = {
                            getScale: () => (/** @type {number} */ value) =>
                                value * pixels,
                            getMappingRef: () => ({}),
                        };
                        const expression = compileExpression(text, helpers, {
                            resolveScaleResolution: () => resolution,
                        });
                        /** @param {import("../../core/src/data/columnar/graph.js").Values} values */
                        function bindHelpers(values) {
                            return Object.create(
                                helpers,
                                Object.getOwnPropertyDescriptors(values)
                            );
                        }
                        return {
                            globals: expression.globals,
                            dependencies: ["mapping"],
                            createEvaluator(values) {
                                if (mode === "generated") {
                                    throw new Error(
                                        "Expected the compiled block loop."
                                    );
                                }
                                return expression.createEvaluator(
                                    bindHelpers(values)
                                );
                            },
                            createBlockEvaluator:
                                mode === "generated"
                                    ? (kind) => {
                                          const evaluate =
                                              expression.createBlockEvaluator(
                                                  kind
                                              );
                                          return (values, ...args) =>
                                              evaluate(
                                                  bindHelpers(values),
                                                  ...args
                                              );
                                      }
                                    : undefined,
                        };
                    }
                ),
            ],
            { mapping: 0 }
        );
        pipeline.submit([{ key: null, blocks: [packRows([{ value: 2 }])] }]);
        expect(pipeline.read()[0].projected).toBe(20);
        pixels = 30;
        pipeline.replay({ mapping: 1 });
        expect(pipeline.read()[0].projected).toBe(60);
    }
);

test("sample has distinct rows and identifier handles repeated physical positions", () => {
    const block = {
        ...packRows([{ name: "A" }, { name: "B" }, { name: "C" }]),
        selection: Uint32Array.of(0, 0, 1, 2),
    };
    const pipeline = columnPipeline([
        createIdentifier(),
        createSample({ size: 2 }, () => 0.4),
    ]);
    pipeline.submit([{ key: null, blocks: [block] }]);
    expect(new Set(pipeline.read().map((row) => row.__uniqueId)).size).toBe(2);
});

test("cross uses primary-major order and accepts an empty side revision", () => {
    const graph = new Graph();
    const primary = graph.source("primary");
    const secondary = graph.source("secondary");
    const relation = graph.transform(primary, createCross(), {
        sides: { cross: secondary },
    });
    const result = graph.collect(relation, "product");
    graph.settle({
        sources: new Map([
            [primary, rowsInput([{ x: 1 }, { x: 2 }])],
            [secondary, rowsInput([{ label: "a" }, { label: "b" }])],
        ]),
    });
    const product = ready(graph.read(result));
    expect(
        Array.from({ length: product.rowCount }, (_, i) => product.readRow(i))
    ).toEqual([
        { x: 1, label: "a" },
        { x: 1, label: "b" },
        { x: 2, label: "a" },
        { x: 2, label: "b" },
    ]);
    graph.settle({ sources: new Map([[secondary, rowsInput([])]]) });
    expect(ready(graph.read(result)).rowCount).toBe(0);
});

test("cross scores selected rows with repeated keys across side replacements", () => {
    const graph = new Graph();
    const primary = graph.source("selected rows");
    const secondary = graph.source("weights");
    const product = graph.transform(primary, createCross(), {
        sides: { cross: secondary },
    });
    const scored = graph.transform(
        product,
        createFormula(
            { expr: "datum.value * datum.weight", as: "score" },
            compileExpression
        )
    );
    const grouped = graph.transform(
        scored,
        createAggregate({
            groupby: ["group"],
            fields: ["score"],
            ops: ["sum"],
            as: ["total"],
        })
    );
    const productOutput = graph.collect(product, "product");
    const totals = graph.collect(grouped, "totals");
    const source = packRows(
        [
            { group: "A", value: 1 },
            { group: "B", value: 9 },
            { group: "A", value: 2 },
        ],
        "first"
    );
    const weights = {
        ...packRows([
            { weight: 4, offset: NaN },
            { weight: "excluded", offset: 1 },
            { weight: 5, offset: 0 },
        ]),
        selection: Uint32Array.of(0, 2),
    };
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
                                {
                                    ...source,
                                    selection: Uint32Array.of(2, 0, 0),
                                },
                            ],
                        },
                    ],
                },
            ],
            [
                secondary,
                {
                    status: "ready",
                    table: [{ key: null, blocks: [weights] }],
                },
            ],
        ]),
    });
    const firstProduct = ready(graph.read(productOutput));
    expect(firstProduct.facets[0].blocks[0].file).toBe("first");
    expect(firstProduct.facets[0].blocks[0].columns.weight).toBeInstanceOf(
        Float64Array
    );
    expect(firstProduct.readRow(1)).toEqual({
        group: "A",
        value: 2,
        weight: 5,
        offset: 0,
    });
    expect(ready(graph.read(totals)).readRow(0)).toEqual({
        group: "A",
        total: 36,
    });

    graph.settle({
        sources: new Map([
            [
                secondary,
                rowsInput([
                    { weight: 6, offset: NaN },
                    { weight: 7, offset: 0 },
                ]),
            ],
        ]),
    });
    const sameSize = ready(graph.read(productOutput)).facets[0].blocks[0];
    expect(sameSize.columns.value).toBe(
        firstProduct.facets[0].blocks[0].columns.value
    );
    expect(sameSize.columns.offset).toBe(
        firstProduct.facets[0].blocks[0].columns.offset
    );
    expect(ready(graph.read(totals)).readRow(0).total).toBe(52);

    graph.settle({
        sources: new Map([
            [
                secondary,
                rowsInput([
                    { weight: 6, offset: NaN },
                    { weight: 7, offset: -0 },
                ]),
            ],
        ]),
    });
    const signedZero = ready(graph.read(productOutput));
    expect(signedZero.readRow(1).offset).toBe(-0);
    expect(signedZero.facets[0].blocks[0].columns.weight).toBe(
        sameSize.columns.weight
    );
    expect(firstProduct.readRow(1).offset).toBe(0);

    graph.settle({
        sources: new Map([[secondary, rowsInput([{ weight: "7" }])]]),
    });
    expect(ready(graph.read(totals)).readRow(0)).toEqual({
        group: "A",
        total: 28,
    });
    const replacement = ready(graph.read(productOutput));
    expect(replacement.rowCount).toBe(3);
    expect(replacement.readRow(0).weight).toBe("7");
    expect(firstProduct.readRow(1).weight).toBe(5);
});

test("cross repeats sparse and structured primary cells in selected order", () => {
    const graph = new Graph();
    const primary = graph.source("primary");
    const secondary = graph.source("secondary");
    const relation = graph.transform(primary, createCross(), {
        sides: { cross: secondary },
    });
    const result = graph.collect(relation, "product");
    const packed = packRows(
        [{ label: undefined }, {}, { label: null }],
        "file"
    );
    const block = {
        ...packed,
        columns: {
            ...packed.columns,
            nested: structColumn(3, { value: Uint32Array.of(1, 2, 3) }),
        },
        selection: Uint32Array.of(2, 0, 1),
    };
    graph.settle({
        sources: new Map([
            [
                primary,
                { status: "ready", table: [{ key: null, blocks: [block] }] },
            ],
            [secondary, rowsInput([{ weight: 4 }, { weight: 5 }])],
        ]),
    });
    const output = ready(graph.read(result));
    expect(output.readRow(1)).toStrictEqual({
        label: null,
        nested: { value: 3 },
        weight: 5,
    });
    expect(output.readRow(2)).toStrictEqual({
        label: undefined,
        nested: { value: 1 },
        weight: 4,
    });
    expect(output.readRow(5)).toStrictEqual({
        nested: { value: 2 },
        weight: 5,
    });
});

test("linearization chooses coordinate storage from the current assembly", () => {
    const uint32Max = 2 ** 32 - 1;
    /** @param {number} totalSize */
    const assembly = (totalSize) => ({
        totalSize,
        contigs: new Map([
            ["contig", { continuousStart: totalSize - 10, size: 10 }],
        ]),
    });
    const pipeline = columnPipeline(
        [
            createLinearizeGenomicCoordinate({
                chrom: "chrom",
                pos: ["start", "end"],
                as: ["left", "right"],
                offset: 1,
            }),
        ],
        { assembly: assembly(uint32Max) }
    );
    pipeline.submit([
        {
            key: null,
            blocks: [packRows([{ chrom: "contig", start: "1", end: 11 }])],
        },
    ]);
    const before = pipeline.snapshot();
    expect(before.facets[0].blocks[0].columns.right).toEqual(
        Uint32Array.of(uint32Max)
    );
    expect(before.readRow(0)).toMatchObject({ left: uint32Max - 10 });

    pipeline.replay({ assembly: assembly(uint32Max + 1) });
    expect(pipeline.snapshot().facets[0].blocks[0].columns.right).toEqual(
        Float64Array.of(uint32Max + 1)
    );
    expect(before.readRow(0).right).toBe(uint32Max);
});

test("replacement data satisfies a queued debounce using the current parameter", () => {
    vi.useFakeTimers();
    const expr = "datum.value >= cutoff";
    const graph = new Graph();
    const source = graph.source("named rows");
    const cutoff = graph.parameter("cutoff", 1);
    const filtered = graph.transform(
        source,
        createFilter({ expr }, compileExpression),
        { parameters: { cutoff }, deferReplay: true }
    );
    const output = graph.collect(filtered, "output");
    try {
        const rows = [{ value: 1 }, { value: 3 }];
        graph.settle({ sources: new Map([[source, rowsInput(rows)]]) });
        const initial = graph.read(output);
        const replay = graph
            .settle({ parameters: new Map([[cutoff, 2]]) })
            .replays.get(filtered);
        expect(replay).toBeTypeOf("number");
        expect(graph.read(output)).toBe(initial);
        vi.advanceTimersByTime(10);
        const replacement = [{ value: 1 }, { value: 4 }];
        const update = graph.settle({
            sources: new Map([[source, rowsInput(replacement)]]),
        });
        expect(update.replays.get(filtered)).toBeNull();
        const snapshot = ready(graph.read(output));
        expect(snapshot.rowCount).toBe(1);
        expect(snapshot.readRow(0)).toEqual({ value: 4 });
        const accepted = graph.read(output);
        vi.advanceTimersByTime(25);
        graph.settle({ replayRequests: new Map([[filtered, replay]]) });
        expect(graph.read(output)).toBe(accepted);
    } finally {
        vi.useRealTimers();
    }
});

test("admits replay independently for consumers of the same produced value", () => {
    const graph = new Graph();
    const data = graph.source("rows");
    const settings = graph.source("settings");
    const cutoff = graph.transform(settings, createValues({ field: "cutoff" }));
    const upstream = graph.transform(
        data,
        createFormula({ expr: "datum.value", as: "score" }, compileExpression)
    );
    const operator = createFilter(
        { expr: "datum.score >= cutoff[0]" },
        compileExpression
    );
    const addConsumer = (/** @type {boolean} */ deferReplay) => {
        const transform = graph.transform(upstream, operator, {
            parameters: { cutoff },
            deferReplay,
        });
        const output = graph.collect(transform, "output");
        return [transform, output];
    };
    const [, immediate] = addConsumer(false);
    const [fast, fastOutput] = addConsumer(true);
    const [slow, slowOutput] = addConsumer(true);

    const replace = (/** @type {number} */ value) =>
        new Map([[settings, rowsInput([{ cutoff: value }])]]);
    const read = (/** @type {symbol} */ output) => {
        const snapshot = ready(graph.read(output));
        return Array.from(
            { length: snapshot.rowCount },
            (_, i) => snapshot.readRow(i).value
        );
    };
    const sources = replace(1);
    sources.set(data, rowsInput([{ value: 1 }, { value: 3 }, { value: 5 }]));
    graph.settle({ sources });

    const change = graph.settle({ sources: replace(3) });
    expect(read(immediate)).toEqual([3, 5]);
    expect(read(fastOutput)).toEqual([1, 3, 5]);
    expect(read(slowOutput)).toEqual([1, 3, 5]);
    const fastReplay = change.replays.get(fast);
    const slowReplay = change.replays.get(slow);
    expect(graph.settle({ sources: replace(3) }).replays.size).toBe(0);
    expect(
        graph.settle({
            sources: new Map([
                [settings, { status: "failed", error: new Error("settings") }],
            ]),
        }).replays.size
    ).toBe(0);

    // The host admits the shorter delay first. A newer value arriving at the
    // longer deadline supersedes that timer without affecting the fast result.
    graph.settle({ replayRequests: new Map([[fast, fastReplay]]) });
    expect(read(fastOutput)).toEqual([3, 5]);
    expect(read(slowOutput)).toEqual([1, 3, 5]);
    const newer = graph.settle({
        sources: replace(4),
        replayRequests: new Map([[slow, slowReplay]]),
    });
    expect(read(slowOutput)).toEqual([1, 3, 5]);
    graph.settle({
        replayRequests: new Map([[slow, newer.replays.get(slow)]]),
    });
    expect(read(slowOutput)).toEqual([5]);
    expect(read(fastOutput)).toEqual([3, 5]);

    graph.settle({ sources: replace(6) });
    const fresh = replace(4);
    fresh.set(data, rowsInput([{ value: 2 }, { value: 5 }, { value: 6 }]));
    expect(graph.settle({ sources: fresh }).replays).toEqual(
        new Map([
            [fast, null],
            [slow, null],
        ])
    );
    expect(read(immediate)).toEqual([5, 6]);
    expect(read(fastOutput)).toEqual([5, 6]);
    expect(read(slowOutput)).toEqual([5, 6]);
    expect(
        graph.settle({
            replayRequests: new Map([[fast, newer.replays.get(fast)]]),
        }).collectors.size
    ).toBe(0);
});

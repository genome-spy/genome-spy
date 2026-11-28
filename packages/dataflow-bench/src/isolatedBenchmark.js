import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { arch, cpus, platform } from "node:os";
import { resolve, sep } from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import {
    createAggregate,
    createCategoricalCoverage,
    createFilter,
    createFlatten,
    createFormula,
    createMergeFacets,
    createProject,
    createStack,
} from "@genome-spy/dataflow";
import { compileExpression as compileHostExpression } from "../../core/src/paramRuntime/expressionCompiler.js";
import kWayMerge from "../../core/src/utils/kWayMerge.js";
import { columnPipeline, prepareColumns } from "./columnPipeline.js";
import {
    loadRowReference,
    rowReference as localRowReference,
} from "./rowReference.js";

/** @typedef {import("./rowReference.js").InputFacet} InputFacet */
/** @typedef {import("./rowReference.js").Spec} Spec */
/** @typedef {import("../../core/src/data/columnar/graph.js").Operator} Operator */
/** @typedef {{key: string[], members: string[][]}} Group */
/** @typedef {{row: () => void, column: () => void}} Arms */

const rowBase = "d9c18e8fac2df9b2ee2db925882b388719699ac1";
const seed = 20261126;
const { values: options } = parseArgs({
    options: {
        workload: { type: "string", default: "all" },
        scale: { type: "string", default: "1" },
        input: { type: "string", default: "rows" },
        arm: { type: "string", default: "paired" },
        repeats: { type: "string", default: "11" },
        expressions: { type: "string", default: "generated" },
        "row-worktree": { type: "string" },
    },
});
const warmup = 3;
const repeats = Number(options.repeats);
const scale = Number(options.scale);
assert(
    Number.isSafeInteger(repeats) && repeats > 0,
    "repeats must be a positive integer"
);
assert(
    Number.isSafeInteger(scale) && scale > 0,
    "scale must be a positive integer"
);
assert(
    ["rows", "typed"].includes(options.input),
    "input must be rows or typed"
);
assert(
    ["paired", "row", "column"].includes(options.arm),
    "arm must be paired, row, or column"
);

assert(
    ["generated", "scalar"].includes(options.expressions),
    "expressions must be generated or scalar"
);
/** @type {import("../../core/src/data/columnar/expressions/compile.js").ExpressionCompiler} */
const compileExpression =
    options.expressions === "generated"
        ? compileHostExpression
        : (expr) => ({
              ...compileHostExpression(expr),
              createBlockEvaluator: undefined,
          });

/** @param {InputFacet[]} input */
function prepareInput(input) {
    const table = prepareColumns(input);
    if (options.input === "rows") return table;
    return table.map((facet) => ({
        ...facet,
        blocks: facet.blocks.map((block) => ({
            ...block,
            columns: Object.fromEntries(
                Object.entries(block.columns).map(([name, column]) => {
                    const values = Array.from(column);
                    return [
                        name,
                        values.every(Number.isFinite)
                            ? Float64Array.from(
                                  /** @type {number[]} */ (values)
                              )
                            : column,
                    ];
                })
            ),
        })),
    }));
}

/** @param {number} seed */
function seededRandom(seed) {
    let state = seed;
    return () =>
        (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 0x100000000;
}

/** @param {() => void} run */
function time(run) {
    const start = performance.now();
    run();
    return performance.now() - start;
}

/** @param {number[]} times */
function summarize(times) {
    const sorted = times.toSorted((a, b) => a - b);
    return {
        median: +sorted[Math.floor(sorted.length / 2)].toFixed(3),
        min: +sorted[0].toFixed(3),
        max: +sorted.at(-1).toFixed(3),
    };
}

/** @param {Arms} arms */
function paired(arms) {
    /** @type {Record<keyof Arms, number[]>} */
    const times = { row: [], column: [] };
    for (let i = -warmup; i < repeats; i++) {
        const order =
            i % 2 === 0
                ? /** @type {const} */ (["row", "column"])
                : /** @type {const} */ (["column", "row"]);
        for (const name of order) {
            if (options.arm !== "paired" && options.arm !== name) continue;
            const duration = time(arms[name]);
            if (i >= 0) times[name].push(duration);
        }
    }
    return Object.fromEntries(
        Object.entries(times)
            .filter(([, samples]) => samples.length)
            .map(([arm, samples]) => [arm, summarize(samples)])
    );
}

/** @param {InputFacet[]} input @param {Spec[]} specs @param {Operator[]} operators @param {Record<string, unknown>} [initial] @param {Record<string, unknown>[]} [updates] */
function measure(input, specs, operators, initial, updates) {
    const prepared = prepareInput(input);
    const row = rowReference(specs, initial);
    const column = columnPipeline(operators, initial);
    try {
        const load = {
            row: () => row.submit(input),
            column: () => column.submit(prepared),
        };
        load.row();
        load.column();
        assert.deepStrictEqual(column.read(), row.read());
        const execution = paired(load);
        let replay;
        if (updates) {
            for (const update of updates) {
                row.replay(update);
                column.replay(update);
                assert.deepStrictEqual(column.read(), row.read());
            }
            let r = 0;
            let c = 0;
            replay = paired({
                row: () => row.replay(updates[r++ % updates.length]),
                column: () => column.replay(updates[c++ % updates.length]),
            });
        } else {
            replay = paired(load);
        }
        const ingress = summarize(
            Array.from({ length: repeats }, () =>
                time(() => prepareColumns(input))
            )
        );
        return { execution, replay, ingress };
    } finally {
        row.dispose();
    }
}

function signalFixture() {
    const random = seededRandom(seed);
    const count = 18000 * scale;
    const rows = Array.from({ length: count }, () => ({
        signal: Math.floor(random() * 100),
        group: Math.floor(random() ** 2 * 32),
    }));
    /** @type {Spec[]} */
    const specs = [
        { type: "filter", expr: "datum.signal >= cutoff" },
        { type: "formula", expr: "datum.signal * gain", as: "score" },
        { type: "project", fields: ["score", "group"] },
        {
            type: "aggregate",
            groupby: ["group"],
            fields: ["score"],
            ops: ["sum"],
        },
    ];
    return {
        rows: count,
        groups: 32,
        ...measure(
            [{ key: null, files: [{ rows }] }],
            specs,
            [
                createFilter(
                    { expr: "datum.signal >= cutoff" },
                    compileExpression
                ),
                createFormula(
                    { expr: "datum.signal * gain", as: "score" },
                    compileExpression
                ),
                createProject({ fields: ["score", "group"] }),
                createAggregate({
                    groupby: ["group"],
                    fields: ["score"],
                    ops: ["sum"],
                }),
            ],
            { cutoff: 25, gain: 2 },
            [
                { cutoff: 50, gain: 2 },
                { cutoff: 25, gain: 3 },
            ]
        ),
    };
}

function expansionFixture() {
    const random = seededRandom(seed);
    const count = 1400 * scale;
    const rows = Array.from({ length: count }, (_, id) => ({
        id,
        children: Array.from({ length: Math.floor(random() * 6) }, (_, i) => ({
            value: i,
        })),
    }));
    return {
        rows: count,
        ...measure(
            [{ key: null, files: [{ rows }] }],
            [
                { type: "flatten", fields: "children" },
                { type: "project", fields: ["id", "children.value"] },
            ],
            [
                createFlatten({ fields: "children" }),
                createProject({ fields: ["id", "children.value"] }),
            ]
        ),
    };
}

/** @param {InputFacet[]} samples @param {Group[]} groups */
function mergeRowFacets(samples, groups) {
    const bySample = new Map(
        samples.map(({ key, files }) => [
            key[0],
            files.flatMap(({ rows }) => rows),
        ])
    );
    return groups.map(({ key, members }) => {
        /** @type {import("./rowReference.js").Datum[]} */
        const rows = [];
        kWayMerge(
            members.map(([sample]) => bySample.get(sample)),
            (row) => rows.push(row),
            (row) => row.start
        );
        return { key, files: [{ rows }] };
    });
}

function groupingFixture() {
    const random = seededRandom(seed);
    const sampleCount = 18 * scale;
    const segmentsPerSample = 180;
    const samples = Array.from({ length: sampleCount }, (_, sample) => ({
        key: [String(sample)],
        files: [
            {
                rows: Array.from({ length: segmentsPerSample }, (_, i) => {
                    const start = 10 * i + Math.floor(random() * 8);
                    return {
                        start,
                        end: start + 8 + Math.floor(random() * 7),
                        category: Math.floor(random() * 3),
                    };
                }),
            },
        ],
    }));
    /** @param {number} groups @returns {Group[]} */
    const partition = (groups) =>
        Array.from({ length: groups }, (_, group) => ({
            key: [String(group)],
            members: samples
                .filter((_, i) => i % groups === group)
                .map(({ key }) => key),
        }));
    const base = partition(3);
    const alternate = partition(2);
    const prepared = prepareInput(samples);
    /** @type {Spec[]} */
    const specs = [
        {
            type: "categoricalCoverage",
            start: "start",
            end: "end",
            category: "category",
        },
        { type: "formula", expr: "datum.count / datum.total", as: "score" },
        { type: "stack", groupby: ["start", "end"], field: "score" },
    ];
    const row = rowReference(specs);
    const column = columnPipeline(
        [
            createMergeFacets({ field: "start" }),
            createCategoricalCoverage({
                start: "start",
                end: "end",
                category: "category",
            }),
            createFormula(
                { expr: "datum.count / datum.total", as: "score" },
                compileExpression
            ),
            createStack(
                /** @type {import("../../core/src/spec/transform.js").StackParams} */ (
                    specs[2]
                )
            ),
        ],
        { groups: base }
    );
    try {
        const load = {
            row: () => row.submit(mergeRowFacets(samples, base)),
            column: () => column.submit(prepared),
        };
        load.row();
        load.column();
        assert.deepStrictEqual(column.read(), row.read());
        const execution = paired(load);
        row.submit(mergeRowFacets(samples, alternate));
        column.replay({ groups: alternate });
        assert.deepStrictEqual(column.read(), row.read());
        let r = 0;
        let c = 0;
        const replay = paired({
            row: () =>
                row.submit(mergeRowFacets(samples, r++ % 2 ? alternate : base)),
            column: () => column.replay({ groups: c++ % 2 ? alternate : base }),
        });
        const ingress = summarize(
            Array.from({ length: repeats }, () =>
                time(() => prepareColumns(samples))
            )
        );
        const window = samples.map(({ key, files }) => ({
            key,
            files: files.map(({ rows }) => ({ rows: rows.slice(40, 140) })),
        }));
        const windowColumns = prepareInput(window);
        row.submit(mergeRowFacets(window, base));
        column.replay({ groups: base });
        column.submit(windowColumns);
        assert.deepStrictEqual(column.read(), row.read());
        let rw = 0;
        let cw = 0;
        const replaceWindow = paired({
            row: () =>
                row.submit(mergeRowFacets(rw++ % 2 ? window : samples, base)),
            column: () => column.submit(cw++ % 2 ? windowColumns : prepared),
        });
        return {
            samples: sampleCount,
            segmentsPerSample,
            groups: [3, 2],
            replaceWindow,
            execution,
            replay,
            ingress,
        };
    } finally {
        row.dispose();
    }
}

const candidateRoot = new URL("../../../", import.meta.url);
const rowRoot = options["row-worktree"]
    ? pathToFileURL(resolve(options["row-worktree"]) + sep)
    : candidateRoot;
/** @param {string[]} args @param {URL} [cwd] */
const git = (args, cwd = candidateRoot) =>
    execFileSync("git", args, { encoding: "utf8", cwd }).trim();
assert.equal(
    git(
        ["diff", "--name-only", rowBase, "--", "packages/core", "packages/app"],
        rowRoot
    ),
    "",
    "Use --row-worktree with a checkout that matches the pinned Core and App sources."
);
const rowReference = options["row-worktree"]
    ? await loadRowReference(new URL("packages/core/src/", rowRoot))
    : localRowReference;
const workloads = {
    signals: signalFixture,
    groupedCoverage: groupingFixture,
    nestedExpansion: expansionFixture,
};
assert(
    options.workload === "all" || Object.hasOwn(workloads, options.workload),
    "Unknown workload"
);
const results = Object.fromEntries(
    Object.entries(workloads)
        .filter(
            ([name]) => options.workload === "all" || name === options.workload
        )
        .map(([name, run]) => [name, run()])
);
console.log(
    JSON.stringify(
        {
            machine: {
                cpu: cpus()[0]?.model,
                arch: arch(),
                platform: platform(),
                node: process.version,
            },
            rowBase,
            candidateBase: git(["rev-parse", "HEAD"]),
            workingTree: !!git(["status", "--porcelain"]),
            seed,
            warmup,
            repeats,
            unit: "ms",
            scale,
            input: options.input,
            arm: options.arm,
            expressions: options.expressions,
            ...results,
        },
        null,
        2
    )
);

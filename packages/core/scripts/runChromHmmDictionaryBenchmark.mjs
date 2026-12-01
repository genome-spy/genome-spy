/* global console, performance, process, URL */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { join } from "node:path";
import { BigBed } from "@gmod/bbi";
import BED from "@gmod/bed";
import { LocalFile } from "generic-filehandle2";
import { materializeRows, rowCount } from "../src/data/columnar/block.js";
import { dictionaryColumn } from "../src/data/columnar/dictionaryColumn.js";
import { getContiguousGroups } from "../src/data/columnar/ordering.js";
import { createAggregate } from "../src/data/columnar/transforms/aggregate.js";
import { createCategoricalCoverage } from "../src/data/columnar/transforms/categoricalCoverage.js";
import { createCollect } from "../src/data/columnar/transforms/collect.js";
import { createFilter } from "../src/data/columnar/transforms/filter.js";
import { createFormula } from "../src/data/columnar/transforms/formula.js";
import { createJoinAggregate } from "../src/data/columnar/transforms/joinAggregate.js";
import { createLinearizeGenomicCoordinate } from "../src/data/columnar/transforms/linearizeGenomicCoordinate.js";
import { createLookup } from "../src/data/columnar/transforms/lookup.js";
import { createMergeFacets } from "../src/data/columnar/transforms/mergeFacets.js";
import { createStack } from "../src/data/columnar/transforms/stack.js";
import { readDelimitedColumns } from "../src/data/formats/delimitedRead.js";
import Genome from "../src/genome/genome.js";
import { compileExpression } from "../src/paramRuntime/expressionCompiler.js";

/** @typedef {import("../src/data/columnar/block.js").Table} Table */

/** @param {string} source @param {string} from @param {string} to */
function replace(source, from, to) {
    assert(source.includes(from), "Missing benchmark anchor: " + from);
    return source.replace(from, to);
}

// Reuse the production parser and compare facet merging with forced copying.
const variants = {
    "bigBedSource.js": (source) => source + "\nexport { makeFastParser };",
    "mergeFacets.js": (source) =>
        replace(source, "!sharesRowStorage(block, current.block)", "true"),
};
const hooks = registerHooks({
    load(url, context, nextLoad) {
        const loaded = nextLoad(url, context);
        if (!url.startsWith("file:") || !url.endsWith("?benchmark"))
            return loaded;

        const filename = new URL(url).pathname.split("/").at(-1);
        return { ...loaded, source: variants[filename](String(loaded.source)) };
    },
});
const probe = (path) =>
    import(new URL("../src/" + path + "?benchmark", import.meta.url));
const [bigBed, copying] = await Promise.all([
    probe("data/sources/lazy/bigBedSource.js"),
    probe("data/columnar/transforms/mergeFacets.js"),
]);
hooks.deregister();

const directory =
    process.argv[2] ??
    "private/genomespy-dataset-recipes/recipes/encode-mouse-fetal-chromhmm-mm10";
const read = (path) => readFileSync(join(directory, path), "utf8");
const track = JSON.parse(read("specs/overview.json")).vconcat[0].spec;
const bookmark = JSON.parse(read("specs/bookmarks.json"))[0];
const { stateCodes, stateLabels } = Object.fromEntries(
    track.params.map(({ name, value }) => [name, value])
);
const ids = new Map(stateCodes.map((name, i) => [name, i]));
assert(stateCodes.length <= 256 && ids.size === stateCodes.length);
const layer = track.layer[0];
const genome = new Genome({ name: "mm10" });
const windowSize = layer.params.find(({ name }) => name === "windowSize").value;
const [start, end] = genome.toContinuousInterval(bookmark.scaleDomains.genome);
const regions = genome.continuousToDiscreteChromosomeIntervals([
    Math.floor(start / windowSize) * windowSize,
    Math.ceil(end / windowSize) * windowSize,
]);
const bb = new BigBed({
    filehandle: new LocalFile(join(directory, "output/chromatin-states.bb")),
});
const { autoSql } = await bb.getHeader();
const parser = bigBed.makeFastParser(new BED({ autoSql }));
const chunks = await Promise.all(
    regions.map(async ({ chrom, startPos, endPos }) => ({
        chrom,
        features: await bb.getFeatures(chrom, startPos, endPos),
    }))
);

const flat = (block) => [{ key: null, blocks: [block] }];
const compile = (expr) => compileExpression(expr);
const linearize = createLinearizeGenomicCoordinate(layer.transform[0]);
const detail = createFormula(layer.transform[1], compile);
const assembly = {
    totalSize: genome.totalSize,
    chromosomeOffsets: genome.cumulativeChromPositions,
};
const detailParameters = { stateCodes, stateLabels };
const parsed = () => parser.parseBlock(chunks);
const buildWindow = (block) =>
    detail.run(linearize.run(flat(block), { assembly }), detailParameters)[0]
        .blocks[0];

function encode(block) {
    const { name } = block.columns;
    const codes = new Uint8Array(name.length);
    for (let i = 0; i < codes.length; i++) {
        const id = ids.get(name[i]);
        assert(id !== undefined, "State missing from the authored vocabulary.");
        codes[i] = id;
    }

    return {
        ...block,
        columns: {
            ...block.columns,
            name: dictionaryColumn(codes, stateCodes),
        },
    };
}

const source = parsed();
const file = {};
// The App inserts this Collect before merging sample groups.
const collect = createCollect({
    groupby: [layer.encoding.sample.field],
    sort: { field: layer.encoding.x.field, numeric: true },
});
const facet = (block) => collect.run(flat({ ...block, file }));
const plainWindow = facet(buildWindow(source));
const encodedWindow = facet(buildWindow(encode(source)));

const samples = readDelimitedColumns(read("output/samples.tsv"), {
    type: "tsv",
}).columns;
const tissues = new Set(bookmark.actions[0].payload.values);
const orderedSamples = Array.from(samples.sample.keys()).toSorted((a, b) =>
    samples.stage[a].localeCompare(samples.stage[b])
);
const groups = Array.from(
    Map.groupBy(
        orderedSamples.filter((i) => tissues.has(samples.tissue[i])),
        (i) => samples.tissue[i]
    ),
    ([tissue, rows]) => ({
        key: [tissue],
        members: rows.map((i) => [samples.sample[i]]),
    })
);
const allProfiles = [
    { key: ["all"], members: orderedSamples.map((i) => [samples.sample[i]]) },
];
assert.equal(plainWindow.length, orderedSamples.length);

const [covSpec, lookupSpec, valueSpec, validSpec, stackSpec] =
    layer.aggregateSamples[0].transform;
const merge = copying.createMergeFacets({ field: "start" });
const share = createMergeFacets({ field: "start" });
const coverage = createCategoricalCoverage(covSpec);
const lookup = createLookup(lookupSpec);
const value = createFormula(valueSpec, compile);
const valid = createFilter(validSpec, compile);
const stack = createStack(stackSpec);

const [filterSpec, aggregateSpec, totalSpec, ...sideSpecs] = track.transform;
const sideData = flat(
    readDelimitedColumns(read("output/state-coverage.tsv"), track.data.format)
);
const visible = createFilter(filterSpec, compile);
const aggregate = createAggregate(aggregateSpec);
const total = createJoinAggregate(totalSpec);
const sideFormulas = sideSpecs
    .filter((spec) => spec.type === "formula")
    .map((spec) => createFormula(spec, compile));

function sideFor(groups) {
    const visibleSamples = groups.flatMap((group) => group.members.flat());
    const population = aggregate.run(visible.run(sideData, { visibleSamples }));
    const background = sideFormulas.reduce(
        (input, formula) => formula.run(input, detailParameters),
        total.run(population)
    );
    return { lookup: background };
}

/** @param {Table} actual @param {Table} expected */
function assertRows(actual, expected) {
    const rows = (table) =>
        table.map(({ key, blocks }) => [
            key,
            Array.from(materializeRows(blocks)),
        ]);
    assert.deepEqual(rows(actual), rows(expected));
}

/** @param {Record<string, () => Table>} arms */
function measure(arms) {
    const names = Object.keys(arms);
    const samples = Object.fromEntries(names.map((name) => [name, []]));
    for (let i = 0; i < 43; i++) {
        for (let j = 0; j < names.length; j++) {
            const name = names[(i + j) % names.length];
            const start = performance.now();
            const output = arms[name]();
            const elapsed = performance.now() - start;
            assert(output.length > 0);
            if (i >= 12) samples[name].push(elapsed);
        }
    }
    return Object.fromEntries(
        Object.entries(samples).map(([name, times]) => {
            times.sort((a, b) => a - b);
            return [
                name,
                [0.5, 0.25, 0.75].map((p) =>
                    Number(times[Math.floor(times.length * p)].toFixed(3))
                ),
            ];
        })
    );
}

function report(name, groups) {
    const parameters = { groups };
    const sides = sideFor(groups);
    const finish = (input, summaryMeasure) =>
        stack.run(valid.run(value.run(input, { summaryMeasure }), {}));
    const summarize = (input) => lookup.run(coverage.run(input), {}, sides);
    const merged = merge.run(plainWindow, parameters);
    const sharedPlain = share.run(plainWindow, parameters);
    const sharedEncoded = share.run(encodedWindow, parameters);
    const plainRows = coverage.run(sharedPlain);
    const decodedRows = coverage.run(sharedEncoded);
    assertRows(sharedPlain, merged);
    assertRows(sharedEncoded, merged);
    assert(
        sharedEncoded.every(({ blocks }) =>
            blocks.every(
                ({ columns }) =>
                    columns.name === encodedWindow[0].blocks[0].columns.name
            )
        )
    );
    assertRows(decodedRows, plainRows);
    assert.deepEqual(
        decodedRows.map((f) => getContiguousGroups(f, [["chrom"], ["start"]])),
        plainRows.map((f) => getContiguousGroups(f, [["chrom"], ["start"]]))
    );
    const copiedSummary = summarize(merged);
    const sharedSummary = summarize(sharedEncoded);
    for (const mode of ["s1", "frequency"]) {
        assertRows(finish(sharedSummary, mode), finish(copiedSummary, mode));
    }
    const count = (table) =>
        table.flatMap((f) => f.blocks).reduce((n, b) => n + rowCount(b), 0);
    const regroup = (window, merge) =>
        finish(summarize(merge.run(window, parameters)), "s1");
    console.log(
        JSON.stringify({
            name,
            inputRows: count(merged),
            outputRows: count(plainRows),
            merge: measure({
                copying: () => merge.run(plainWindow, parameters),
                sharing: () => share.run(plainWindow, parameters),
            }),
            encode: measure({ bulk: () => flat(encode(source)) }),
            coverage: measure({
                plain: () => coverage.run(sharedPlain),
                decoded: () => coverage.run(sharedEncoded),
            }),
            regroup: measure({
                copying: () => regroup(plainWindow, merge),
                sharing: () => regroup(plainWindow, share),
                decoded: () => regroup(encodedWindow, share),
            }),
            load: measure({
                copying: () => regroup(facet(buildWindow(parsed())), merge),
                sharing: () => regroup(facet(buildWindow(parsed())), share),
            }),
        })
    );
}

console.log(
    JSON.stringify({
        node: process.version,
        regions,
        states: stateCodes.length,
        sourceRows: source.length,
        statistics: "median, p25, p75 in milliseconds",
    })
);
report("Gata4 bookmark", groups);
report("All profiles", allProfiles);

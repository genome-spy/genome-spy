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
    assert(source.includes(from), "Missing prototype anchor: " + from);
    return source.replace(from, to);
}

// Run the existing kernels with targeted substitutions. The prototype assumes
// a single known vocabulary, no null codes, and a one-block side table.
const variants = {
    "bigBedSource.js": (source) => source + "\nexport { makeFastParser };",
    "mergeFacets.js": (source) =>
        replace(
            source,
            "        if (!gathered && block !== current.block) {",
            `        if (!gathered && block !== current.block &&
                (block.columns !== current.block.columns ||
                    block.length !== current.block.length ||
                    block.root !== current.block.root)) {`
        ),
    "categoricalCoverage.js": (source) => {
        source =
            'import { dictionaryColumn } from "../dictionaryColumn.js";\n' +
            source;
        source = replace(
            source,
            "    locate = fieldPath\n",
            "    locate = fieldPath, dictionary\n"
        );
        source = replace(
            source,
            "const states = new Map();",
            `
            const states = dictionary.map((_, category) => ({
                category, count: 0, delta: 0, pending: false, active: false,
                next: null, prev: null,
            }));
            let head = null, tail = null;
        `
        );
        source = replace(
            source,
            "for (const { category, count } of states.values()) {",
            "for (let entry = head; entry; entry = entry.next) { const { category, count } = entry;"
        );
        source = replace(
            source,
            "if (!state.count) states.delete(state.category);",
            `
            if (!state.count) {
                if (state.prev) state.prev.next = state.next; else head = state.next;
                if (state.next) state.next.prev = state.prev; else tail = state.prev;
                state.active = false;
                state.next = state.prev = null;
            }
        `
        );
        source = replace(
            source,
            "                    for (let i = 0; i < count; i++) {",
            `
            const { codes, dictionary: labels, validity } = block.columns[category];
            if (labels !== dictionary || validity) throw new Error("Expected the source vocabulary.");
            for (let i = 0; i < count; i++) {
        `
        );
        source = replace(
            source,
            "const category = readCategory(row);",
            "const category = codes[row];"
        );
        const first = source.indexOf("let state = states.get(category);");
        const last = source.indexOf("addChange(state, 1);", first);
        assert(first >= 0 && last > first);
        source =
            source.slice(0, first) +
            `
            const state = states[category];
            if (!state.active) {
                state.active = true;
                state.prev = tail;
                if (tail) tail.next = state; else head = state;
                tail = state;
            }
        ` +
            source.slice(last);
        return replace(
            source,
            "names.map((name, i) => [name, columns[i]])",
            "names.map((name, i) => [name, i === 2 ? dictionaryColumn(Uint8Array.from(columns[i]), dictionary) : columns[i]])"
        );
    },
    "lookup.js": (source) => {
        source = replace(
            source,
            "    locate = fieldPath\n",
            "    locate = fieldPath, dictionary\n"
        );
        source = replace(
            source,
            "        return {\n            singleIndex,",
            `
            if (!positionalBlock) throw new Error("Expected a one-block lookup table.");
            return {
                slots: dictionary.map(label => singleIndex.get(label)),
                singleIndex,
        `
        );
        source = replace(
            source,
            "{ singleIndex, tupleIndex, positionalBlock, names, bindValues }",
            "{ slots, singleIndex, tupleIndex, positionalBlock, names, bindValues }"
        );
        source = replace(
            source,
            "const readKey = bindField(block, primaryPaths[0]);",
            `
            const { codes, dictionary: labels, validity } = block.columns[primaryPaths[0][0]];
            if (labels !== dictionary || validity) throw new Error("Expected the source vocabulary.");
        `
        );
        return replace(
            source,
            "singleIndex.get(readKey(row))",
            "slots[codes[row]]"
        );
    },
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
const [bigBed, sharing, slots, joining] = await Promise.all([
    probe("data/sources/lazy/bigBedSource.js"),
    probe("data/columnar/transforms/mergeFacets.js"),
    probe("data/columnar/transforms/categoricalCoverage.js"),
    probe("data/columnar/transforms/lookup.js"),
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
const merge = createMergeFacets({ field: "start" });
const share = sharing.createMergeFacets({ field: "start" });
const coverage = createCategoricalCoverage(covSpec);
const denseCoverage = slots.createCategoricalCoverage(
    covSpec,
    undefined,
    stateCodes
);
const lookup = createLookup(lookupSpec);
const denseLookup = joining.createLookup(
    lookupSpec,
    undefined,
    undefined,
    stateCodes
);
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
    const ordinary = (input) => lookup.run(coverage.run(input), {}, sides);
    const encoded = (input) =>
        denseLookup.run(denseCoverage.run(input), {}, sides);
    const merged = merge.run(plainWindow, parameters);
    const sharedPlain = share.run(plainWindow, parameters);
    const sharedEncoded = share.run(encodedWindow, parameters);
    const encodedAtPublication = share.run(
        facet(encode(buildWindow(source))),
        parameters
    );
    const plainRows = coverage.run(sharedPlain);
    const codedRows = denseCoverage.run(sharedEncoded);
    assertRows(sharedPlain, merged);
    assertRows(merge.run(encodedWindow, parameters), merged);
    assertRows(sharedEncoded, merged);
    assertRows(encodedAtPublication, merged);
    assert(
        sharedEncoded.every(({ blocks }) =>
            blocks.every(
                ({ columns }) =>
                    columns.name === encodedWindow[0].blocks[0].columns.name
            )
        )
    );
    assertRows(codedRows, plainRows);
    assert.deepEqual(
        codedRows.map((f) => getContiguousGroups(f, [["chrom"], ["start"]])),
        plainRows.map((f) => getContiguousGroups(f, [["chrom"], ["start"]]))
    );
    for (const mode of ["s1", "frequency"]) {
        assertRows(
            finish(encoded(sharedEncoded), mode),
            finish(ordinary(merged), mode)
        );
        assertRows(
            finish(ordinary(sharedEncoded), mode),
            finish(ordinary(merged), mode)
        );
    }
    const s1 = (input) => finish(input, "s1");
    const count = (table) =>
        table.flatMap((f) => f.blocks).reduce((n, b) => n + rowCount(b), 0);
    const regroup = (window, merge, summarize) =>
        s1(summarize(merge.run(window, parameters)));
    console.log(
        JSON.stringify({
            name,
            inputRows: count(merged),
            outputRows: count(plainRows),
            encode: measure({ bulk: () => flat(encode(source)) }),
            coverage: measure({
                plain: () => coverage.run(sharedPlain),
                decoded: () => coverage.run(sharedEncoded),
                slots: () => denseCoverage.run(sharedEncoded),
            }),
            lookup: measure({
                plain: () => lookup.run(plainRows, {}, sides),
                decoded: () => lookup.run(codedRows, {}, sides),
                slots: () => denseLookup.run(codedRows, {}, sides),
            }),
            regroup: measure({
                current: () => regroup(plainWindow, merge, ordinary),
                sharing: () => regroup(plainWindow, share, ordinary),
                decoded: () => regroup(encodedWindow, share, ordinary),
                slots: () => regroup(encodedWindow, share, encoded),
            }),
            load: measure({
                current: () =>
                    regroup(facet(buildWindow(parsed())), merge, ordinary),
                sharing: () =>
                    regroup(facet(buildWindow(parsed())), share, ordinary),
                encodeBeforeDetail: () =>
                    regroup(
                        facet(buildWindow(encode(parsed()))),
                        share,
                        encoded
                    ),
                encodeAfterDetail: () =>
                    regroup(
                        facet(encode(buildWindow(parsed()))),
                        share,
                        encoded
                    ),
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

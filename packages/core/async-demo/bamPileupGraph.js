/* global performance */
import * as op from "../src/data/columnar/index.js";
import { bindField } from "../src/data/columnar/fields.js";
import { compileExpression } from "../src/paramRuntime/expressionCompiler.js";
import { controls, projections, recipe } from "./bamPileupSpec.js";

/** Only transforms authored by this fixture. Generated coordinate and
 * picking operators remain in the normal host view binding.
 * @param {import("./bamPileupSpec.js").Transform} spec
 * @returns {import("../src/data/columnar/graph.js").Operator}
 */
function operator(spec) {
    switch (spec.type) {
        case "filter":
            if ("expr" in spec) return op.createFilter(spec, compileExpression);
            break;
        case "formula":
            return op.createFormula(spec, compileExpression);
        case "identifier":
            return op.createIdentifier();
        case "collect":
            return op.createCollect(spec);
        case "pileup":
            return op.createPileup(spec);
        case "flattenCigar":
            return op.createFlattenCigar(spec);
        case "coverage":
            return op.createCoverage(spec);
        case "aggregate":
            return op.createAggregate(spec);
        case "alignmentMismatches":
            return op.createAlignmentMismatches(spec);
        case "window":
            return op.createWindow(spec);
        case "stack":
            return op.createStack(spec);
        case "lookup":
            return op.createLookup(spec);
        case "flattenSequence":
            return op.createFlattenSequence(spec);
    }
    throw Error("Unsupported pileup transform " + spec.type);
}

// These fields are nonnegative integers. Dictionary-code the other columns,
// including nullable quality and tag fields, to preserve null and undefined.
const integers = new Set([
    "start",
    "end",
    "coverage",
    "cigarStart",
    "cigarEnd",
    "cigarLength",
    "_lane",
    "count",
    "mismatchStart",
    "mismatchEnd",
    "mismatchCount0",
    "mismatchCount1",
    "_blockStart",
    "_span",
    "_mapqOrZero",
    "_clipBaseStart",
    "_clipBaseEnd",
    "_baseQualityForOpacity",
]);

/** @param {import("../src/data/columnar/collector.js").Snapshot} snapshot @param {string[]} fields */
function project(snapshot, fields) {
    const length = snapshot.rowCount;
    /** @type {Record<string,Uint32Array>} */
    const columns = {};
    /** @type {Record<string,unknown[]>} */
    const labels = {};
    for (const field of fields) {
        const values = (columns[field] = new Uint32Array(length));
        const codes = integers.has(field) ? undefined : new Map();
        let offset = 0;
        for (const { blocks } of snapshot.facets)
            for (const block of blocks) {
                const n = op.rowCount(block);
                if (!n) continue;
                const read = bindField(block, [field]);
                for (let i = 0; i < n; i++) {
                    const v = read(op.physicalIndex(block, i));
                    if (codes) {
                        if (!codes.has(v)) codes.set(v, codes.size);
                        values[offset++] = codes.get(v);
                    } else values[offset++] = v;
                }
            }
        if (codes) labels[field] = Array.from(codes.keys());
    }
    return { length, columns, labels };
}

/** @param {import("../src/data/columnar/block.js").Block} block
 * @param {{name:string,size:number}[]} chromosomes
 */
export function createPileupGraph(block, chromosomes) {
    const graph = new op.Graph();
    const bam = graph.source("bam");
    const lookup = graph.source("genome");
    const relations = new Map([["bam", bam]]);
    const parameters = Object.fromEntries(
        ["minMapq", ...controls].map((name) => [
            name,
            graph.parameter(name, undefined),
        ])
    );
    parameters.basePalette = graph.parameter("basePalette", recipe.palette);
    for (const { name, parent, steps } of recipe.branches) {
        let input = relations.get(parent);
        for (const spec of steps)
            input = graph.transform(input, operator(spec), {
                parameters,
                sides: spec.type === "lookup" ? { lookup } : undefined,
            });
        relations.set(name, input);
    }
    const outputs = Array.from(projections, ([name, fields]) => ({
        name,
        fields,
        handle: graph.collect(relations.get(name), name),
    }));
    /** @type {Map<symbol,import("../src/data/columnar/graph.js").SourceUpdate>} */
    const sources = new Map([
        [bam, { status: "ready", table: [{ key: null, blocks: [block] }] }],
        [
            lookup,
            {
                status: "ready",
                table: [{ key: null, blocks: [op.packRows(chromosomes)] }],
            },
        ],
    ]);
    /** @param {number} minMapq @param {Record<string,unknown>} values */
    return (minMapq, values) => {
        const start = performance.now();
        /** @type {Map<symbol,unknown>} */
        const inputs = new Map([[parameters.minMapq, minMapq]]);
        for (const name of controls) inputs.set(parameters[name], values[name]);
        graph.settle({ sources, parameters: inputs });
        sources.clear();
        const settled = performance.now();
        const tables = Object.fromEntries(
            outputs.map(({ name, fields, handle }) => {
                const state = graph.read(handle);
                if (state.status === "failed") throw state.error;
                if (state.status !== "ready") throw Error("Missing " + name);
                return [name, project(state.snapshot, fields)];
            })
        );
        return {
            minMapq,
            tables,
            computeMs: settled - start,
            exportMs: performance.now() - settled,
        };
    };
}

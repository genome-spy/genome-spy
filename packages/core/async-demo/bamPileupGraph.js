/* global performance */
import * as op from "../src/data/columnar/index.js";
import { project } from "./pileupColumns.js";
import { createPileupOperator } from "./pileupOperator.js";
import { controls, projections, recipe } from "./bamPileupSpec.js";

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
            input = graph.transform(input, createPileupOperator(spec), {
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

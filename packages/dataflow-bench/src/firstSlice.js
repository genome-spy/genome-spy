import process from "node:process";
import { pathToFileURL } from "node:url";
import { compileExpression } from "../../core/src/paramRuntime/expressionCompiler.js";
import {
    createAggregate,
    createFilter,
    createFormula,
    createProject,
    Graph,
    packRows,
} from "../../core/src/data/columnar/index.js";

export function firstSliceInput() {
    return [
        {
            key: ["A"],
            blocks: [
                packRows([{ signal: 1 }, { signal: 3 }], "A"),
                packRows([{ signal: 6 }], "B"),
            ],
        },
        { key: ["B"], blocks: [packRows([{ signal: 5 }], "C")] },
    ];
}

export function firstSlice() {
    const graph = new Graph();
    const source = graph.source("signals");
    const cutoff = graph.parameter("cutoff", 2);
    const gain = graph.parameter("gain", 2);
    const filtered = graph.transform(
        source,
        createFilter({ expr: "datum.signal >= cutoff" }, compileExpression),
        { parameters: { cutoff } }
    );
    const scored = graph.transform(
        filtered,
        createFormula(
            { expr: "datum.signal * gain", as: "score" },
            compileExpression
        ),
        { parameters: { gain } }
    );
    const detail = graph.collect(scored, "detail");
    const projected = graph.transform(
        scored,
        createProject({ fields: ["score"] })
    );
    const aggregated = graph.transform(
        projected,
        createAggregate({ fields: ["score"], ops: ["sum"], as: ["total"] })
    );
    const summary = graph.collect(aggregated, "summary");
    return { graph, source, cutoff, gain, detail, summary };
}

/** @param {ReturnType<Graph["read"]>} state */
export function ready(state) {
    if (state.status === "failed") throw state.error;
    if (state.status !== "ready")
        throw new Error("Expected a settled collector.");
    return state.snapshot;
}

if (
    process.argv[1] &&
    import.meta.url === pathToFileURL(process.argv[1]).href
) {
    const { graph, source, cutoff, gain, detail, summary } = firstSlice();
    const updates = [
        {
            sources: new Map([
                [
                    source,
                    {
                        status: /** @type {const} */ ("ready"),
                        table: firstSliceInput(),
                    },
                ],
            ]),
        },
        { parameters: new Map([[cutoff, 4]]) },
        { parameters: new Map([[gain, 3]]) },
    ];
    for (const update of updates) {
        const { collectors: changes } = graph.settle(update);
        const scores = ready(changes.get(detail));
        const totals = ready(changes.get(summary));
        console.log(
            JSON.stringify({
                revision: totals.revision,
                detail: Array.from({ length: scores.rowCount }, (_, i) =>
                    scores.readRow(i)
                ),
                summary: Array.from({ length: totals.rowCount }, (_, i) =>
                    totals.readRow(i)
                ),
            })
        );
    }
}

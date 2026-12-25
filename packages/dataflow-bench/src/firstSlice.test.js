import { expect, test } from "vitest";
import { rowCount } from "../../core/src/data/columnar/index.js";
import { firstSlice, firstSliceInput, ready } from "./firstSlice.js";

test("publishes ordered detail columns and facet summaries through parameter replay", () => {
    const { graph, source, cutoff, gain, detail, summary } = firstSlice();
    const table = firstSliceInput();
    const { collectors: initial } = graph.settle({
        sources: new Map([[source, { status: "ready", table }]]),
    });
    const details = ready(initial.get(detail));
    const summaries = ready(initial.get(summary));
    expect(summaries.revision).toBe(details.revision);
    expect([summaries.readRow(0), summaries.readRow(1)]).toEqual([
        { total: 18 },
        { total: 10 },
    ]);
    const blocks = details.facets.flatMap(({ blocks }) => blocks);
    expect(blocks.map(({ file }) => file)).toEqual(["A", "B", "C"]);
    expect(blocks[0].columns.signal).toBe(table[0].blocks[0].columns.signal);
    expect(blocks[0].selection).toEqual(Uint32Array.of(1));
    expect(blocks[0].columns.score[1]).toBe(6);
    expect(details.readRow(1)).toEqual({ signal: 6, score: 12 });

    const { collectors: threshold } = graph.settle({
        parameters: new Map([[cutoff, 4]]),
    });
    const afterCutoff = ready(threshold.get(summary));
    expect([afterCutoff.readRow(0), afterCutoff.readRow(1)]).toEqual([
        { total: 12 },
        { total: 10 },
    ]);
    // Compaction can represent an empty selection as a zero-length block.
    const filtered = ready(threshold.get(detail)).facets[0].blocks;
    expect(filtered.map(rowCount)).toEqual([0, 1]);

    const { collectors: scaled } = graph.settle({
        parameters: new Map([[gain, 3]]),
    });
    const afterGain = ready(scaled.get(summary));
    expect([afterGain.readRow(0), afterGain.readRow(1)]).toEqual([
        { total: 18 },
        { total: 15 },
    ]);
    expect(ready(scaled.get(detail)).facets.map(({ key }) => key)).toEqual([
        ["A"],
        ["B"],
    ]);
    expect(details.readRow(0)).toEqual({ signal: 3, score: 6 });
});

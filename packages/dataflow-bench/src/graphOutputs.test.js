import { expect, test } from "vitest";
import { ready } from "./firstSlice.js";
import { graphOutputs, rowsInput } from "./graphOutputs.js";

test("a published table and a value output feed consumers in the same settlement", () => {
    const { graph, annotations, points, names, scores, labels } =
        graphOutputs();
    const initialRows = [
        { id: "a", score: 1, label: "A", rank: 2 },
        { id: "b", score: 2, label: "B", rank: 1 },
    ];
    const sourceRows = [{ id: "a", position: 0 }];
    const initial = graph.settle({
        sources: new Map([
            [annotations, rowsInput(initialRows)],
            [points, rowsInput(sourceRows)],
        ]),
    });
    expect(ready(initial.collectors.get(scores)).readRow(0)).toEqual({
        id: "a",
        position: 0,
        score: 1,
    });
    const original = ready(initial.collectors.get(labels));
    expect(original.readRow(0)).toEqual({ id: "a", position: 0, label: "B" });
    const publication = initial.values.get(names).publication;
    expect(publication.value).toEqual(["B", "A"]);
    expect(publication.revision).toBe(original.revision);

    const change = graph.settle({
        sources: new Map([
            [
                annotations,
                rowsInput([{ ...initialRows[0], score: 8 }, initialRows[1]]),
            ],
        ]),
    });
    expect(ready(change.collectors.get(scores)).readRow(0).score).toBe(8);
    expect(change.collectors.has(labels)).toBe(false);
    expect(change.values.has(names)).toBe(false);

    const failed = graph.settle({
        sources: new Map([
            [
                annotations,
                rowsInput([
                    { ...initialRows[0], label: null, score: 9 },
                    initialRows[1],
                ]),
            ],
            [points, rowsInput([{ id: "b", position: 1 }])],
        ]),
    });
    expect(failed.values.get(names)).toMatchObject({
        status: "failed",
        origin: names,
    });
    expect(failed.values.get(names).publication).toBe(publication);
    expect(ready(failed.collectors.get(labels)).readRow(0).label).toBe("A");
    expect(ready(failed.collectors.get(scores)).readRow(0).score).toBe(2);

    const recovered = graph.settle({
        sources: new Map([
            [
                annotations,
                rowsInput([{ ...initialRows[0], rank: 0 }, initialRows[1]]),
            ],
        ]),
    });
    expect(ready(recovered.collectors.get(labels)).readRow(0).label).toBe("B");
    expect(recovered.values.get(names).publication.value).toEqual(["A", "B"]);
});

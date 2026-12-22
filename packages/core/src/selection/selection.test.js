import { describe, it, expect } from "vitest";
import {
    collectAppearanceSelections,
    createMultiPointSelection,
    createSinglePointSelection,
    getPointSelectionKeyTuples,
    resolvePointSelectionFromKeyTuples,
} from "./selection.js";
import { normalizeSelectionPredicate } from "./selectionPredicateTree.js";

describe("key-based selection helpers", () => {
    it("serializes point selections to key tuples", () => {
        const datum = { id: "a", sampleId: "S1", chrom: "chr1", __uniqueId: 1 };
        const single = createSinglePointSelection(datum);
        const multi = createMultiPointSelection([
            datum,
            { id: "b", sampleId: "S2", chrom: "chr2", __uniqueId: 2 },
        ]);

        expect(getPointSelectionKeyTuples(single, ["id"])).toEqual([["a"]]);
        expect(
            getPointSelectionKeyTuples(single, ["sampleId", "chrom"])
        ).toEqual([["S1", "chr1"]]);
        expect(getPointSelectionKeyTuples(multi, ["id"])).toEqual([
            ["a"],
            ["b"],
        ]);
        expect(
            getPointSelectionKeyTuples(multi, ["sampleId", "chrom"])
        ).toEqual([
            ["S1", "chr1"],
            ["S2", "chr2"],
        ]);
        expect(
            getPointSelectionKeyTuples(createSinglePointSelection(null), ["id"])
        ).toEqual([]);
    });

    it("resolves key tuples back to point selections", () => {
        const datum = { id: "a", __uniqueId: 1 };
        /** @type {Map<import("../spec/channel.js").Scalar, typeof datum>} */
        const byKey = new Map([["a", datum]]);
        /** @type {(fields: string[], tuple: import("../spec/channel.js").Scalar[]) => any} */
        const resolveDatum = (_fields, tuple) =>
            byKey.get(
                /** @type {import("../spec/channel.js").Scalar} */ (tuple[0])
            );

        const single = resolvePointSelectionFromKeyTuples(
            "single",
            ["id"],
            [["a"]],
            resolveDatum
        );

        expect(single.selection).toEqual(createSinglePointSelection(datum));
        expect(single.unresolved).toEqual([]);

        const multi = resolvePointSelectionFromKeyTuples(
            "multi",
            ["id"],
            [["a"], ["missing"]],
            resolveDatum
        );

        expect(multi.selection).toEqual(createMultiPointSelection([datum]));
        expect(multi.unresolved).toEqual([["missing"]]);
    });

    it("resolves multi-field key tuples back to point selections", () => {
        const datumA = { sampleId: "S1", chrom: "chr1", __uniqueId: 1 };
        const datumB = { sampleId: "S2", chrom: "chr2", __uniqueId: 2 };
        const index = new Map([
            [JSON.stringify(["S1", "chr1"]), datumA],
            [JSON.stringify(["S2", "chr2"]), datumB],
        ]);
        /** @type {(fields: string[], tuple: import("../spec/channel.js").Scalar[]) => any} */
        const resolveDatum = (_fields, tuple) =>
            index.get(JSON.stringify(tuple));

        const resolved = resolvePointSelectionFromKeyTuples(
            "multi",
            ["sampleId", "chrom"],
            [
                ["S1", "chr1"],
                ["S2", "chr2"],
            ],
            resolveDatum
        );

        expect(resolved.selection).toEqual(
            createMultiPointSelection([datumA, datumB])
        );
        expect(resolved.unresolved).toEqual([]);
    });
});

it("collects complete appearance predicate roots", () => {
    const roots = [
        { all: [{ param: "brush", type: "interval", empty: true }] },
        { param: "picked", type: "single", empty: false },
    ];
    const encoders = /** @type {any} */ ({
        color: {
            branches: roots.map((selection) => ({ predicate: { selection } })),
        },
        size: { branches: [{ predicate: {} }] },
    });
    expect(collectAppearanceSelections(encoders)).toEqual(roots);
});

it("normalizes direct and structured singleton selection predicates identically", () => {
    const direct = normalizeSelectionPredicate({
        param: "picked",
        empty: false,
    });
    const structured = normalizeSelectionPredicate({
        test: { param: "picked", empty: false },
    });

    expect(structured).toEqual(direct);
    expect(structured).toEqual({
        param: "picked",
        empty: false,
    });
});

// @ts-check
import { describe, expect, it } from "vitest";
import {
    filterNominal,
    filterQuantitative,
    filterUndefined,
    getCategoriesWithMatchingSamples,
    getMatchedValues,
    retainCategoriesByCondition,
    retainFirstNCategories,
    retainFirstOfEachCategory,
    sort,
    wrapAccessorForComparison,
} from "./sampleOperations.js";

/**
 * @typedef {((value: string) => number) & {
 *   _domain: string[];
 *   _range: number[];
 *   _unknown: number;
 *   domain: () => string[];
 *   range: (values: number[]) => OrdinalScale;
 *   unknown: (value: number) => OrdinalScale;
 *   copy: () => OrdinalScale;
 * }} OrdinalScale
 */

/**
 * @param {string[]} domain
 * @returns {OrdinalScale}
 */
function createOrdinalScale(domain) {
    /** @type {OrdinalScale} */
    const scale = /** @type {OrdinalScale} */ (
        (value) => {
            const index = domain.indexOf(value);
            if (index < 0) {
                return scale._unknown;
            }
            return scale._range[index];
        }
    );

    scale._domain = domain;
    scale._range = [];
    scale._unknown = -1;

    scale.domain = () => scale._domain;
    scale.range = (values) => {
        scale._range = values;
        return scale;
    };
    scale.unknown = (value) => {
        scale._unknown = value;
        return scale;
    };
    scale.copy = () => createOrdinalScale([...scale._domain]);

    return scale;
}

describe("sampleOperations", () => {
    it("wraps accessors for comparison across attribute types", () => {
        const samples = { a: 3, b: undefined, c: "medium", d: null };
        const accessor = (id) => samples[id];

        // Minimal ordinal scale stub to exercise the wrapper's ordering behavior.
        const quantitative = wrapAccessorForComparison(
            accessor,
            /** @type {any} */ ({
                type: "quantitative",
            })
        );
        const ordinal = wrapAccessorForComparison(
            accessor,
            /** @type {any} */ ({
                type: "ordinal",
                scale: createOrdinalScale(["low", "medium", "high"]),
            })
        );
        const nominal = wrapAccessorForComparison(
            accessor,
            /** @type {any} */ ({
                type: "nominal",
            })
        );

        expect(quantitative("a")).toBe(3);
        expect(quantitative("b")).toBe(-Infinity);
        expect(ordinal("c")).toBe(1);
        expect(ordinal("d")).toBe(-1);
        expect(nominal("d")).toBe("");
    });

    it("retains the first sample of each category", () => {
        const samples = [1, 2, 1, 3, 2];

        const retained = retainFirstOfEachCategory(samples, (x) => x);

        expect(retained).toEqual([1, 2, 3]);
    });

    it("retains samples from the first n categories", () => {
        const samples = [1, 2, 1, 3, 2, 4];

        const retained = retainFirstNCategories(samples, (x) => x, 2);

        expect(retained).toEqual([1, 2, 1, 2]);
    });

    it("retains all samples from categories with a matching sample", () => {
        const samples = ["s1", "s2", "s3", "s4", "s5"];
        const patient = {
            s1: "p1",
            s2: "p1",
            s3: "p2",
            s4: "p2",
            s5: "p3",
        };
        const mutationCount = {
            s1: 0,
            s2: 2,
            s3: 0,
            s4: 0,
            s5: 3,
        };

        const retained = retainCategoriesByCondition(
            samples,
            (sample) => patient[sample],
            (sample) => mutationCount[sample],
            {
                attribute: { type: "SAMPLE_ATTRIBUTE", specifier: "mutations" },
                operator: "gt",
                operand: 0,
            }
        );

        expect(retained).toEqual(["s1", "s2", "s5"]);
    });

    it("collects categories with matching samples from an iterable", () => {
        const samples = ["s1", "s2", "s3"];
        const category = { s1: "p1", s2: "p1", s3: "p2" };
        const count = { s1: 0, s2: 1, s3: 0 };

        const retainedCategories = getCategoriesWithMatchingSamples(
            samples.values(),
            (sample) => category[sample],
            (sample) => count[sample],
            {
                attribute: { type: "SAMPLE_ATTRIBUTE", specifier: "count" },
                operator: "gte",
                operand: 1,
            }
        );

        expect(Array.from(retainedCategories)).toEqual(["p1"]);
    });

    it("collects categories with categorical condition matches", () => {
        const samples = ["s1", "s2", "s3", "s4"];
        const patient = { s1: "p1", s2: "p1", s3: "p2", s4: "p3" };
        const diagnosis = { s1: "AML", s2: "MDS", s3: "ALL", s4: "AML" };

        const retainedCategories = getCategoriesWithMatchingSamples(
            samples,
            (sample) => patient[sample],
            (sample) => diagnosis[sample],
            {
                attribute: {
                    type: "SAMPLE_ATTRIBUTE",
                    specifier: "diagnosis",
                },
                operator: "in",
                values: ["AML"],
            }
        );

        expect(Array.from(retainedCategories)).toEqual(["p1", "p3"]);
    });

    it("collects categories requiring all categorical condition values", () => {
        const samples = ["s1", "s2", "s3", "s4", "s5"];
        const patient = {
            s1: "p1",
            s2: "p1",
            s3: "p2",
            s4: "p2",
            s5: "p3",
        };
        const diagnosis = {
            s1: "AML",
            s2: "MDS",
            s3: "AML",
            s4: "ALL",
            s5: "MDS",
        };

        const retainedCategories = getCategoriesWithMatchingSamples(
            samples,
            (sample) => patient[sample],
            (sample) => diagnosis[sample],
            {
                attribute: {
                    type: "SAMPLE_ATTRIBUTE",
                    specifier: "diagnosis",
                },
                operator: "in",
                values: ["AML", "MDS"],
                required: "all",
            }
        );

        expect(Array.from(retainedCategories)).toEqual(["p1"]);
    });

    it("sorts samples in ascending and descending order", () => {
        const samples = ["b", "c", "a"];

        expect(sort(samples, (x) => x)).toEqual(["a", "b", "c"]);
        expect(sort(samples, (x) => x, true)).toEqual(["c", "b", "a"]);
    });

    it("filters quantitative samples with comparison operators", () => {
        const samples = [1, 2, 3];

        expect(filterQuantitative(samples, (x) => x, "gt", 1)).toEqual([2, 3]);
        expect(filterQuantitative(samples, (x) => x, "lte", 2)).toEqual([1, 2]);
    });

    it("filters nominal samples by retain/remove", () => {
        const samples = ["a", "b", "a"];

        expect(filterNominal(samples, (x) => x, "retain", ["a"])).toEqual([
            "a",
            "a",
        ]);
        expect(filterNominal(samples, (x) => x, "remove", ["a"])).toEqual([
            "b",
        ]);
    });

    it("removes missing measurements and keeps zero", () => {
        const samples = [1, null, 0, undefined, NaN, "NaN"];

        const filtered = filterUndefined(samples, (x) => x);

        expect(filtered).toEqual([1, 0, "NaN"]);
    });

    it("returns matched values across non-empty groups", () => {
        const groups = [[1, 2, 3], [2, 3, 4], []];

        const matched = getMatchedValues(groups, (x) => x);

        expect(matched).toEqual([2, 3]);
    });
});

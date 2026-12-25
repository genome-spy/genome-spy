import { describe, expect, test } from "vitest";
import { packRows } from "../fromRows.js";
import { readRows, runRows } from "../tests/fixtures.js";
import { createSetIntersection } from "./setIntersection.js";

/**
 * @param {import("../../../spec/transform.js").SetIntersectionParams} params
 * @param {Record<string, unknown>[]} data
 */
function transform(params, data) {
    return runRows(createSetIntersection(params), data);
}

describe("SetIntersection transform", () => {
    test("keeps the first spelling of a numeric set shared by both zeros", () => {
        const rows = transform(
            { type: "setIntersection", element: "element", set: "set" },
            [
                { element: "A", set: -0 },
                { element: "A", set: 0 },
            ]
        );
        expect(rows.map((row) => row.set)).toEqual([-0]);
    });

    test("computes sparse exact-membership profiles in stable input order", () => {
        const input = [
            { element: "A", set: "School" },
            { element: "B", set: "School" },
            { element: "A", set: "Blue Hair" },
            { element: "A", set: "School" },
            { element: "C", set: "Evil" },
        ];

        expect(
            transform(
                { type: "setIntersection", element: "element", set: "set" },
                input
            )
        ).toEqual([
            {
                profileKey: "110",
                profileSize: 1,
                profileDegree: 2,
                set: "School",
                setIndex: 0,
                member: true,
            },
            {
                profileKey: "110",
                profileSize: 1,
                profileDegree: 2,
                set: "Blue Hair",
                setIndex: 1,
                member: true,
            },
            {
                profileKey: "110",
                profileSize: 1,
                profileDegree: 2,
                set: "Evil",
                setIndex: 2,
                member: false,
            },
            {
                profileKey: "100",
                profileSize: 1,
                profileDegree: 1,
                set: "School",
                setIndex: 0,
                member: true,
            },
            {
                profileKey: "100",
                profileSize: 1,
                profileDegree: 1,
                set: "Blue Hair",
                setIndex: 1,
                member: false,
            },
            {
                profileKey: "100",
                profileSize: 1,
                profileDegree: 1,
                set: "Evil",
                setIndex: 2,
                member: false,
            },
            {
                profileKey: "001",
                profileSize: 1,
                profileDegree: 1,
                set: "School",
                setIndex: 0,
                member: false,
            },
            {
                profileKey: "001",
                profileSize: 1,
                profileDegree: 1,
                set: "Blue Hair",
                setIndex: 1,
                member: false,
            },
            {
                profileKey: "001",
                profileSize: 1,
                profileDegree: 1,
                set: "Evil",
                setIndex: 2,
                member: true,
            },
        ]);
    });

    test("supports dense membership and emits the degree-zero profile", () => {
        const input = [
            { element: 1, set: "A", included: 1 },
            { element: 1, set: "B", included: 0 },
            { element: 1, set: "C", included: false },
            { element: 2, set: "A", included: true },
            { element: 2, set: "B", included: false },
            { element: 2, set: "C", included: 0 },
            { element: 3, set: "A", included: false },
            { element: 3, set: "B", included: 0 },
            { element: 3, set: "C", included: false },
        ];

        expect(
            transform(
                {
                    type: "setIntersection",
                    element: "element",
                    set: "set",
                    membership: "included",
                },
                input
            )
        ).toEqual([
            {
                profileKey: "100",
                profileSize: 2,
                profileDegree: 1,
                set: "A",
                setIndex: 0,
                member: true,
            },
            {
                profileKey: "100",
                profileSize: 2,
                profileDegree: 1,
                set: "B",
                setIndex: 1,
                member: false,
            },
            {
                profileKey: "100",
                profileSize: 2,
                profileDegree: 1,
                set: "C",
                setIndex: 2,
                member: false,
            },
            {
                profileKey: "000",
                profileSize: 1,
                profileDegree: 0,
                set: "A",
                setIndex: 0,
                member: false,
            },
            {
                profileKey: "000",
                profileSize: 1,
                profileDegree: 0,
                set: "B",
                setIndex: 1,
                member: false,
            },
            {
                profileKey: "000",
                profileSize: 1,
                profileDegree: 0,
                set: "C",
                setIndex: 2,
                member: false,
            },
        ]);
    });

    test("rejects an empty membership field name", () => {
        expect(() =>
            transform(
                {
                    type: "setIntersection",
                    element: "element",
                    set: "set",
                    membership: "",
                },
                [{ element: "A", set: "S", "": false }]
            )
        ).toThrow(/membership.*non-empty field/);
    });

    test("uses collision-free compound element identifiers", () => {
        const input = [
            { first: "x|y", second: "z", set: "A" },
            { first: "x", second: "y|z", set: "B" },
        ];

        expect(
            transform(
                {
                    type: "setIntersection",
                    element: ["first", "second"],
                    set: "set",
                },
                input
            ).map(({ profileKey, profileSize }) => ({
                profileKey,
                profileSize,
            }))
        ).toEqual([
            { profileKey: "10", profileSize: 1 },
            { profileKey: "10", profileSize: 1 },
            { profileKey: "01", profileSize: 1 },
            { profileKey: "01", profileSize: 1 },
        ]);
    });

    test("rejects conflicting duplicate memberships", () => {
        expect(() =>
            transform(
                {
                    type: "setIntersection",
                    element: "element",
                    set: "set",
                    membership: "included",
                },
                [
                    { element: "A", set: "S", included: true },
                    { element: "A", set: "S", included: false },
                ]
            )
        ).toThrow(/Conflicting membership/);
    });

    test.each([null, undefined, 2, "1", Number.NaN, Infinity])(
        "rejects invalid membership value %s",
        (included) => {
            expect(() =>
                transform(
                    {
                        type: "setIntersection",
                        element: "element",
                        set: "set",
                        membership: "included",
                    },
                    [{ element: "A", set: "S", included }]
                )
            ).toThrow(/membership field/);
        }
    );

    test.each([
        [null, "S"],
        [{}, "S"],
        [Number.NaN, "S"],
        ["A", null],
        ["A", {}],
        ["A", Infinity],
    ])("rejects invalid element or set values", (element, set) => {
        expect(() =>
            transform(
                { type: "setIntersection", element: "element", set: "set" },
                [{ element, set }]
            )
        ).toThrow(/field must contain finite scalar values/);
    });

    test("keeps conflicting memberships separate across un-faceted files", () => {
        const operator = createSetIntersection({
            type: "setIntersection",
            element: "element",
            set: "set",
            membership: "included",
        });
        const firstFile = { url: "first" };
        const secondFile = { url: "second" };
        const blocks = [
            packRows([{ element: "A", set: "S", included: true }], firstFile),
            packRows([{ element: "B", set: "S", included: true }], firstFile),
            packRows([{ element: "A", set: "S", included: false }], secondFile),
        ];
        const result = operator.run([{ key: null, blocks }], {}, {});

        expect(readRows(result)).toMatchObject([
            { profileKey: "1", profileSize: 2 },
            { profileKey: "0", profileSize: 1 },
        ]);
        expect(result[0].blocks.map(({ file }) => file)).toEqual([
            firstFile,
            secondFile,
        ]);
    });

    test("combines memberships across files within each facet", () => {
        const operator = createSetIntersection({
            type: "setIntersection",
            element: "element",
            set: "set",
        });
        const first = packRows([{ element: "x", set: "first" }], "first");
        const second = packRows([{ element: "x", set: "second" }], "second");
        const result = operator.run(
            [
                { key: ["A"], blocks: [first, second] },
                { key: ["B"], blocks: [second] },
            ],
            {},
            {}
        );

        expect(
            result.map((facet) =>
                readRows([facet]).map(({ profileKey }) => profileKey)
            )
        ).toEqual([["11", "11"], ["1"]]);

        expect(runRows(operator, [{ element: "next", set: "third" }])).toEqual([
            {
                profileKey: "1",
                profileSize: 1,
                profileDegree: 1,
                set: "third",
                setIndex: 0,
                member: true,
            },
        ]);
    });
});

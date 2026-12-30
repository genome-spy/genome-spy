// @ts-check
import { afterEach, describe, expect, test, vi } from "vitest";
import createFunction, { analyzeExpression } from "./expression.js";
import ViewParamRuntime from "../paramRuntime/viewParamRuntime.js";
import { bindExpression } from "../paramRuntime/expressionRef.js";

test.each(["datum.labelWidth + 10", 'datum["labelWidth"] + 10'])(
    "validates static datum fields in %s for each evaluator",
    (expr) => {
        const expression = createFunction(expr);
        expect(() => createFunction(expr)({ other: 2 })).toThrow(
            'Invalid field "labelWidth". Available fields or properties: other'
        );
        expect(expression({ labelWidth: 2 })).toBe(12);
        const snapshot = expression.createEvaluator({});
        expect(() => snapshot({ other: 2 })).toThrow(
            'Invalid field "labelWidth"'
        );
        expect(createFunction(expr)({ labelWidth: undefined })).toBeNaN();
    }
);

test("decodes bracket field literals and validates every row", () => {
    const expression = createFunction('datum["label\\u0057idth"] + 10');
    expect(expression({ labelWidth: 2 })).toBe(12);
    expect(() => expression({})).toThrow('Invalid field "labelWidth"');
});

test("requires fields used in guards but permits undefined values", () => {
    const expr = "isDefined(datum.width) ? datum.width + 10 : 10";
    expect(createFunction(expr)({ width: undefined })).toBe(10);
    expect(() => createFunction(expr)({})).toThrow('Invalid field "width"');
});

test("leaves computed keys and nested properties unchecked", () => {
    expect(
        createFunction("datum[key]", { key: "missing" })({})
    ).toBeUndefined();
    expect(
        createFunction("datum.record.missing")({ record: {} })
    ).toBeUndefined();
});

describe("invariant expressions in block loops", () => {
    afterEach(() => vi.restoreAllMocks());

    test("leaves ignored arguments to Vega helpers unevaluated", () => {
        // length only consumes its first argument, so no scale is bound.
        const formula = createFunction(
            "length('abc', span(range('x'))) + hypot(d, 4)"
        ).createBlockEvaluator("formula");
        expect(formula({ d: 3 }, 2, undefined)).toEqual(Float64Array.of(8, 8));
    });

    test("reuses nested math only for primitive bindings and reached branches", () => {
        const formula = createFunction(
            "datum > 0 ? datum + sqrt(hypot(width * 2, height)) : 0"
        ).createBlockEvaluator("formula");
        const sqrt = vi.spyOn(Math, "sqrt");
        const inputs = { width: 7.5, height: 20 };
        formula(inputs, 1, undefined);
        expect(sqrt).not.toHaveBeenCalled();
        const result = formula(inputs, 3, undefined);
        expect(sqrt).toHaveBeenCalledTimes(1);
        expect(result).toEqual(Float64Array.of(0, 6, 7));

        let n = 0;
        const width = { valueOf: () => ++n };
        const output = formula({ width, height: 0 }, 3, undefined);
        expect(output).toEqual(Float64Array.of(0, 1 + Math.sqrt(2), 4));
    });

    test("keeps dynamic property reads and volatile arguments inside the loop", () => {
        let n = 0;
        const options = {
            get size() {
                return ++n;
            },
        };
        const formula = createFunction(
            "hypot(options.size) + hypot(random())"
        ).createBlockEvaluator("formula");
        const random = vi.spyOn(Math, "random").mockReturnValue(0);
        expect(formula({ options }, 3, undefined)).toEqual(
            Float64Array.of(1, 2, 3)
        );
        expect(random).toHaveBeenCalledTimes(3);
    });

    test("reuses a range span across rows and refreshes it for each block", () => {
        const x = createFakeScaleResolution([0, 1]);
        const reads = vi.spyOn(x, "getScale");
        const helpers = {};
        // Column lowering uses datum as the physical row index.
        const formula = createFunction(
            "values[datum] * (span(range('x')) / width) + offset",
            helpers,
            { resolveScaleResolution: () => x }
        ).createBlockEvaluator("formula");
        const inputs = { ...helpers, values: [1, 2, 3], width: 5, offset: 1 };
        expect(formula(inputs, 3, undefined)).toEqual(Float64Array.of(3, 5, 7));
        expect(reads).toHaveBeenCalledTimes(1);

        x.setRange([12, 0]);
        const selected = formula(
            { ...inputs, width: 4, offset: 2 },
            3,
            Uint32Array.of(2, 0)
        );
        expect(selected[0]).toBe(-1);
        expect(selected[2]).toBe(-7);
        expect(1 in selected).toBe(false);
        expect(reads).toHaveBeenCalledTimes(2);
    });

    test("reads each viewport domain only when reached by a selected row", () => {
        const x = createFakeScaleResolution([1, 2]);
        const y = createFakeScaleResolution([0, 1]);
        const readX = vi.spyOn(x, "getDomain");
        const readY = vi.spyOn(y, "getDomain");
        const helpers = {};
        const filter = createFunction(
            "inrange(xs[datum], domain('x')) && inrange(ys[datum], domain('y'))",
            helpers,
            { resolveScaleResolution: (channel) => (channel === "x" ? x : y) }
        ).createBlockEvaluator("filter");
        const inputs = { ...helpers, xs: [0, 1, 2], ys: [0, 2, 1] };
        expect(filter(inputs, 3, new Uint32Array())).toHaveLength(0);
        expect(readX).not.toHaveBeenCalled();
        expect(filter(inputs, 3, Uint32Array.of(0))).toHaveLength(0);
        expect(readY).not.toHaveBeenCalled();

        expect(filter(inputs, 3, undefined)).toEqual(Uint32Array.of(2));
        expect(readX).toHaveBeenCalledTimes(2);
        expect(readY).toHaveBeenCalledTimes(1);
        y.setDomain([2, 1]);
        expect(filter(inputs, 3, Uint32Array.of(2, 1))).toEqual(
            Uint32Array.of(2, 1)
        );
    });

    test("preserves escaping snapshots and volatile arguments", () => {
        const x = createFakeScaleResolution([0, 1]);
        vi.spyOn(x, "getDomain").mockImplementation(() => [0, 1]);
        /** @type {Record<string, unknown>} */
        const helpers = {};
        const formula = createFunction(
            "[domain('x'), span(domain('x', random())), zoomLevel('x')]",
            helpers,
            { resolveScaleResolution: () => x }
        ).createBlockEvaluator("formula");
        const zoom = vi.spyOn(x, "getZoomLevel");
        const random = vi.spyOn(Math, "random");
        const rows = /** @type {unknown[][]} */ (
            formula(helpers, 2, undefined)
        );
        expect(random).toHaveBeenCalledTimes(2);
        expect(rows[0][0]).not.toBe(rows[1][0]);
        expect(zoom).toHaveBeenCalledTimes(1);
    });

    test("distinguishes a bound extent from a row-dependent band step", () => {
        const x = createFakeScaleResolution([0, 1]);
        x.getScale().step = () => 5;
        const reads = vi.spyOn(x, "getScale");
        const helpers = {};
        const formula = createFunction(
            "bandstep('x', max(0, width - 1)) + bandstep('x', extents[datum])",
            helpers,
            { resolveScaleResolution: () => x }
        ).createBlockEvaluator("formula");
        const inputs = { ...helpers, width: 0, extents: [0, 10] };
        expect(formula(inputs, 2, undefined)).toEqual(Float64Array.of(0, 5));
        expect(reads).toHaveBeenCalledTimes(3);
        inputs.width = 10;
        expect(formula(inputs, 2, undefined)).toEqual(Float64Array.of(5, 10));
    });

    test("reports a scale error only when the branch is taken", () => {
        const x = createFakeScaleResolution([0, 1]);
        const helpers = {};
        const expr = "if(datum > 0, bandstep('x', width), 0)";
        const formula = createFunction(expr, helpers, {
            resolveScaleResolution: () => x,
        }).createBlockEvaluator("formula");
        const inputs = { ...helpers, width: 10 };
        expect(formula(inputs, 1, undefined)).toEqual(Float64Array.of(0));
        expect(() => formula(inputs, 2, undefined)).toThrow(
            "Error evaluating expression: " + expr
        );
    });
});

describe("expression helpers", () => {
    test("sign preserves signed zero and NaN", () => {
        const sign = createFunction("sign(datum.value)");
        expect(sign({ value: 3 })).toBe(1);
        expect(sign({ value: -2 })).toBe(-1);
        expect(sign({ value: 0 })).toBe(0);
        expect(sign({ value: -0 })).toBe(-0);
        expect(sign({ value: NaN })).toBeNaN();
    });

    test.each([
        ["formatUnit(250, 'bp')", "250 bp"],
        ["formatUnit(12500, 'bp')", "12.5 kb"],
        ["formatUnit(0.5, 'bp')", "0.5 bp"],
        ["formatUnit(999500, 'bp', 3)", "1 Mb"],
        ["formatUnit(12500, 'bp', 0)", "10 kb"],
        ["formatUnit(1500, 'm')", "1.5 km"],
        ["formatUnit(-0.0000025, 'm')", "−2.5 µm"],
        ["formatUnit(0, 's')", "0 s"],
        ["formatUnit(1 / 0, 'm')", "Infinity m"],
    ])("evaluates %s as %s", (expr, expected) => {
        expect(createFunction(expr)()).toBe(expected);
    });

    test("computes nicely rounded tick steps", () => {
        expect(createFunction("tickStep(0, 12000000, 2)")()).toBe(5000000);
        expect(createFunction("tickStep(0, 3000000, 2)")()).toBe(2000000);
        expect(createFunction("tickStep(0, 0.8, 2)")()).toBe(0.5);
        expect(createFunction("tickStep(10, 0, 2)")()).toBe(-5);
    });

    test("analyzes scale helpers and referenced globals", () => {
        expect(analyzeExpression("width * scale('x', step)")).toEqual({
            usesScaleHelper: true,
            globals: ["width", "step"],
        });
        expect(analyzeExpression("domain('y')[offset]")).toEqual({
            usesScaleHelper: true,
            globals: ["offset"],
        });
        expect(analyzeExpression("zoomLevel() * zoomLevel('x')")).toEqual({
            usesScaleHelper: true,
            globals: [],
        });
        expect(analyzeExpression("datum.value + scaleFactor")).toEqual({
            usesScaleHelper: false,
            globals: ["scaleFactor"],
        });
    });

    test("supports Vega sequence helpers missing from vega-expression", () => {
        // These expressions exercise helpers that the installed dependency
        // does not expose directly.
        expect(createFunction("indexof('zscore_10p', 'zscore_')")()).toBe(0);
        expect(createFunction("lastindexof('banana', 'an')")()).toBe(3);
        expect(createFunction("join([1, 2, 3], '-')")()).toBe("1-2-3");
        expect(createFunction("reverse([1, 2, 3])")()).toEqual([3, 2, 1]);
        expect(createFunction("reverse('ACGT')")()).toBe("TGCA");
        // Array.from prevents splitting a Unicode code point into surrogates.
        expect(createFunction("reverse('A😀C')")()).toBe("C😀A");
        expect(createFunction("slice([1, 2, 3, 4], 1, 3)")()).toEqual([2, 3]);
        expect(createFunction("center([2, 7])")()).toBe(4.5);
        expect(createFunction("span([2, 7])")()).toBe(5);
    });

    test("compact removes missing values and empty strings from a copy", () => {
        const compact = createFunction("compact(datum.values)");
        const values = Object.freeze([null, 0, "", false, undefined, ".", NaN]);
        expect(compact({ values })).toEqual([0, false, "."]);
        expect(compact({ values: Float32Array.of(NaN, 0, 3) })).toEqual(
            Float32Array.of(0, 3)
        );
    });

    test("unique keeps first occurrences, including missing values", () => {
        const unique = createFunction("unique(datum.values)");
        const values = Object.freeze([
            "B",
            null,
            "A",
            "B",
            undefined,
            null,
            "",
        ]);
        expect(unique({ values })).toEqual(["B", null, "A", undefined, ""]);

        const typed = Float32Array.of(NaN, -0, NaN, 0, 3);
        expect(unique({ values: typed })).toStrictEqual(
            Float32Array.of(NaN, -0, 3)
        );
        expect(typed).toEqual(Float32Array.of(NaN, -0, NaN, 0, 3));
    });

    test("coalesce accepts falsy values and treats arrays as single values", () => {
        const first = createFunction(
            "coalesce(null, undefined, NaN, datum.value, 42)"
        );
        for (const value of [0, false, "", [null, 1]]) {
            expect(first({ value })).toBe(value);
        }
        expect(createFunction("coalesce()")()).toBeUndefined();
        expect(createFunction("coalesce(null, NaN)")()).toBeUndefined();
    });

    test("coalesce skips fallback reads but retains dependencies and field checks", () => {
        const read = vi.fn(() => "A");
        const label = createFunction(
            "coalesce(info.title, fallback, datum.extra.name)",
            {
                info: {
                    get title() {
                        return read();
                    },
                },
                fallback: null,
            }
        );
        expect(label.globals).toEqual(["info", "fallback"]);
        expect(label({ extra: null })).toBe("A");
        expect(read).toHaveBeenCalledTimes(1);
        expect(() => label({})).toThrow('Invalid field "extra"');
    });

    test("coalesce short-circuits per row in optimized block expressions", () => {
        const formula = createFunction(
            "coalesce(values[datum], coalesce(hypot(3, 4), join(null)))"
        ).createBlockEvaluator("formula");
        expect(formula({ values: [0, null, 2] }, 3, undefined)).toEqual(
            Float64Array.of(0, 5, 2)
        );
    });

    test("joins distinct nonempty label parts", () => {
        const label = createFunction(
            "join(unique(compact([datum.gene, datum.transcript, datum.score])), ' / ')"
        );
        expect(label({ gene: "HBB", transcript: null, score: 0 })).toBe(
            "HBB / 0"
        );
        expect(label({ gene: "HBB", transcript: "HBB", score: 0 })).toBe(
            "HBB / 0"
        );
        expect(label({ gene: "", transcript: null, score: NaN })).toBe("");
    });

    test("sorts a copy with nulls before NaN and numbers", () => {
        const values = Object.freeze([10, NaN, 2, null]);
        const sort = createFunction("sort(datum.values)");
        expect(sort({ values })).toEqual([null, NaN, 2, 10]);
    });

    test("matches Vega null and undefined handling for sequence helpers", () => {
        expect(() => createFunction("join(null)")()).toThrow(
            "Cannot read properties of null"
        );
        expect(() => createFunction("indexof(undefined, 'a')")()).toThrow(
            "Cannot read properties of null"
        );
        expect(() => createFunction("lastindexof(null, 'a')")()).toThrow(
            "Cannot read properties of null"
        );
        expect(() => createFunction("reverse(undefined)")()).toThrow(
            "Cannot read properties of null"
        );
        expect(() => createFunction("slice(null, 0)")()).toThrow(
            "Cannot read properties of null"
        );
        expect(() => createFunction("sort(undefined)")()).toThrow(
            "Cannot read properties of null"
        );
    });

    test("exposes GenomeSpy expression helpers", () => {
        expect(
            createFunction("mapHasKey(map, 'a')", {
                map: new Map([["a", 1]]),
            })()
        ).toBe(true);
        expect(createFunction("isDefined(undefined)")()).toBe(false);
        expect(createFunction("isDefined(null)")()).toBe(true);
        expect(createFunction("isValid(NaN)")()).toBe(false);
        expect(createFunction("isValid(42)")()).toBe(true);
    });

    test("converts BED RGB values and defaults missing colors to null", () => {
        const expression = createFunction("bedColor(datum.itemRgb)");
        expect(expression({ itemRgb: "255,16,1" })).toBe("#ff1001");
        expect(expression({ itemRgb: "0,0,0" })).toBe("#000000");
        expect(expression({ itemRgb: 0 })).toBe("#000000");
        expect(expression({ itemRgb: 1 })).toBe("#000001");
        expect(expression({ itemRgb: "16646144" })).toBe("#fe0000");
        expect(expression({ itemRgb: 0xffffff })).toBe("#ffffff");
        expect(createFunction("bedColor(undefined)")()).toBeNull();
    });

    test.each([
        "",
        "1,2",
        "1,2,3,4",
        "1.5,2,3",
        "256,2,3",
        "-1,2,3",
        -1,
        1.5,
        0x1000000,
        "0xff",
        "1e2",
    ])("rejects malformed BED color %j even with a fallback", (itemRgb) => {
        const expression = createFunction(
            "bedColor(datum.itemRgb, 'steelblue')"
        );
        expect(() => expression({ itemRgb })).toThrow(
            "bedColor() expected a 24-bit RGB integer"
        );
    });

    test("rejects an invalid CSS fallback when used", () => {
        expect(() => createFunction("bedColor(null, '1,2,3')")()).toThrow(
            'bedColor() expected a CSS fallback color, got "1,2,3".'
        );
    });

    test("matches Vega's inrange helper", () => {
        expect(createFunction("inrange(2, [2, 5])")()).toBe(true);
        expect(createFunction("inrange(5, [2, 5])")()).toBe(true);
        expect(createFunction("inrange(2, [5, 2])")()).toBe(true);
        expect(createFunction("inrange(5, [5, 2])")()).toBe(true);
        expect(createFunction("inrange(2, [2, 5], false, true)")()).toBe(false);
        expect(createFunction("inrange(5, [2, 5], true, false)")()).toBe(false);
    });

    test("supports scale helpers with reactive scale dependencies", () => {
        const resolution = createFakeScaleResolution(
            [1, 5],
            (value) => value * 2
        );
        const expr = bindExpression("domain('x')", () => undefined, {
            resolveScaleResolution: (channel) =>
                channel == "x" ? resolution : undefined,
        }).expression;
        const snapshot = expr.createSnapshotEvaluator();

        let calls = 0;
        const unsubscribe = expr.subscribe(() => {
            calls += 1;
        });

        expect(expr()).toEqual([1, 5]);
        expect(snapshot()).toEqual([1, 5]);

        resolution.setDomain([2, 6]);
        expect(calls).toBe(1);
        expect(expr()).toEqual([2, 6]);
        expect(snapshot()).toEqual([2, 6]);

        unsubscribe();
    });

    test("supports scale and invert helpers", () => {
        const resolution = createFakeScaleResolution(
            [0, 10],
            (value) => value * 3
        );
        const expr = createFunction(
            "[scale('x', 2), invert('x', 6), range('x')]",
            {},
            {
                resolveScaleResolution: (channel) =>
                    channel == "x" ? resolution : undefined,
            }
        );

        expect(expr()).toEqual([6, 2, [0, 10]]);
    });

    test("supports bandwidth helper with reactive scale dependencies", () => {
        const resolution = createFakeScaleResolution(["a", "b"]);
        const expr = bindExpression("bandwidth('y')", () => undefined, {
            resolveScaleResolution: (channel) =>
                channel == "y" ? resolution : undefined,
        }).expression;

        let calls = 0;
        const unsubscribe = expr.subscribe(() => {
            calls += 1;
        });

        expect(expr()).toBe(5);

        resolution.setRange([0, 20]);
        expect(calls).toBe(1);
        expect(expr()).toBe(10);

        resolution.setDomain(["a", "b", "c", "d"]);
        expect(calls).toBe(2);
        expect(expr()).toBe(5);

        unsubscribe();
    });

    test("supports linearize helper", () => {
        const resolution = createFakeScaleResolution(
            [0, 10],
            (value) => value * 3,
            (value) =>
                typeof value == "number" ? value : value.chromOffset + value.pos
        );
        const expr = createFunction(
            "linearize('x', datum.value)",
            {},
            {
                resolveScaleResolution: (channel) =>
                    channel == "x" ? resolution : undefined,
            }
        );

        expect(expr({ value: 5 })).toBe(5);
        expect(expr({ value: { chromOffset: 100, pos: 7 } })).toBe(107);
        expect(expr({ value: null })).toBeNull();
    });

    test("supports automatic and channel-specific zoom levels", () => {
        const noAxes = createFunction("zoomLevel()");
        expect(noAxes()).toBe(1);
        expect(noAxes.scaleBindings.has("zoomLevel")).toBe(true);

        const x = createFakeScaleResolution([0, 10]);
        const y = createFakeScaleResolution([0, 10]);
        const resolveScaleResolution = (/** @type {string} */ channel) =>
            channel == "x" ? x : channel == "y" ? y : undefined;
        const automatic = bindExpression("zoomLevel()", () => undefined, {
            resolveScaleResolution,
        }).expression;
        const explicit = bindExpression("zoomLevel('x')", () => undefined, {
            resolveScaleResolution,
        }).expression;

        let calls = 0;
        automatic.subscribe(() => {
            calls += 1;
        });

        expect(automatic()).toBe(1);
        expect(explicit()).toBe(1);

        x.setZoomLevel(4);
        y.setZoomLevel(9);

        expect(automatic()).toBe(6);
        expect(explicit()).toBe(4);
        expect(calls).toBe(2);
    });

    test("validates zoom level channels statically", () => {
        const resolution = createFakeScaleResolution([0, 10]);
        const options = {
            resolveScaleResolution: (/** @type {string} */ channel) =>
                channel == "x" ? resolution : undefined,
        };

        expect(createFunction("zoomLevel()", {}, options)()).toBe(1);
        expect(() => createFunction("zoomLevel(channel)", {}, options)).toThrow(
            'Scale helper "zoomLevel" requires a literal channel name.'
        );
        expect(() =>
            createFunction("zoomLevel('x', 'y')", {}, options)
        ).toThrow(
            'Scale helper "zoomLevel" accepts zero arguments or one literal channel name.'
        );
        expect(() => createFunction("zoomLevel('y')", {}, options)).toThrow(
            'Unknown scale channel "y" in expression helper "zoomLevel".'
        );
    });
});

/**
 * @param {any[]} initialDomain
 * @param {(value: number) => number} [scaleFn]
 * @param {(value: any) => number} [fromComplex]
 * @returns {any}
 */
function createFakeScaleResolution(
    initialDomain,
    scaleFn = (value) => value,
    fromComplex
) {
    let domain = initialDomain;
    let range = [0, 10];
    const runtime = new ViewParamRuntime();
    const domainRef = runtime.signal("domain", domain);
    const mapping = runtime.signal("mapping revision", 0);
    const configuration = runtime.signal("configuration revision", 0);
    const zoomLevel = runtime.signal("zoom level", 1);

    return {
        getDomainRef: () => domainRef,
        getMappingRef: () => mapping,
        getConfigurationRef: () => configuration,
        getZoomLevelRef: () => zoomLevel,
        getZoomLevel: () => zoomLevel.get(),
        getDomain() {
            return domain;
        },
        getScale() {
            return Object.assign(scaleFn, {
                range: () => range,
                invert: (/** @type {number} */ value) => value / 3,
                bandwidth: () => (range[1] - range[0]) / domain.length,
            });
        },
        fromComplex(/** @type {any} */ value) {
            return fromComplex ? fromComplex(value) : value;
        },
        setDomain(/** @type {number[]} */ nextDomain) {
            domain = nextDomain;
            domainRef.set(domain);
            mapping.set(mapping.get() + 1);
        },
        setRange(/** @type {number[]} */ nextRange) {
            range = nextRange;
            mapping.set(mapping.get() + 1);
        },
        setZoomLevel(/** @type {number} */ nextZoomLevel) {
            zoomLevel.set(nextZoomLevel);
        },
    };
}

test("distinguishes literal datum roots from property names and dynamic access", () => {
    const expression = createFunction(
        'datum["a.b"] + datum.record[key] + selected.datum.score + datum[2]'
    );
    expect(expression.datumRoots).toEqual(new Set(["a.b", "record", "2"]));
    expect(createFunction("selected.datum.score").datumRoots).toEqual(
        new Set()
    );
    expect(createFunction("datum[key] + datum.x").datumRoots).toBe("*");
    expect(createFunction("isObject(datum)").datumRoots).toBe("*");
});

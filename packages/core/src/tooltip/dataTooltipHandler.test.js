// @vitest-environment jsdom
import { scaleOrdinal } from "d3-scale";
import { render } from "lit";
import { expect, test } from "vitest";
import {
    createConditionalBranches,
    createSimpleOrConditionalEncoder,
} from "../encoder/encoder.js";
import ViewParamRuntime from "../paramRuntime/viewParamRuntime.js";
import { createIntervalSelection } from "../selection/selection.js";
import { createHeadlessEngine } from "../view/testUtils.js";
import UnitView from "../view/unitView.js";
import dataTooltipHandler from "./dataTooltipHandler.js";

/**
 * @param {import("lit").TemplateResult | string | HTMLElement | undefined} content
 */
function toContainer(content) {
    const container = document.createElement("div");
    if (content) {
        render(content, container);
    }
    return container;
}

test("Renders genomic rows first and hides redundant default rows", async () => {
    const datum = {
        chrom: "chr1",
        start: 10,
        score: 5,
    };

    const mark = /** @type {any} */ ({
        encoders: {},
        encoding: {},
        unitView: {
            getTitleText: () => "",
        },
    });

    const context = {
        genomicRows: [{ key: "locus", value: "chr1:11" }],
        hiddenRowKeys: ["chrom", "start"],
    };

    const content = await dataTooltipHandler(
        datum,
        mark,
        undefined,
        /** @type {any} */ (context)
    );
    const container = toContainer(content);

    const keys = Array.from(container.querySelectorAll("th")).map((el) =>
        el.textContent?.trim()
    );
    expect(keys).toEqual(["locus", "score"]);
});

test("Falls back to datum flattening when no context is provided", async () => {
    const datum = {
        sample: "S1",
        nested: { value: 42 },
        _internal: "skip",
    };

    const mark = /** @type {any} */ ({
        encoders: {},
        encoding: {},
        unitView: {
            getTitleText: () => "",
        },
    });

    const content = await dataTooltipHandler(datum, mark);
    const container = toContainer(content);

    const keys = Array.from(container.querySelectorAll("th")).map((el) =>
        el.textContent?.trim()
    );
    expect(keys).toEqual(["sample", "nested.value"]);
});

test("Preserves full sample names in the default tooltip", async () => {
    const longText = "Primary T helper cells from peripheral blood";
    const mark = /** @type {any} */ ({
        encoders: {},
        encoding: { sample: { field: "cellType" } },
        unitView: { getTitleText: () => "" },
    });
    const content = await dataTooltipHandler(
        { cellType: longText, note: longText },
        mark
    );
    const values = Array.from(
        toContainer(content).querySelectorAll("td"),
        (el) => el.textContent.trim()
    );
    expect(values).toEqual([longText, "Primary T helper cells from pe"]);
});

test("Keeps explicitly requested fields even when genomic rows hide duplicates", async () => {
    const datum = {
        chrom: "chr1",
        start: 10,
        score: 5,
        seq: "ACTG",
        qual: "IIII",
    };

    const mark = /** @type {any} */ ({
        encoders: {},
        encoding: {},
        unitView: {
            getTitleText: () => "",
        },
    });

    const context = {
        genomicRows: [{ key: "Coordinate", value: "chr1:11" }],
        hiddenRowKeys: ["chrom", "start"],
        tooltipRows: [
            { key: "chrom", value: "chr1", sourceField: "chrom" },
            { key: "Score", value: 5, sourceField: "score" },
        ],
    };

    const content = await dataTooltipHandler(
        datum,
        mark,
        undefined,
        /** @type {any} */ (context)
    );
    const container = toContainer(content);

    const keys = Array.from(container.querySelectorAll("th")).map((el) =>
        el.textContent?.trim()
    );
    expect(keys).toEqual(["Coordinate", "chrom", "Score"]);
});

/**
 * @param {string | null} color
 * @param {string} [path]
 */
function categoryMark(color, path = "category") {
    const accessor = { constant: false, fields: [path] };
    const fill = Object.assign(() => color, { branches: [{ accessor }] });
    return /** @type {any} */ ({
        encoders: { fill },
        encoding: {},
        unitView: { getTitleText: () => "" },
    });
}

test("matches the source field behind a custom tooltip label", async () => {
    const content = await dataTooltipHandler(
        { category: "A" },
        categoryMark("red"),
        undefined,
        {
            tooltipRows: [
                { key: "Category label", value: "A", sourceField: "category" },
            ],
        }
    );
    const container = toContainer(content);
    expect(container.querySelector("th").textContent.trim()).toBe(
        "Category label"
    );
    expect(container.querySelector(".color-legend")).not.toBeNull();
});

test("matches bracket notation against a flattened field", async () => {
    const content = await dataTooltipHandler(
        { category: "A" },
        categoryMark("red", "['category']")
    );
    expect(toContainer(content).querySelector(".color-legend")).not.toBeNull();
});

test("outlines an unmapped value and omits the swatch for a missing value", async () => {
    const mark = categoryMark(null);
    const present = await dataTooltipHandler({ category: "C" }, mark);
    const missing = await dataTooltipHandler({ category: null }, mark);
    expect(
        toContainer(present).querySelector(".color-legend-unmapped")
    ).not.toBeNull();
    expect(toContainer(missing).querySelector(".color-legend")).toBeNull();
});

test("Uses the active conditional color branch for point tooltip legends", async () => {
    const datum = {
        Species: "Gentoo",
        "Beak Length (mm)": 47,
        "Beak Depth (mm)": 17,
    };

    const colorDomain = ["Chinstrap", "Adelie", "Gentoo"];
    const colorRange = ["#BF5CCA", "#FF6C02", "#0F7574"];

    /** @type {any} */
    const activeColorCondition = {
        param: "brush",
        field: "Species",
        type: "nominal",
        scale: {
            domain: colorDomain,
            range: colorRange,
        },
    };

    /** @type {import("../spec/channel.js").ColorDef} */
    const colorEncoding = {
        condition: activeColorCondition,
        value: "lightgrey",
    };

    const paramRuntime = new ViewParamRuntime();
    const setBrush = paramRuntime.allocateSetter(
        "brush",
        createIntervalSelection(["x", "y"])
    );
    setBrush({
        type: "interval",
        intervals: {
            x: [40, 50],
            y: [15, 20],
        },
    });

    const colorScale = Object.assign(
        scaleOrdinal().domain(colorDomain).range(colorRange),
        {
            type: "ordinal",
        }
    );

    const colorEncoder = createSimpleOrConditionalEncoder(
        createConditionalBranches(
            "color",
            colorEncoding,
            {
                x: {
                    field: "Beak Length (mm)",
                    type: "quantitative",
                },
                y: {
                    field: "Beak Depth (mm)",
                    type: "quantitative",
                },
                color: colorEncoding,
            },
            paramRuntime
        ),
        () => colorScale
    );

    const mark = /** @type {any} */ ({
        encoding: {
            x: {
                field: "Beak Length (mm)",
                type: "quantitative",
            },
            y: {
                field: "Beak Depth (mm)",
                type: "quantitative",
            },
            color: colorEncoding,
        },
        encoders: {
            color: colorEncoder,
        },
        getType: () => "point",
        unitView: {
            getTitleText: () => "",
            getEncodingScaleResolution: () => ({}),
            paramRuntime,
        },
    });

    const content = await dataTooltipHandler(datum, mark);
    const container = toContainer(content);
    const legends = Array.from(container.querySelectorAll(".color-legend"));

    expect(legends).toHaveLength(1);
    expect(legends[0].getAttribute("style")).toContain("#0F7574");
});

test("a shared scale labels different tooltip fields without replacing their data", async () => {
    const { view } = await createHeadlessEngine({
        data: { values: [{ name: 1, state: "1" }] },
        resolve: { scale: { color: "shared" } },
        scales: {
            color: {
                domain: [1, "1"],
                labelRange: ["Number", "Text"],
                range: ["red", "blue"],
            },
        },
        vconcat: [
            {
                mark: "rect",
                encoding: { color: { field: "name", type: "nominal" } },
            },
            {
                mark: "rect",
                encoding: {
                    color: { field: "state", type: "nominal" },
                    tooltip: [
                        { field: "state", title: "State" },
                        {
                            expr: "scaleLabel('color', datum.state)",
                            title: "Label",
                        },
                        { expr: "datum.state", title: "Raw" },
                    ],
                },
            },
        ],
    });
    const [a, b] = view.getDescendants().filter((v) => v instanceof UnitView);
    const datum = { name: 1, state: "1" };
    const first = toContainer(await dataTooltipHandler(datum, a.mark));
    const second = toContainer(await dataTooltipHandler(datum, b.mark));
    expect(first.querySelector("td").textContent.trim()).toBe("Number");
    expect(
        first.querySelector(".color-legend").getAttribute("style")
    ).toContain("red");
    expect(
        Array.from(second.querySelectorAll("td"), (cell) =>
            cell.textContent.trim()
        )
    ).toEqual(["Text", "Text", "1"]);
    expect(second.querySelectorAll(".color-legend")).toHaveLength(1);
    expect(
        second.querySelector("td .color-legend").getAttribute("style")
    ).toContain("blue");
    expect(datum).toEqual({ name: 1, state: "1" });
    view.disposeSubtree();
});

test.each([
    ["a\\.b", "['a.b']", "a.b"],
    ["a.b", "a['b']", "a\\.b"],
])(
    "matches configured tooltip paths for color field %s",
    async (field, same, other) => {
        // The two fields have the same value and flattened name but distinct paths.
        const datum = { "a.b": "A", a: { b: "A" } };
        const { view } = await createHeadlessEngine({
            data: { values: [datum] },
            mark: "rect",
            encoding: {
                color: {
                    field,
                    type: "nominal",
                    scale: {
                        domain: ["A"],
                        range: ["red"],
                        labelRange: ["Annotated"],
                    },
                },
                tooltip: [{ field: same }, { field: other }],
            },
        });
        if (!(view instanceof UnitView)) throw new Error("Expected unit view");
        const table = toContainer(await dataTooltipHandler(datum, view.mark));
        const [match, unrelated] = table.querySelectorAll("td");
        expect(match.textContent.trim()).toBe("Annotated");
        expect(match.querySelector(".color-legend")).not.toBeNull();
        expect(unrelated.textContent.trim()).toBe("A");
        expect(unrelated.querySelector(".color-legend")).toBeNull();
        view.disposeSubtree();
    }
);

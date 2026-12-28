import { describe, expect, test } from "vitest";
import AxisView from "./axisView.js";
import UnitView from "./unitView.js";
import View from "./view.js";
import { create } from "./testUtils.js";

/**
 * @param {import("./view.js").default} root
 * @param {import("../spec/axis.js").AxisOrient} orient
 */
function findAxisView(root, orient) {
    /** @type {AxisView} */
    let axisView;

    root.visit((view) => {
        if (view instanceof AxisView && view.axisProps.orient === orient) {
            axisView = view;
        }
    });

    if (!axisView) {
        throw new Error("Axis not found for orient " + orient);
    }

    return axisView;
}

/**
 * @param {import("../spec/view.js").ViewSpec} spec
 */
async function createRoot(spec) {
    return create(spec, View, { wrapRoot: true });
}

describe("axis config precedence", () => {
    test("configured titles replace only inferred titles", async () => {
        const root = await createRoot({
            data: { values: [{ score: 2 }] },
            config: { axisX: { title: "Position" }, axisY: { title: null } },
            mark: "point",
            encoding: {
                x: { field: "score", type: "quantitative" },
                y: { field: "score", type: "quantitative" },
            },
        });

        expect(findAxisView(root, "bottom").axisProps.title).toBe("Position");
        expect(findAxisView(root, "left").axisProps.title).toBeNull();
    });

    test("shared axes retain explicit titles when inference is disabled", async () => {
        const root = await createRoot({
            data: { values: [{ a: 1, b: 2 }] },
            config: { axis: { title: null } },
            resolve: {
                scale: { x: "shared", y: "shared" },
                axis: { x: "shared", y: "shared" },
            },
            vconcat: [
                {
                    mark: "point",
                    encoding: {
                        x: { field: "a", type: "quantitative", title: "Time" },
                        y: {
                            field: "b",
                            type: "quantitative",
                            axis: { title: "Score" },
                        },
                    },
                },
                {
                    mark: "point",
                    encoding: {
                        x: { field: "a", type: "quantitative" },
                        y: { field: "b", type: "quantitative" },
                    },
                },
            ],
        });

        expect(findAxisView(root, "bottom").axisProps.title).toBe("Time");
        expect(findAxisView(root, "left").axisProps.title).toBe("Score");
    });

    test("axis domain and ticks ignore configured rule opacity", async () => {
        const root = await createRoot({
            data: { values: [{ score: 2 }, { score: 5 }] },
            config: { rule: { opacity: 0.15 } },
            mark: "rule",
            encoding: {
                x: { value: 0 },
                x2: { value: 1 },
                y: { field: "score", type: "quantitative" },
            },
        });

        const axis = findAxisView(root, "left");
        /** @type {unknown[]} */
        const guideOpacities = [];
        axis.visit((view) => {
            if (
                view instanceof UnitView &&
                (view.name === "domain" || view.name === "ticks")
            ) {
                guideOpacities.push(view.mark.properties.opacity);
            }
        });

        expect(guideOpacities).toHaveLength(2);
        expect(guideOpacities).toEqual([1, 1]);
    });

    test("axis config buckets are applied", async () => {
        const root = await createRoot({
            data: { values: [{ x: 1, y: 2 }] },
            config: {
                axis: { tickColor: "blue" },
                axisX: { tickSize: 11 },
                axisBottom: { labelColor: "orange" },
                axisQuantitative: { domainColor: "pink" },
            },
            mark: "point",
            encoding: {
                x: { field: "x", type: "quantitative" },
                y: { field: "y", type: "quantitative" },
            },
        });

        const axis = findAxisView(root, "bottom");

        expect(axis.axisProps.tickColor).toBe("blue");
        expect(axis.axisProps.tickSize).toBe(11);
        expect(axis.axisProps.labelColor).toBe("orange");
        expect(axis.axisProps.domainColor).toBe("pink");
    });

    test("explicit axis properties override config", async () => {
        const root = await createRoot({
            data: { values: [{ x: 1, y: 2 }] },
            config: {
                axis: { tickColor: "blue" },
            },
            mark: "point",
            encoding: {
                x: {
                    field: "x",
                    type: "quantitative",
                    axis: { tickColor: "red" },
                },
                y: { field: "y", type: "quantitative" },
            },
        });

        const axis = findAxisView(root, "bottom");

        expect(axis.axisProps.tickColor).toBe("red");
    });

    test("axis style applies after axis buckets and before explicit props", async () => {
        const root = await createRoot({
            data: { values: [{ x: 1, y: 2 }] },
            config: {
                axis: { tickColor: "blue" },
                axisX: { tickSize: 11 },
                axisBottom: { labelColor: "orange" },
                style: {
                    emphasis: {
                        tickColor: "seagreen",
                        labelColor: "purple",
                        labelAngle: -25,
                        labelAlign: "right",
                        labelBaseline: "middle",
                    },
                    override: {
                        tickColor: "firebrick",
                        domainColor: "pink",
                    },
                },
            },
            mark: "point",
            encoding: {
                x: {
                    field: "x",
                    type: "quantitative",
                    axis: {
                        style: ["emphasis", "override"],
                    },
                },
                y: { field: "y", type: "quantitative" },
            },
        });

        const axis = findAxisView(root, "bottom");

        expect(axis.axisProps).toMatchObject({
            tickSize: 11,
            tickColor: "firebrick",
            labelColor: "purple",
            labelAngle: -25,
            labelAlign: "right",
            labelBaseline: "middle",
            domainColor: "pink",
        });

        const explicitRoot = await createRoot({
            data: { values: [{ x: 1, y: 2 }] },
            config: {
                style: {
                    emphasis: {
                        tickColor: "seagreen",
                        labelAlign: "right",
                        labelBaseline: "middle",
                    },
                },
            },
            mark: "point",
            encoding: {
                x: {
                    field: "x",
                    type: "quantitative",
                    axis: {
                        style: "emphasis",
                        tickColor: "black",
                        labelAlign: "left",
                        labelBaseline: "bottom",
                    },
                },
                y: { field: "y", type: "quantitative" },
            },
        });

        const explicitAxis = findAxisView(explicitRoot, "bottom");
        expect(explicitAxis.axisProps).toMatchObject({
            tickColor: "black",
            labelAlign: "left",
            labelBaseline: "bottom",
        });
    });

    test("axis config buckets can enable grid lines without explicit axis.grid", async () => {
        const root = await createRoot({
            data: {
                values: [
                    { category: "A", value: 1 },
                    { category: "B", value: 2 },
                ],
            },
            config: {
                axis: { grid: false },
                axisY: { grid: true },
            },
            mark: "rect",
            encoding: {
                x: {
                    field: "category",
                    type: "nominal",
                },
                y: {
                    field: "value",
                    type: "quantitative",
                },
                y2: { value: 0 },
            },
        });

        const axis = findAxisView(root, "left");
        expect(axis.axisProps.grid).toBe(true);
    });
});

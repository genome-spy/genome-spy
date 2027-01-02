import { describe, expect, test } from "vitest";
import Genome from "../../../genome/genome.js";
import {
    getAxisLabelBounds,
    getFlushedLabelOffset,
    getRangedLabelBounds,
    getZoomExtentFlushedLabelOffset,
} from "../kernels/axisLabels.js";
import { runRows } from "../tests/fixtures.js";
import { createAxisLabelLayout } from "./axisLabelLayout.js";

/**
 * @param {object} [options]
 * @param {{ name: string, size: number }[]} [options.contigs]
 * @param {"left" | "center" | "right"} [options.chromLabelAlign]
 * @param {boolean} [options.chromLabels]
 * @param {false | "auto" | "parity" | "greedy"} [options.labelOverlap]
 * @param {false | number} [options.labelFlush]
 * @param {boolean} [options.labelFlushZoomExtent]
 * @param {number} [options.labelFlushOffset]
 * @param {"x" | "y"} [options.channel]
 * @param {"left" | "center" | "right"} [options.labelAlign]
 * @param {"alphabetic" | "baseline" | "top" | "middle" | "bottom"} [options.labelBaseline]
 */
function createFixture({
    contigs = [{ name: "long_contig_name", size: 1000 }],
    chromLabelAlign = "left",
    chromLabels = true,
    labelOverlap = false,
    labelFlush = false,
    labelFlushZoomExtent = false,
    labelFlushOffset = 0,
    channel = "x",
    labelAlign = "center",
    labelBaseline = "top",
} = {}) {
    const genome = new Genome({ name: "custom", contigs });
    const resolution = {
        domain: [0, 1000],
        axisLength: 500,
        scale: Object.assign(
            (/** @type {number} */ value) =>
                (value - resolution.domain[0]) /
                (resolution.domain[1] - resolution.domain[0]),
            { type: "linear", genome: () => genome }
        ),
    };
    const operator = createAxisLabelLayout({
        type: "axisLabelLayout",
        channel,
        labelWidth: "labelWidth",
        labelFontSize: 10,
        labelAngle: 0,
        labelAlign,
        labelBaseline,
        labelFlush,
        labelFlushZoomExtent,
        labelFlushOffset,
        labelOffset: "labelOffset",
        labelOverlap,
        labelSeparation: 0,
        labelVisible: "labelVisible",
        ...(chromLabels
            ? {
                  chromLabelWidth: "chromLabelWidth",
                  chromLabelAlign,
                  chromLabelPadding: 4,
                  chromLabelSpacing: 5,
              }
            : {}),
    });
    return {
        resolution,
        layout: (/** @type {Record<string, unknown>[]} */ rows) =>
            runRows(operator, rows, { axisGeometry: resolution }),
    };
}

/**
 * @param {number} value
 * @param {number} chromLabelWidth
 * @param {string} [chromLabel]
 * @param {number} [labelWidth]
 */
function tick(
    value,
    chromLabelWidth,
    chromLabel = "long_contig_name",
    labelWidth = 20
) {
    return {
        value,
        label: String(value),
        chromLabel,
        labelWidth,
        chromLabelWidth,
    };
}

describe("axisLabelLayout", () => {
    test("lays out ticks once the axis has a length", () => {
        const { resolution, layout } = createFixture();
        const ticks = [tick(350, 120)];
        resolution.axisLength = 0;
        expect(layout(ticks)).toEqual([]);
        resolution.axisLength = 500;
        expect(layout(ticks).map((datum) => datum.value)).toEqual([350]);
    });

    test("a long chromosome label culls several numeric labels", () => {
        const { layout } = createFixture();
        const output = layout([
            tick(50, 120),
            { ...tick(100, 120), label: "" },
            tick(150, 120),
            tick(230, 120),
            tick(350, 120),
        ]);

        // The unlabeled tick can remain beside the chromosome name.
        expect(output.map((datum) => datum.value)).toEqual([100, 350]);
    });

    test("a short chromosome label preserves normally spaced ticks", () => {
        const { layout } = createFixture();
        const output = layout(
            [200, 400, 600, 800].map((value) => tick(value, 30))
        );

        expect(output.map((datum) => datum.value)).toEqual([
            200, 400, 600, 800,
        ]);
    });

    test("keeps spacing between chromosome and numeric labels", () => {
        const { layout } = createFixture();
        const output = layout([tick(228, 100), tick(238, 100)]);

        expect(output.map((datum) => datum.value)).toEqual([238]);
    });

    test("handles internal chromosome boundaries and reversed scales", () => {
        const { resolution, layout } = createFixture({
            contigs: [
                { name: "chr1", size: 500 },
                { name: "long_contig_name", size: 500 },
            ],
        });
        resolution.domain = [1000, 0];
        const output = layout([tick(950, 100), tick(700, 100)]);

        expect(output.map((datum) => datum.value)).toEqual([700]);
    });

    test("recomputes label placement after domain and length changes", () => {
        const { resolution, layout } = createFixture();
        const ticks = [tick(300, 160)];
        expect(layout(ticks)).toHaveLength(0);
        resolution.axisLength = 1000;
        expect(layout(ticks)).toHaveLength(1);
        resolution.domain = [0, 2000];
        expect(layout(ticks)).toHaveLength(0);
    });

    test("retains updated label text for the same tick", () => {
        const { layout } = createFixture({ channel: "y", chromLabels: false });
        const tickValue = tick(0, 0);
        expect(layout([{ ...tickValue, label: "0.000000" }])[0].label).toBe(
            "0.000000"
        );
        expect(layout([{ ...tickValue, label: "0" }])[0].label).toBe("0");
    });

    test("changes label visibility without changing tick values on zoom", () => {
        const { resolution, layout } = createFixture({
            chromLabels: false,
            labelOverlap: "parity",
        });
        resolution.axisLength = 100;
        const ticks = [200, 500, 800].map((value) =>
            tick(value, 0, undefined, 20)
        );
        expect(layout(ticks).map((datum) => datum.labelVisible)).toEqual([
            true,
            true,
            true,
        ]);
        resolution.domain = [0, 2000];
        const output = layout(ticks);
        expect(output.map((datum) => datum.value)).toEqual([200, 500, 800]);
        expect(output.map((datum) => datum.labelVisible)).toEqual([
            true,
            false,
            true,
        ]);
    });

    test("flushes endpoint labels without changing tick values", () => {
        const { layout } = createFixture({
            chromLabels: false,
            labelFlush: 1,
        });
        const ticks = [0, 500, 1000].map((value) =>
            tick(value, 0, undefined, 40)
        );
        const output = layout(ticks);

        expect(output.map((datum) => datum.value)).toEqual([0, 500, 1000]);
        expect(output.map((datum) => datum.labelOffset)).toEqual([20, 0, -20]);
    });

    test("flushes zoom-extent labels centered inside endpoint bands", () => {
        const { resolution, layout } = createFixture({
            chromLabels: false,
            labelFlushZoomExtent: true,
        });
        resolution.domain = [0, 100];
        resolution.axisLength = 100;
        const output = layout([
            { ...tick(5, 0, undefined, 20), zoomExtent: true },
            tick(50, 0, undefined, 20),
            { ...tick(95, 0, undefined, 20), zoomExtent: true },
        ]);

        expect(output.map((datum) => datum.labelOffset)).toEqual([5, 0, -5]);
    });

    test("flushes vertical labels using their main-axis bounds", () => {
        const { layout } = createFixture({
            chromLabels: false,
            labelFlush: 1,
            channel: "y",
            labelAlign: "right",
            labelBaseline: "middle",
        });
        const output = layout([
            tick(0, 0, undefined, 40),
            tick(1000, 0, undefined, 40),
        ]);

        expect(output.map((datum) => datum.labelOffset)).toEqual([-5, 5]);
    });

    test("applies the flush threshold and outward offset", () => {
        const { layout } = createFixture({
            chromLabels: false,
            labelFlush: 1,
            labelFlushOffset: 2,
        });
        const output = layout([
            tick(1, 0, undefined, 40),
            tick(997, 0, undefined, 40),
        ]);

        expect(output.map((datum) => datum.labelOffset)).toEqual([18, 0]);
    });

    test("flushes the correct endpoints on a reversed scale", () => {
        const { resolution, layout } = createFixture({
            chromLabels: false,
            labelFlush: 1,
        });
        resolution.domain = [1000, 0];
        const output = layout([
            tick(1000, 0, undefined, 40),
            tick(0, 0, undefined, 40),
        ]);

        expect(output.map((datum) => datum.labelOffset)).toEqual([20, -20]);
    });

    test("updates the offset when an endpoint label moves inside the viewport", () => {
        const { resolution, layout } = createFixture({
            chromLabels: false,
            labelFlush: 1,
        });
        const ticks = [tick(0, 0, undefined, 40)];
        expect(layout(ticks)[0].labelOffset).toBe(20);
        resolution.domain = [-100, 900];
        expect(layout(ticks)[0].labelOffset).toBe(0);
    });

    test("keeps flush offsets stable across subtle scale changes", () => {
        const { resolution, layout } = createFixture({
            chromLabels: false,
            labelFlush: 1,
        });
        const ticks = [tick(999.8, 0, undefined, 40.123456789)];
        resolution.domain = [0, 1000.2];
        expect(layout(ticks)[0].labelOffset).toBe(-40.123456789 / 2);
    });

    test("uses flushed bounds for overlap removal", () => {
        const { resolution, layout } = createFixture({
            chromLabels: false,
            labelFlush: 1,
            labelOverlap: "parity",
        });
        resolution.domain = [0, 100];
        resolution.axisLength = 100;
        const output = layout(
            [0, 50, 100].map((value) => tick(value, 0, undefined, 40))
        );

        expect(output.map((datum) => datum.labelVisible)).toEqual([
            true,
            false,
            true,
        ]);
    });

    test("culls explicit labels before giving them priority over generated labels", () => {
        const { resolution, layout } = createFixture({
            chromLabels: false,
            labelOverlap: "parity",
        });
        resolution.domain = [0, 100];
        resolution.axisLength = 100;
        const ticks = [
            tick(0, 0, undefined, 16),
            { ...tick(10, 0, undefined, 16), explicit: true },
            { ...tick(18, 0, undefined, 16), explicit: true },
            { ...tick(26, 0, undefined, 16), explicit: true },
            tick(50, 0, undefined, 16),
        ];
        const output = layout(ticks);

        expect(output.map((datum) => datum.labelVisible)).toEqual([
            false,
            true,
            false,
            true,
            true,
        ]);
    });

    test("retains and flushes an explicit endpoint over a generated label", () => {
        const { resolution, layout } = createFixture({
            chromLabels: false,
            labelFlush: 1,
            labelOverlap: "greedy",
        });
        resolution.domain = [0, 100];
        resolution.axisLength = 100;
        const output = layout([
            tick(85, 0, undefined, 30),
            { ...tick(100, 0, undefined, 40), explicit: true },
        ]);

        expect(
            output.map((datum) => ({
                value: datum.value,
                visible: datum.labelVisible,
                offset: datum.labelOffset,
            }))
        ).toEqual([
            { value: 85, visible: false, offset: 0 },
            { value: 100, visible: true, offset: -20 },
        ]);
    });

    test("ignores empty labels during overlap removal", () => {
        const { resolution, layout } = createFixture({
            chromLabels: false,
            labelOverlap: "greedy",
        });
        resolution.domain = [0, 100];
        resolution.axisLength = 100;
        const ticks = [
            { ...tick(0, 0, undefined, 8), label: "a" },
            { ...tick(10, 0, undefined, 0), label: "" },
            { ...tick(12, 0, undefined, 10), label: "c" },
            { ...tick(30, 0, undefined, 8), label: "d" },
        ];
        const output = layout(ticks);

        expect(output.map((datum) => datum.labelVisible)).toEqual([
            true,
            false,
            true,
            true,
        ]);
    });

    test("removes chromosome conflicts before ordinary overlap reduction", () => {
        const { layout } = createFixture({
            labelOverlap: "parity",
        });
        const ticks = [
            ...[50, 150, 230].map((value) => tick(value, 120)),
            ...[350, 370, 390].map((value) => tick(value, 120, undefined, 30)),
        ];
        const output = layout(ticks);

        expect(output.map((datum) => datum.value)).toEqual([350, 370, 390]);
        expect(output.map((datum) => datum.labelVisible)).toEqual([
            true,
            false,
            true,
        ]);
    });

    test.each([
        ["linear", [true, false, true, false, true]],
        ["log", [true, true, false, true, false]],
        ["sequential-log", [true, true, false, true, false]],
        ["diverging-log", [true, true, false, true, false]],
        ["symlog", [true, true, false, true, false]],
    ])("resolves the auto method for %s scales", (scaleType, expected) => {
        const { resolution, layout } = createFixture({
            chromLabels: false,
            labelOverlap: "auto",
        });
        resolution.domain = [0, 100];
        resolution.axisLength = 100;
        resolution.scale.type = scaleType;
        const output = layout([
            tick(0, 0, undefined, 20),
            tick(15, 0, undefined, 10),
            tick(25, 0, undefined, 20),
            tick(40, 0, undefined, 10),
            tick(50, 0, undefined, 20),
        ]);

        expect(output.map((datum) => datum.labelVisible)).toEqual(expected);
    });

    test("rejects overlap removal for non-axis-aligned labels", () => {
        expect(() =>
            createAxisLabelLayout({
                type: "axisLabelLayout",
                channel: "x",
                labelWidth: "labelWidth",
                labelFontSize: 10,
                labelAngle: 45,
                labelAlign: "center",
                labelBaseline: "top",
                labelFlush: false,
                labelFlushZoomExtent: false,
                labelFlushOffset: 0,
                labelOffset: "labelOffset",
                labelOverlap: "parity",
                labelSeparation: 0,
                labelVisible: "labelVisible",
            })
        ).toThrow(/axis-aligned/);
    });
});

describe("getAxisLabelBounds", () => {
    test("uses measured width along a horizontal unrotated axis", () => {
        expect(
            getAxisLabelBounds(100, 40, 10, 0, "x", "center", "top")
        ).toEqual([80, 120]);
    });

    test("uses measured width along a vertical quarter-turned axis", () => {
        expect(
            getAxisLabelBounds(100, 40, 10, 90, "y", "left", "middle")
        ).toEqual([60, 100]);
    });
});

describe("getFlushedLabelOffset", () => {
    test("uses a zero threshold for exact endpoints", () => {
        expect(getFlushedLabelOffset(0, [-20, 20], 100, 0, 0)).toBe(20);
        expect(getFlushedLabelOffset(0.1, [-20, 20], 100, 0, 0)).toBe(0);
    });

    test("moves endpoint labels outward", () => {
        expect(getFlushedLabelOffset(0, [-20, 20], 100, 1, 2)).toBe(18);
        expect(getFlushedLabelOffset(100, [-20, 20], 100, 1, 2)).toBe(-18);
    });
});

describe("getZoomExtentFlushedLabelOffset", () => {
    test("moves protruding labels inward from index-band centers", () => {
        expect(getZoomExtentFlushedLabelOffset(5, [-10, 10], 100, 0)).toBe(5);
        expect(getZoomExtentFlushedLabelOffset(95, [-10, 10], 100, 0)).toBe(-5);
    });

    test("does not pull an already fitting label outward", () => {
        expect(getZoomExtentFlushedLabelOffset(20, [-5, 5], 100, 0)).toBe(0);
        expect(getZoomExtentFlushedLabelOffset(80, [-5, 5], 100, 0)).toBe(0);
    });
});

describe("getRangedLabelBounds", () => {
    test("uses the whole visible chromosome interval when squeezed", () => {
        expect(getRangedLabelBounds(-20, 80, 120, 4, "left", 500)).toEqual([
            0, 80,
        ]);
    });

    test("flushes a partially visible leading chromosome label", () => {
        expect(getRangedLabelBounds(-200, 300, 120, 4, "left", 500)).toEqual([
            4, 124,
        ]);
    });
});

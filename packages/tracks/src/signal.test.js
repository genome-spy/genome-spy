// @vitest-environment jsdom
import { expect, test } from "vitest";
import { resolveCoreBaseConfig } from "@genome-spy/core/config/resolveConfig.js";
import "@genome-spy/core/data/sources/lazy/registerCoreLazySources.js";
import { createHeadlessEngine } from "@genome-spy/core/genomeSpy/headlessBootstrap.js";
import { createSvg } from "@genome-spy/core/svg/index.js";
import AxisView from "@genome-spy/core/view/axisView.js";
import { tracksTheme, gridTracksTheme } from "./theme.js";
import { translation } from "./sequence.js";
import { signal } from "./signal.js";

/**
 * Substitute decoded intervals so this exercises the generated view offline.
 * @param {number[]} scores
 * @param {[number, number]} [domain]
 */
async function renderSignal(scores, domain) {
    const spec = signal({
        url: "example.bw",
        domain,
        color: "#008877",
        negativeColor: "#dd6633",
    });
    const { view } = await createHeadlessEngine({
        ...JSON.parse(JSON.stringify(spec)),
        name: "signal",
        assembly: "hg38",
        scales: { x: { type: "locus", domain: [0, 100] } },
        data: {
            values: scores.map((score, i) => ({
                chrom: "chr1",
                start: i * 30,
                end: i * 30 + 20,
                score,
            })),
        },
    });
    try {
        const { svg, warnings } = createSvg({
            viewRoot: view,
            logicalWidth: 320,
            logicalHeight: 120,
        });
        expect(warnings).toEqual([]);
        const bars = Array.from(
            svg.querySelectorAll('[data-name="signal"] rect'),
            (rect) => ({
                x: +rect.getAttribute("x"),
                y: +rect.getAttribute("y"),
                width: +rect.getAttribute("width"),
                height: +rect.getAttribute("height"),
                fill: rect.getAttribute("fill"),
            })
        );
        return { bars, limits: view.getScaleResolution("y").getDomain() };
    } finally {
        view.disposeSubtree();
    }
}

test("signed scores meet at zero and retain gaps after a JSON round trip", async () => {
    const { bars, limits } = await renderSignal([-2, 4], [-3, 7]);
    expect(limits).toEqual([-3, 7]);
    expect(bars.map((bar) => bar.fill)).toEqual(["#dd6633", "#008877"]);
    const [below, above] = bars;
    // SVG expands the edges slightly to avoid antialiasing seams.
    expect(below.y).toBeCloseTo(above.y + above.height, 0);
    expect(above.height).toBeCloseTo(2 * below.height, 0);
    expect(below.x + below.width).toBeLessThan(above.x);
});

test("viewport scaling includes the zero baseline for negative scores", async () => {
    const { limits } = await renderSignal([-5, -2]);
    expect(limits[0]).toBeLessThanOrEqual(-5);
    expect(limits[1]).toBe(0);
});

test("a fixed scale cannot omit the baseline", () => {
    expect(() => signal({ url: "example.bw", domain: [1, 10] })).toThrow(
        /zero/
    );
});

test("signal styles override bar color and title size while keeping the theme's title color", async () => {
    const { view } = await createHeadlessEngine(
        {
            assembly: "hg38",
            config: {
                style: {
                    "track-title": { fontSize: 17 },
                    "track-signal": { color: "#135a63" },
                },
            },
            scales: { x: { type: "locus", domain: [0, 100] } },
            vconcat: [
                {
                    ...signal({ url: "example.bw", title: "Coverage" }),
                    name: "coverage",
                    data: {
                        values: [
                            { chrom: "chr1", start: 5, end: 25, score: 3 },
                        ],
                    },
                },
            ],
        },
        {
            contextOptions: {
                baseConfig: resolveCoreBaseConfig([tracksTheme, "dark"]),
            },
        }
    );
    try {
        const { svg } = createSvg({
            viewRoot: view,
            logicalWidth: 320,
            logicalHeight: 120,
        });
        // The dark chart theme normally allocates a fixed 300 × 300 plot.
        const plot = view.getDescendants().find((v) => v.name === "coverage");
        expect(plot.getSize().height.px).toBe(76);
        expect(plot.getSize().width.grow).toBe(1);
        const bar = svg.querySelector('[data-name="coverage"] rect');
        expect(bar.closest("[fill]").getAttribute("fill")).toBe("#135a63");
        const label = svg.querySelector('[data-name="title"] text');
        expect(label.textContent).toBe("Coverage");
        expect(label.closest("[fill]").getAttribute("fill")).toBe("#fff");
        expect(label.parentElement.getAttribute("font-size")).toBe("17");
    } finally {
        view.disposeSubtree();
    }
});

test("the grid theme labels only the score limits and leaves reading frames intact", async () => {
    const coverage = signal({ url: "example.bw", domain: [0, 100] });
    coverage.data = {
        values: [{ chrom: "chr1", start: 5, end: 25, score: 50 }],
    };
    const { view } = await createHeadlessEngine(
        {
            assembly: "hg38",
            data: { values: [{ chrom: "chr1", start: 0, sequence: "ATGCCC" }] },
            scales: { x: { type: "locus", domain: [0, 100] } },
            resolve: { scale: { x: "shared" }, axis: { x: "shared" } },
            vconcat: [coverage, translation()],
        },
        {
            contextOptions: {
                baseConfig: resolveCoreBaseConfig([
                    tracksTheme,
                    gridTracksTheme,
                ]),
            },
        }
    );
    try {
        const axes = view
            .getDescendants()
            .filter(
                (child) =>
                    child instanceof AxisView &&
                    child.axisProps.orient === "left"
            );
        expect(axes).toHaveLength(2);
        expect(axes[0].axisProps).toMatchObject({
            tickEndpoints: "only",
            grid: false,
        });
        expect(axes[1].axisProps.labelFlush).toBeFalsy();
    } finally {
        view.disposeSubtree();
    }
});

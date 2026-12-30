// @vitest-environment jsdom
import { expect, onTestFinished, test } from "vitest";
import { resolveCoreBaseConfig } from "@genome-spy/core/config/resolveConfig.js";
import "@genome-spy/core/data/sources/lazy/registerCoreLazySources.js";
import { createHeadlessEngine } from "@genome-spy/core/genomeSpy/headlessBootstrap.js";
import { createSvg } from "@genome-spy/core/svg/index.js";
import TitleView from "@genome-spy/core/view/titleView.js";
import {
    tracksTheme,
    gridTracksTheme,
    figureTracksTheme,
    topTitleTracksTheme,
    gridTrackLayout,
    compactSignalAxes,
} from "./theme.js";
import { bedIntervals } from "./bedIntervals.js";
import { labelTracks } from "./ucsc.js";
import { translation } from "./sequence.js";
import { signal } from "./signal.js";

/**
 * Substitute decoded intervals so this exercises the generated view offline.
 * @param {number[]} scores
 * @param {[number, number]} [domain]
 * @param {boolean} [overflow]
 */
async function renderSignal(scores, domain, overflow) {
    const spec = signal({
        url: "example.bw",
        domain,
        overflow,
        color: "#008877",
        negativeColor: "#dd6633",
    });
    const { view } = await createHeadlessEngine(
        {
            ...JSON.parse(JSON.stringify(spec)),
            name: "signal",
            config: tracksTheme,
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
        },
        { contextOptions: { baseConfig: resolveCoreBaseConfig() } }
    );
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
        const caps = Array.from(
            svg.querySelectorAll('[data-mark-type="rule"] line'),
            (line) => ({
                x: +line.getAttribute("x1"),
                y: +line.getAttribute("y1"),
                opacity: +line.getAttribute("stroke-opacity"),
            })
        );
        return { bars, caps, limits: view.getScaleResolution("y").getDomain() };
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

test("overflow caps fade in over 1% of the displayed score span", async () => {
    const { bars, caps } = await renderSignal([-3, -2, 4, 5], [-2, 4]);
    expect(caps.map((cap) => cap.opacity)).toEqual([1, 0, 0, 1]);
    expect(caps.map((cap) => cap.y)).toEqual([120, 120, 0, 0]);
    caps.forEach((cap, i) => expect(cap.x).toBeCloseTo(bars[i].x, 0));

    // The same excess produces a fainter cap over a wider domain.
    const narrow = await renderSignal([-0.5, 100, 100.5], [0, 100]);
    expect(narrow.caps.map((cap) => cap.opacity)).toEqual([0.5, 0, 0.5]);
    const wide = await renderSignal([-0.5, 100.5], [-100, 100]);
    expect(wide.caps.map((cap) => cap.opacity)).toEqual([0, 0.25]);
    expect((await renderSignal([5], [0, 4], false)).caps).toEqual([]);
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
            config: [
                tracksTheme,
                {
                    style: {
                        "track-title": { fontSize: 17 },
                        "signal-bar": { color: "#135a63" },
                    },
                },
            ],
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
                baseConfig: resolveCoreBaseConfig("dark"),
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

/** @param {import("@genome-spy/core/spec/config.js").GenomeSpyConfig[]} config */
async function renderMixedAxes(config) {
    const coverage = signal({ url: "example.bw", domain: [0, 100] });
    coverage.data = {
        values: [{ chrom: "chr1", start: 5, end: 25, score: 50 }],
    };
    const { view } = await createHeadlessEngine(
        {
            assembly: "hg38",
            resolve: {
                scale: { x: "independent" },
                axis: { x: "independent" },
            },
            vconcat: [
                {
                    config,
                    data: {
                        values: [
                            { chrom: "chr1", start: 0, sequence: "ATGCCC" },
                        ],
                    },
                    scales: { x: { type: "locus", domain: [0, 100] } },
                    resolve: { scale: { x: "shared" }, axis: { x: "shared" } },
                    vconcat: [coverage, translation()],
                },
                {
                    data: {
                        values: [
                            { time: 0, value: 0 },
                            { time: 10, value: 10 },
                        ],
                    },
                    height: 180,
                    mark: "point",
                    encoding: {
                        x: {
                            field: "time",
                            type: "quantitative",
                            axis: { orient: "top", tickCount: 5 },
                        },
                        y: {
                            field: "value",
                            type: "quantitative",
                            axis: { orient: "right", tickCount: 5 },
                        },
                    },
                },
            ],
        },
        { contextOptions: { baseConfig: resolveCoreBaseConfig() } }
    );
    try {
        // Publish layout so continuous axes can fit ticks to their final lengths.
        const options = {
            viewRoot: view,
            logicalWidth: 520,
            logicalHeight: 480,
        };
        createSvg(options);
        view.visit((child) =>
            child.handleBroadcast({ type: "layoutComputed" })
        );
        await view.paramRuntime.whenPropagated();
        const { svg, warnings } = createSvg(options);
        expect(warnings).toEqual([]);
        /** @param {string} orient */
        const axes = (orient) =>
            Array.from(
                svg.querySelectorAll('[data-name="axis_' + orient + '"]'),
                (axis) =>
                    Array.from(
                        axis.querySelectorAll("text"),
                        (text) => text.textContent
                    )
            );
        const [score, frames] = axes("left");
        return {
            score,
            frames,
            y: axes("right")[0],
            x: axes("top")[0],
            grid: !!svg.querySelector('[data-name="grid_lines"] line'),
        };
    } finally {
        view.disposeSubtree();
    }
}

test("the grid theme compacts only signal axes in a mixed visualization", async () => {
    const base = await renderMixedAxes([tracksTheme]);
    const grid = await renderMixedAxes([
        tracksTheme,
        gridTracksTheme,
        // The generator explicitly suppresses the signal axis title.
        { style: { "signal-axis": { title: "Signal" } } },
    ]);
    expect(base.score.length).toBeGreaterThan(2);
    expect(base.grid).toBe(true);
    expect(await renderMixedAxes([tracksTheme, gridTrackLayout])).toEqual(base);
    expect(await renderMixedAxes([tracksTheme, compactSignalAxes])).toEqual(
        grid
    );
    expect(grid).toEqual({ ...base, score: ["0", "100"], grid: false });
    expect(grid.frames).toEqual(["+2", "+1", "+0", "−0", "−1", "−2"]);
    expect(grid.x).toContain("time");
    expect(grid.y).toContain("value");
    for (const axis of [grid.x, grid.y]) expect(axis.length).toBeGreaterThan(3);
});

test("figure tracks align titles and separators without losing the shared locus axis", async () => {
    // Replace both remote sources with decoded intervals before rendering.
    const elements = bedIntervals({
        title: "Regulatory elements",
        layout: "dense",
        url: "regions.bb",
    });
    elements.layer[1].data = {
        values: [{ chrom: "chr1", chromStart: 10, chromEnd: 15 }],
    };
    const coverage = signal({
        title: "ATAC-seq",
        subtitle: "Read count",
        url: "reads.bw",
    });
    coverage.data = {
        values: [{ chrom: "chr1", start: 5, end: 25, score: 60 }],
    };
    const { view } = await createHeadlessEngine(
        {
            assembly: "hg38",
            padding: 0,
            config: [tracksTheme, figureTracksTheme],
            scales: { x: { type: "locus", domain: [0, 100] } },
            resolve: { scale: { x: "shared" }, axis: { x: "shared" } },
            vconcat: [elements, { ...coverage, name: "coverage" }],
        },
        { contextOptions: { baseConfig: resolveCoreBaseConfig() } }
    );
    try {
        const { svg, warnings } = createSvg({
            viewRoot: view,
            logicalWidth: 500,
            logicalHeight: 220,
        });
        expect(warnings).toEqual([]);
        expect(svg.querySelectorAll('[data-name="axis_bottom"]')).toHaveLength(
            1
        );
        expect(
            svg.querySelector('[data-name="subtitle"] text').textContent
        ).toBe("Read count");
        expect(svg.querySelector('[data-name="grid_lines"] line')).toBeNull();
        const titles = view
            .getDescendants()
            .filter((v) => v instanceof TitleView);
        expect(titles.map((v) => v.placementBounds.x)).toEqual([0, 0]);
        const divider = svg.querySelector(
            '[data-name^="separatorHorizontal"] line'
        );
        expect(+divider.getAttribute("x1")).toBe(0);
        expect(+divider.getAttribute("x2")).toBe(500);
        expect(
            divider
                .closest("[stroke-dasharray]")
                .getAttribute("stroke-dasharray")
        ).toBe("4 4");
        const bar = svg.querySelector('[data-name="coverage"] rect');
        expect(bar.closest("[fill]").getAttribute("fill")).toBe("#09877f");
    } finally {
        view.disposeSubtree();
    }
});

/**
 * Replay a serialized stack with different themes on the same generated views.
 * @param {import("@genome-spy/core/spec/view.js").ViewSpec[]} vconcat
 * @param {import("@genome-spy/core/spec/config.js").GenomeSpyConfig[]} config
 */
async function renderHeadings(vconcat, config) {
    const { view } = await createHeadlessEngine(
        {
            assembly: "hg38",
            config,
            scales: { x: { type: "locus", domain: [0, 100] } },
            vconcat: JSON.parse(JSON.stringify(vconcat)),
        },
        { contextOptions: { baseConfig: resolveCoreBaseConfig() } }
    );
    onTestFinished(() => view.disposeSubtree());
    const { svg } = createSvg({
        viewRoot: view,
        logicalWidth: 550,
        logicalHeight: 450,
    });
    /** @param {string} name */
    const labels = (name) =>
        Array.from(
            svg.querySelectorAll(`[data-name="${name}"] text`),
            (node) => node.textContent
        );
    const first = view.getDescendants().find((v) => v instanceof TitleView);
    return {
        svg,
        first,
        titles: labels("title"),
        subtitles: labels("subtitle"),
    };
}

test("an explicit compact heading stays pinned even when the theme selects full titles", async () => {
    const [row] = labelTracks(
        { tracks: [{ title: "Reads", groups: [], subgroups: {} }] },
        () => ({ title: "K562", fullTitle: "K562 read coverage" })
    );
    const options = { url: "sample.bw", trackInfo: row.trackInfo };
    const data = { values: [{ chrom: "chr1", start: 5, end: 25, score: 60 }] };
    const vconcat = [
        { ...signal(options), data },
        { ...signal({ ...options, title: "K562" }), data },
        { ...signal({ url: "other.bw", title: "Ordinary" }), data },
    ];
    const standalone = await renderHeadings(vconcat, []);
    expect(standalone.titles).toEqual(["K562", "K562", "Ordinary"]);
    const themed = await renderHeadings(vconcat, [
        tracksTheme,
        topTitleTracksTheme,
    ]);
    expect(themed.titles).toEqual(["K562 read coverage", "K562", "Ordinary"]);
});

test("explicit empty lines override the Figure theme independently", async () => {
    const tracks = [
        { title: "" },
        { subtitle: "" },
        { title: "", subtitle: "" },
    ].map((override, index) => ({
        ...signal({
            url: "sample.bw",
            trackInfo: {
                compactTitle: "Reads " + index,
                subtitle: "Study " + index,
            },
            ...override,
        }),
        data: { values: [{ chrom: "chr1", start: 5, end: 25, score: 60 }] },
    }));
    const { titles, subtitles } = await renderHeadings(tracks, [
        tracksTheme,
        figureTracksTheme,
    ]);
    expect(titles).toEqual(["Reads 1"]);
    expect(subtitles).toEqual(["Study 0"]);
});

test("hub headings fit the theme and resolve metadata in each track's own scope", async () => {
    const tracks = ["K562", "CD34+"].map((sample) => ({
        ...signal({
            url: "sample.bw",
            trackInfo: {
                sample,
                compactTitle: sample + " coverage",
                subtitle: "Study of " + sample,
            },
        }),
        data: { values: [{ chrom: "chr1", start: 5, end: 25, score: 60 }] },
    }));
    // This heading fits above the plot but exceeds the side margin limit.
    const heading = "Methylation, Mouse Front Cortex Non Neuron Female12Mo";
    const fullTitle =
        "Methylation level, Mouse Front Cortex Non Neuron Female12Mo";
    const dense = bedIntervals({
        url: "intervals.bb",
        layout: "dense",
        trackInfo: {
            sample: "K562",
            compactTitle: heading,
            fullTitle,
            subtitle: "Hidden study",
        },
    });
    dense.layer[1].data = {
        values: [{ chrom: "chr1", chromStart: 10, chromEnd: 15 }],
    };
    const custom = {
        style: {
            "hub-track-title": { subtitle: { expr: "trackInfo.sample" } },
        },
    };
    for (const [themes, expected] of [
        [[topTitleTracksTheme], []],
        [[gridTracksTheme], []],
        [[figureTracksTheme], ["Study of K562", "Study of CD34+"]],
        [
            [figureTracksTheme, custom],
            ["K562", "CD34+"],
        ],
    ]) {
        const { svg, first, titles, subtitles } = await renderHeadings(
            [dense, ...tracks],
            [tracksTheme, ...themes]
        );
        expect(subtitles).toEqual(expected);
        if (themes.includes(topTitleTracksTheme)) {
            const plot = first.dataParent.placementBounds;
            expect(first.placementBounds.x).toBe(plot.x);
            expect(first.placementBounds.y2).toBeLessThan(plot.y);
            expect(titles).toEqual([
                fullTitle,
                "K562 coverage",
                "CD34+ coverage",
            ]);
            expect(
                svg.querySelector('[data-name^="separatorHorizontal"]')
            ).toBeNull();
        } else {
            expect(first.placementBounds.width).toBeLessThanOrEqual(200);
            expect(titles[0]).toMatch(/\.\.\.$/);
            expect(first.dataParent.getTitleText()).toBe(heading);
        }
    }
});

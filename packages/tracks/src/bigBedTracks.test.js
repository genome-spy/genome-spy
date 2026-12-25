// @vitest-environment jsdom
import "@genome-spy/core/data/sources/lazy/registerCoreLazySources.js";
import { resolveCoreBaseConfig } from "@genome-spy/core/config/resolveConfig.js";
import { expect, test } from "vitest";
import { createHeadlessEngine } from "@genome-spy/core/genomeSpy/headlessBootstrap.js";
import { createSvg } from "@genome-spy/core/svg/index.js";
import { bedIntervals, genes } from "./index.js";
import { resolveBigBed } from "./ucsc.js";
import BED from "@gmod/bed";

const coding = {
    chrom: "chr1",
    chromStart: 10,
    chromEnd: 80,
    name: "tx1",
    geneName: "GENE",
    strand: 1,
    thickStart: 20,
    thickEnd: 65,
    blockStarts: [0, 50],
    blockSizes: [25, 20],
};
const noncoding = {
    ...coding,
    name: "tx2",
    strand: -1,
    thickEnd: 20,
};

/** Substitute decoded BigBed records without requiring network access.
 * @param {typeof coding[]} values
 * @param {number} [span]
 * @param {"pack" | "squish"} [layout]
 */
function renderGenes(values, span = 100, layout = "pack") {
    const track = genes({
        url: "example.bb",
        label: "geneName",
        layout,
        windowSize: 10000,
    });
    return renderTrack(track, values, span);
}

/**
 * Exercise the same JSON a reader can open in Playground.
 * @param {import("@genome-spy/core/spec/view.js").LayerSpec} track
 * @param {object[]} values
 * @param {number} [span]
 * @param {number} [labelSize]
 */
async function renderTrack(track, values, span = 100, labelSize) {
    const spec = JSON.parse(JSON.stringify(track));
    spec.layer[1].data = { values };
    const { view } = await createHeadlessEngine(
        {
            assembly: "hg38",
            // Give packing the export width before the first debounced layout.
            params: [{ name: "width", value: 500 }],
            config: {
                style: {
                    "gene-feature": { color: "#516791" },
                    "gene-exon": { color: "#8171ac" },
                    "gene-utr": { color: "#ad9dca" },
                    "track-label": { color: "#155149", size: labelSize },
                    "track-interval": { color: "#32746e" },
                    "track-summit": { thickness: 2 },
                    "zoom-hint": { opacity: 0.4 },
                },
            },
            // Authored locus endpoints are inclusive.
            scales: { x: { type: "locus", domain: [0, span - 1] } },
            resolve: { scale: { x: "shared" } },
            vconcat: [spec],
        },
        { contextOptions: { baseConfig: resolveCoreBaseConfig() } }
    );
    try {
        const { svg, warnings } = createSvg({
            viewRoot: view,
            logicalWidth: 500,
            logicalHeight: 160,
        });
        expect(warnings).toEqual([]);
        return svg;
    } finally {
        view.disposeSubtree();
    }
}

/** @param {SVGSVGElement} svg */
function exonRects(svg) {
    return Array.from(
        svg.querySelectorAll(
            '[data-name="transcripts"] [data-mark-type="rect"] rect'
        )
    );
}

/** @param {SVGRectElement} rect */
function laneCenter(rect) {
    return Math.round(
        +rect.getAttribute("y") + +rect.getAttribute("height") / 2
    );
}

test("coding and untranslated blocks partition each exon on its transcript lane", async () => {
    const svg = await renderGenes([noncoding, coding]);
    const cds = svg.querySelector('[data-name="coding"] rect');
    expect(cds.parentElement.getAttribute("fill")).toBe("#8171ac");
    const utr = svg.querySelector('[data-name="untranslatedLeft"] rect');
    expect(utr.closest("[fill]").getAttribute("fill")).toBe("#ad9dca");
    const backbone = svg.querySelector('[data-name="introns"] path');
    expect(backbone.closest("[fill]").getAttribute("fill")).toBe("#516791");
    const rows = Map.groupBy(exonRects(svg), laneCenter);
    expect(rows.size).toBe(2);

    // The visible 100 bp fill 500 px. Round away SVG seam compensation.
    for (const [center, rects] of rows) {
        const segments = rects
            .map((rect) => {
                const x = +rect.getAttribute("x");
                const end = x + +rect.getAttribute("width");
                const thick =
                    rect.getAttribute("height") === cds.getAttribute("height");
                return [Math.round(x / 5), Math.round(end / 5), thick];
            })
            .sort((a, b) => +a[0] - +b[0]);
        if (center === laneCenter(cds)) {
            expect(segments).toEqual([
                [10, 20, false],
                [20, 35, true],
                [60, 65, true],
                [65, 80, false],
            ]);
        } else {
            expect(segments).toEqual([
                [10, 35, false],
                [60, 80, false],
            ]);
        }
    }
    expect(svg.querySelector('[data-name="labels"] text').textContent).toBe(
        "GENE"
    );
});

test("a subpixel coding exon is painted only once", async () => {
    // At 10 kb in 500 px a one-base exon is drawn with reduced opacity.
    const short = {
        ...coding,
        chromStart: 5000,
        chromEnd: 5001,
        thickStart: 5000,
        thickEnd: 5001,
        blockStarts: [0],
        blockSizes: [1],
    };
    const rects = exonRects(await renderGenes([short], 10000));
    expect(rects).toHaveLength(1);
    expect(rects[0].closest('[data-name="coding"]')).not.toBeNull();
    expect(rects[0].getAttribute("opacity")).toBe("0.5");
});

test("pack reserves space after the transcript while squish reuses the lane", async () => {
    const adjacent = {
        ...noncoding,
        chromStart: 81,
        chromEnd: 99,
        thickStart: 81,
        thickEnd: 81,
        blockStarts: [0],
        blockSizes: [18],
    };
    /** @param {SVGSVGElement} svg */
    const lanes = (svg) => new Set(exonRects(svg).map(laneCenter));
    const packed = await renderGenes([coding, adjacent]);
    expect(lanes(packed).size).toBe(2);
    const unnamed = await renderGenes([{ ...coding, geneName: "" }, adjacent]);
    expect(lanes(unnamed).size).toBe(1);
    const compact = await renderGenes([coding, adjacent], 100, "squish");
    expect(lanes(compact).size).toBe(1);
    expect(compact.querySelector('[data-name="labels"]')).toBeNull();
});

test("zoom hint replaces detail beyond the inclusive BigBed window", async () => {
    const atLimit = await renderGenes([coding], 10000);
    expect(atLimit.querySelector('[data-name="zoomHint"] text')).toBeNull();

    const svg = await renderGenes([], 10001);
    const hint = svg.querySelector('[data-name="zoomHint"] text');
    expect(hint.textContent).toContain("Zoom in to 10 kb");
    expect(hint.closest("[fill-opacity]").getAttribute("fill-opacity")).toBe(
        "0.4"
    );
    // A fractional span over the limit is already outside the reader window.
    const cached = await renderGenes([coding], 10000.5);
    expect(exonRects(cached)).toHaveLength(0);
});

test("BED3 needs only coordinates to separate overlaps and reuse lanes", async () => {
    const svg = await renderTrack(bedIntervals({ url: "regions.bb" }), [
        { chrom: "chr1", chromStart: 15, chromEnd: 30 },
        { chrom: "chr1", chromStart: 10, chromEnd: 20 },
        { chrom: "chr1", chromStart: 31, chromEnd: 32 },
    ]);
    const rects = Array.from(
        svg.querySelectorAll('[data-name="features"] rect')
    );
    expect(rects).toHaveLength(3);
    expect(rects[0].closest("[fill]").getAttribute("fill")).toBe("#32746e");
    const [a, b, c] = rects.map(laneCenter);
    expect(a).not.toBe(b);
    expect(c).toBe(a);
    expect(+rects[2].getAttribute("width")).toBeCloseTo(5, 0);
});

test("the shared label size determines which intervals fit on one lane", async () => {
    const track = bedIntervals({ url: "regions.bb", label: "name" });
    // The 40 px gap has room for three small M's plus the two margins.
    const values = [
        { chrom: "chr1", chromStart: 10, chromEnd: 20, name: "MMM" },
        { chrom: "chr1", chromStart: 28, chromEnd: 40, name: "B" },
    ];
    for (const [size, lanes] of [
        [9, 1],
        [16, 2],
    ]) {
        const svg = await renderTrack(track, values, 100, size);
        const label = svg.querySelector('[data-name="labels"] text');
        expect(label.closest("[font-size]").getAttribute("font-size")).toBe(
            String(size)
        );
        const blocks = svg.querySelectorAll('[data-name="features"] rect');
        expect(new Set(Array.from(blocks, laneCenter)).size).toBe(lanes);
    }
});

test.each(["pack", "squish", "dense"])(
    "%s draws summits at base centers without removing peaks or crossing lanes",
    async (layout) => {
        const track = bedIntervals({
            url: "peaks.bb",
            layout,
            summitOffset: "peak",
        });
        // The first and last bases of two overlapping peaks, then missing or invalid calls.
        const values = [0, 9, -1, null, NaN, 10, 0.5].map((peak, i) => ({
            chrom: "chr1",
            chromStart: 10 + i * 5,
            chromEnd: 20 + i * 5,
            peak,
        }));
        const svg = await renderTrack(track, values);
        const bodies = svg.querySelectorAll('[data-name="features"] rect');
        const summits = svg.querySelectorAll('[data-name="summits"] line');
        expect(bodies).toHaveLength(values.length);
        expect(summits).toHaveLength(2);
        // The 500 px view spans 100 bases.
        for (const [i, x] of [52.5, 122.5].entries()) {
            const line = summits[i];
            expect(
                line.closest("[stroke-width]").getAttribute("stroke-width")
            ).toBe("2");
            expect(+line.getAttribute("x1")).toBeCloseTo(x);
            expect(+line.getAttribute("x2")).toBeCloseTo(x);
            const y = +bodies[i].getAttribute("y");
            const height = +bodies[i].getAttribute("height");
            const y1 = +line.getAttribute("y1");
            const y2 = +line.getAttribute("y2");
            expect(Math.min(y1, y2)).toBeCloseTo(y, 0);
            expect(Math.abs(y2 - y1)).toBeCloseTo(height, 0);
        }
    }
);

test("dense intervals share one row and keep the full legend", async () => {
    const track = bedIntervals({
        url: "regions.bb",
        layout: "dense",
        label: "name",
        color: {
            field: "category",
            title: "Element class",
            type: "nominal",
            scale: {
                domain: ["Promoter", "Enhancer", "Insulator"],
                range: ["#ff0000", "#ffaa00", "#0000ff"],
            },
        },
    });
    // Equal starts keep file order. Sorting by end for pileup would hide B.
    const svg = await renderTrack(track, [
        {
            chrom: "chr1",
            chromStart: 20,
            chromEnd: 40,
            name: "A",
            category: "Enhancer",
        },
        {
            chrom: "chr1",
            chromStart: 20,
            chromEnd: 30,
            name: "B",
            category: "Promoter",
        },
    ]);
    const rects = Array.from(
        svg.querySelectorAll('[data-name="intervals"] rect')
    );
    expect(rects.map((rect) => rect.getAttribute("fill"))).toEqual([
        "#ffaa00",
        "#ff0000",
    ]);
    expect(laneCenter(rects[0])).toBe(laneCenter(rects[1]));
    expect(svg.querySelector('[data-name="intervals"] text')).toBeNull();
    expect(svg.textContent).toContain("Element class");
    // The legend includes categories absent from this window.
    const labels = svg.querySelectorAll('[data-name="legendBody"] text');
    expect(Array.from(labels, (label) => label.textContent)).toEqual([
        "Promoter",
        "Enhancer",
        "Insulator",
    ]);
});

test("a bare color expression sets the interval color without a scale", async () => {
    const track = bedIntervals({ url: "regions.bb", color: { expr: "tint" } });
    track.params.push({ name: "tint", value: "#cc3333" });
    const svg = await renderTrack(track, [
        { chrom: "chr1", chromStart: 10, chromEnd: 20 },
    ]);
    const block = svg.querySelector('[data-name="features"] rect');
    expect(block.closest("[fill]").getAttribute("fill")).toBe("#cc3333");
});

test("hub item colors survive JSON export and leave label styling to the host", async () => {
    const { preset } = resolveBigBed(
        {
            type: "bigBed 9+",
            url: "regions.bb",
            title: "Regions",
            visibility: "pack",
            bed: { itemRgb: "On", color: "1,2,3" },
        },
        {
            definedFieldCount: 9,
            fieldCount: 9,
            fields: new BED({ type: "bigGenePred" }).autoSql.fields.slice(0, 9),
        }
    );
    const track = bedIntervals(preset);
    const svg = await renderTrack(
        track,
        ["255,0,0", 0x0011ff, 0, null].map((reserved, i) => ({
            chrom: "chr1",
            chromStart: i * 20,
            chromEnd: i * 20 + 10,
            name: "PLS",
            reserved,
        }))
    );
    const blocks = svg.querySelectorAll('[data-name="features"] rect');
    expect(Array.from(blocks, (block) => block.getAttribute("fill"))).toEqual([
        "#ff0000",
        "#0011ff",
        "#000000",
        "#010203",
    ]);
    const label = svg.querySelector('[data-name="labels"] text');
    expect(label.textContent).toBe("PLS");
    expect(label.closest("[fill]").getAttribute("fill")).toBe("#155149");
});

test("strand arrows accept both BigBed readers and carry score colors", async () => {
    const track = bedIntervals({
        url: "regions.bb",
        strand: true,
        color: {
            field: "score",
            type: "quantitative",
            scale: { domain: [0, 1000], range: ["#0000ff", "#ff0000"] },
            legend: null,
        },
    });
    const values = ["+", -1, "."].map((strand, i) => ({
        chrom: "chr1",
        chromStart: 10,
        chromEnd: 40,
        strand,
        score: i * 500,
    }));
    const svg = await renderTrack(track, values);
    const arrows = Array.from(
        svg.querySelectorAll('[data-name="features"] path')
    );
    // The paths start at the tip. A flat end has a vertical first edge.
    const tips = arrows.map((path) => {
        const [, x, , , nextX] = path.getAttribute("d").split(" ");
        return Math.sign(+x - +nextX);
    });
    expect(tips).toEqual([1, -1, 0]);
    expect(arrows[0].getAttribute("fill")).toBe("rgb(0, 0, 255)");
    expect(arrows[2].getAttribute("fill")).toBe("rgb(255, 0, 0)");
});

// @vitest-environment jsdom
import "@genome-spy/core/data/sources/lazy/registerCoreLazySources.js";
import { resolveCoreBaseConfig } from "@genome-spy/core/config/resolveConfig.js";
import { expect, test } from "vitest";
import { createHeadlessEngine } from "@genome-spy/core/genomeSpy/headlessBootstrap.js";
import { createSvg } from "@genome-spy/core/svg/index.js";
import { genes } from "./genes.js";

const coding = {
    chrom: "chr1",
    chromStart: 10,
    chromEnd: 80,
    name: "tx1",
    geneName: "GENE",
    strand: 1,
    thickStart: 20,
    thickEnd: 65,
    chromStarts: [0, 50],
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
async function renderGenes(values, span = 100, layout = "pack") {
    const track = genes({
        url: "example.bb",
        label: "geneName",
        layout,
        windowSize: 10000,
    });
    const spec = JSON.parse(JSON.stringify(track));
    spec.multiscale[1].data = { values };
    const { view } = await createHeadlessEngine(
        {
            assembly: "hg38",
            config: { style: { "gene-exon": { color: "#8171ac" } } },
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
        chromStarts: [0],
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
        chromStarts: [0],
        blockSizes: [18],
    };
    /** @param {SVGSVGElement} svg */
    const lanes = (svg) => new Set(exonRects(svg).map(laneCenter));
    const packed = await renderGenes([coding, adjacent]);
    expect(lanes(packed).size).toBe(2);
    const compact = await renderGenes([coding, adjacent], 100, "squish");
    expect(lanes(compact).size).toBe(1);
    expect(compact.querySelector('[data-name="labels"]')).toBeNull();
});

test("zoom hint replaces detail beyond the inclusive BigBed window", async () => {
    const svg = await renderGenes([], 10001);
    expect(
        svg.querySelector('[data-name="zoomHint"] text').textContent
    ).toContain("Zoom in to 10 kb");
    const cached = await renderGenes([coding], 10001);
    expect(exonRects(cached)).toHaveLength(0);
});

// @vitest-environment jsdom

import { expect, test } from "vitest";
import { createHeadlessEngine } from "../genomeSpy/headlessBootstrap.js";
import UnitView from "../view/unitView.js";
import { createSvg } from "./svg/index.js";
import { getPackedMarkData } from "./webgpu/webGpuMarkData.js";

test("a missing locus does not draw a point at the assembly origin", async () => {
    const { view } = await createHeadlessEngine({
        genomes: { test: { contigs: [{ name: "chr1", size: 100 }] } },
        assembly: "test",
        data: {
            values: [null, 0, 10].map((pos) => ({ chrom: "chr1", pos })),
        },
        mark: "point",
        encoding: {
            x: { type: "locus", chrom: "chrom", pos: "pos", axis: null },
            y: { value: 0.5 },
            fill: { value: "black" },
        },
    });
    const { svg } = createSvg({
        viewRoot: view,
        logicalWidth: 100,
        logicalHeight: 100,
        background: null,
    });
    const points = svg.querySelectorAll('[data-mark-type="point"] circle');
    if (!(view instanceof UnitView)) throw new Error("Expected a unit view.");
    expect(getPackedMarkData(view.mark).data.length).toBe(2);
    expect(points).toHaveLength(2);
    for (const point of points)
        expect(Number.isFinite(+point.getAttribute("cx"))).toBe(true);
});

test("layers sharing positions keep their own normalized mark data", async () => {
    // Both layers use the same snapshot. Only the index field accepts "2".
    /** @param {"index" | "quantitative"} type @returns {import("../spec/view.js").UnitSpec} */
    const layer = (type) => ({
        mark: { type: "point", tooltip: null },
        encoding: {
            x: {
                type,
                field: "pos",
                buildIndex: false,
                axis: null,
                scale: { type: "index", domain: [0, 100] },
            },
            y: { value: 0.5 },
        },
    });

    const { view } = await createHeadlessEngine({
        data: { values: [null, 0, "2"].map((pos) => ({ pos })) },
        resolve: { scale: { x: "independent" }, axis: { x: "independent" } },
        layer: [layer("index"), layer("quantitative")],
    });
    const [index, quantitative] = view
        .getDescendants()
        .filter((v) => v instanceof UnitView);
    const first = getPackedMarkData(index.mark);
    expect(first.data.length).toBe(2);
    expect(getPackedMarkData(quantitative.mark).data.length).toBe(1);
    expect(getPackedMarkData(index.mark)).toBe(first);
});

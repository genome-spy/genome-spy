// @vitest-environment jsdom
import { expect, test } from "vitest";
import { createHeadlessEngine } from "../genomeSpy/headlessBootstrap.js";
import { createRootGenomeStore } from "../genome/rootGenomeConfig.js";
import { createSvg } from "../rendering/svg/index.js";
import createTooltipContext from "../tooltip/tooltipContext.js";
import { createTestEmbed } from "../view/embedTestUtils.js";
import { createDatumSearch } from "../search.js";
import UnitView from "../view/unitView.js";

/** @param {import("../view/view.js").default} view */
function path(view) {
    const { svg } = createSvg({
        viewRoot: view,
        logicalWidth: 100,
        logicalHeight: 100,
    });
    return svg
        .querySelector('[data-mark-type="ribbon"] path')
        ?.getAttribute("d");
}

test("a twisted diagonal preserves endpoint correspondence", async () => {
    const { view } = await createHeadlessEngine({
        padding: 0,
        data: { values: [{}] },
        mark: { type: "ribbon", color: "blue" },
        encoding: {
            x: { value: 0.1 },
            xEnd: { value: 0.5 },
            x2: { value: 0.9 },
            x2End: { value: 0.7 },
        },
    });
    expect(path(view)).toBe(
        "M10 0L50 0C50 50 70 50 70 100L90 100C90 50 10 50 10 0Z"
    );
    view.disposeSubtree();
});

test("shared Sankey bounds include both far edges in domains, search and viewport reads", async () => {
    const { views } = await createTestEmbed({
        name: "flows",
        data: { values: [{ id: "A", a: 0, b: 10, c: 0, d: 9 }] },
        mark: { type: "ribbon", orient: "horizontal" },
        encoding: {
            y2End: { field: "d" },
            yEnd: { field: "b" },
            y: {
                field: "a",
                type: "quantitative",
                scale: { nice: false, zoom: true },
                axis: null,
            },
            y2: { field: "c" },
            search: { field: "id" },
        },
    });
    const target = createDatumSearch(views).findDatums("A", { limit: 1 })
        .matches[0].targets[0];
    expect(target.interval).toEqual([0, 10]);
    expect(target.scale.getDomain()).toEqual([0, 10]);
    await target.scale.zoomTo([6, 8]);
    expect(
        views.root().data.read({ scope: "viewport", limit: 1 }).rows
    ).toHaveLength(1);
});

test("viewport reads use only the scaled interval when the target is fixed", async () => {
    const { views, root } = await createTestEmbed({
        data: {
            values: [
                { a: 10, b: 2 },
                { a: 12, b: 14 },
            ],
        },
        mark: "ribbon",
        encoding: {
            x: {
                field: "a",
                type: "quantitative",
                scale: { domain: [4, 6], nice: false },
                axis: null,
            },
            xEnd: { field: "b" },
            x2: { value: 0.1 },
            x2End: { value: 0.9 },
            color: {
                field: "a",
                type: "quantitative",
                scale: { domain: { source: "viewport" }, zero: true },
            },
        },
    });
    expect(root.getScaleResolution("color").getDomain()).toEqual([0, 10]);
    const read = views.root().data.read({ scope: "viewport", limit: 2 });
    expect(read.rows).toMatchObject([{ a: 10, b: 2 }]);
});

test("both ends use the neighboring assembly, including an inverted target", async () => {
    // Reuse fields across assemblies to exercise linearization and gap-peer identity.
    /** @param {number} size */
    const assembly = (size) => ({
        contigs: [
            { name: "A", size },
            { name: "B", size: 100 },
        ],
    });
    /** @param {string} assembly @returns {import("../spec/view.js").UnitSpec} */
    const track = (assembly) => ({
        height: 10,
        mark: "point",
        encoding: {
            x: {
                field: "a",
                type: "locus",
                scale: { assembly, zoom: true },
                axis: null,
            },
        },
    });
    /** @type {import("../spec/root.js").RootSpec} */
    const spec = {
        config: { mark: { color: "blue" } },
        genomes: { one: assembly(100), two: assembly(300) },
        resolve: { scale: { x: "independent" } },
        spacing: 0,
        padding: 0,
        data: { values: [{ chr: "B", a: 20, b: 60 }] },
        vconcat: [
            track("one"),
            {
                name: "bridge",
                mark: { type: "ribbon", linkShape: "line" },
                height: 80,
                encoding: {
                    x2End: { chrom: "chr", pos: "a" },
                    x: { chrom: "chr", pos: "a", scale: { neighbor: "above" } },
                    xEnd: { chrom: "chr", pos: "b" },
                    x2: {
                        chrom: "chr",
                        pos: "b",
                        scale: { neighbor: "below" },
                    },
                },
            },
            track("two"),
        ],
    };
    const { view } = await createHeadlessEngine(spec, {
        contextOptions: { genomeStore: createRootGenomeStore(spec) },
    });
    const unit = view.getDescendants().find((v) => v.name === "bridge");
    if (!(unit instanceof UnitView)) throw new Error("Missing connector");
    const [row] = unit.getDataReadout().getData();
    expect(unit.getDataAccessor("xEnd")(row)).toBe(160);
    expect(unit.getDataAccessor("x2End")(row)).toBe(320);
    expect(path(view)).toBe("M60 10L80 10L80 90L90 90Z");
    const tooltip = createTooltipContext(row, unit.mark);
    expect(tooltip.genomicRows.map((r) => r.value)).toEqual([
        expect.stringMatching(/B.*→/),
        expect.stringMatching(/B.*←/),
    ]);
    // Public index-like domains include the last base.
    await unit.getEncodingScaleResolution("x2").zoomTo([300, 399]);
    expect(path(view)).toBe("M60 10L80 10L20 90L60 90Z");
    view.disposeSubtree();
});

test("a fixed locus boundary still contributes to a ribbon tooltip", async () => {
    const { root } = await createTestEmbed({
        assembly: "hg38",
        data: { values: [{ a: 10, b: 45 }] },
        mark: "ribbon",
        encoding: {
            x: { field: "a", type: "locus", axis: null },
            xEnd: { datum: 35 },
            x2: { datum: 60 },
            x2End: { field: "b" },
        },
    });
    if (!(root instanceof UnitView)) throw new Error("Missing ribbon");
    const [row] = root.getDataReadout().getData();
    expect(createTooltipContext(row, root.mark).genomicRows).toEqual([
        { key: "Source", value: "chr1:11-35 →" },
        { key: "Target", value: "chr1:46-60 ←" },
    ]);
});

test("a horizontal taper borrows the left scale for both intervals unless redirected", async () => {
    /** @param {number} max @returns {import("../spec/view.js").UnitSpec} */
    const track = (max) => ({
        width: 10,
        mark: "point",
        encoding: {
            y: {
                field: "a",
                type: "quantitative",
                scale: { domain: [0, max], nice: false },
                axis: null,
            },
        },
    });
    for (const redirect of [false, true]) {
        const { root } = await createTestEmbed({
            data: { values: [{ a: 1, b: 5, c: 3 }] },
            spacing: 0,
            padding: 0,
            config: { mark: { color: "red" } },
            resolve: { scale: { y: "independent" } },
            hconcat: [
                track(10),
                {
                    width: 80,
                    mark: {
                        type: "ribbon",
                        orient: "horizontal",
                        linkShape: "line",
                    },
                    encoding: {
                        y: { field: "a", scale: { neighbor: "left" } },
                        yEnd: { field: "b" },
                        y2: redirect
                            ? { field: "c", scale: { neighbor: "right" } }
                            : { field: "c" },
                        y2End: { field: "c" },
                    },
                },
                track(5),
            ],
        });
        expect(path(root)).toBe(
            redirect ? "M10 90L10 50L90 40L90 40Z" : "M10 90L10 50L90 70L90 70Z"
        );
    }
});

test("rejects navigation mappings based on just the starts", async () => {
    await expect(
        createHeadlessEngine({
            data: { values: [{}] },
            vconcat: [{ mark: "ribbon", mapNavigation: true }],
        })
    ).rejects.toThrow(/mapNavigation/);
});

test("rejects incomplete intervals", async () => {
    await expect(
        createHeadlessEngine({
            mark: "ribbon",
            data: { values: [{}] },
            encoding: { x: { value: 0 } },
        })
    ).rejects.toThrow(/xEnd/);
});

import { initializeColumnarViewData } from "@genome-spy/core/data/columnarViewBinding.js";
// @vitest-environment jsdom
// @ts-check
import { describe, expect, it } from "vitest";
import { prepareViewHierarchy } from "@genome-spy/core/genomeSpy/headlessBootstrap.js";
import { refreshVisibility } from "@genome-spy/core/genomeSpy/viewDataInit.js";
import { settleCanvasLayout } from "@genome-spy/core/rendering/canvasLayout.js";
import { createSvg } from "@genome-spy/core/svg/index.js";
import LayoutMotion from "@genome-spy/core/view/layout/layoutMotion.js";
import UnitView from "@genome-spy/core/view/unitView.js";
import { flushMicrotasks } from "../state/testUtils.js";
import { createSampleViewForTest } from "../testUtils/appTestUtils.js";
import {
    formatGroupLevelHeader,
    formatRemoveGroupLabel,
    formatUngroupLabel,
    getGroupLevelAtPosition,
} from "./sampleGroupView.js";

it.each([300, 40])(
    "projects nested group intervals with summaries at height %s",
    async (height) => {
        const { view, context } = await createSampleViewForTest({
            initializeFlow: false,
            disableGroupUpdates: false,
            spec: {
                config: { mark: { color: "black" } },
                data: {
                    values: ["A", "B", "C", "D"].map((sample) => ({
                        sample,
                        x: 0,
                    })),
                },
                samples: {},
                // Enable a real closeup scroll even in this small cohort.
                sampleLayout: { sampleHeight: 100, peekGroupSpacing: 1000 },
                spec: {
                    name: "sample-plot",
                    mark: "point",
                    encoding: {
                        sample: { field: "sample" },
                        x: {
                            field: "x",
                            type: "quantitative",
                            scale: { domain: [0, 1] },
                            axis: null,
                        },
                    },
                    aggregateSamples: [
                        {
                            height: 20,
                            mark: "point",
                            encoding: {
                                x: { field: "x", type: "quantitative" },
                            },
                        },
                    ],
                },
            },
        });
        const coreView =
            /** @type {import("@genome-spy/core/view/view.js").default} */ (
                /** @type {unknown} */ (view)
            );
        prepareViewHierarchy(coreView);
        await initializeColumnarViewData(coreView);
        // The live app has an initial layout before a user groups samples.
        createSvg({
            viewRoot: coreView,
            logicalWidth: 500,
            logicalHeight: height,
        });
        view.provenance.store.dispatch(
            view.actions.addMetadata({
                columnarMetadata: {
                    sample: ["A", "B", "C", "D"],
                    outer: [0, 0, 0, 1],
                    inner: ["first", "first", "last", "last"],
                },
                attributeDefs: {
                    outer: { type: "nominal", scale: { domain: [0, 1] } },
                    inner: {
                        type: "nominal",
                        scale: { domain: ["first", "last"] },
                    },
                },
            })
        );
        await view.metadataView.awaitMetadataReady();
        // Refresh while ungrouped so the hidden group marks leave their scales.
        await refreshVisibility(coreView);
        for (const specifier of ["outer", "inner"]) {
            view.intentExecutor.dispatch(
                view.actions.groupByNominal({
                    attribute: { type: "SAMPLE_ATTRIBUTE", specifier },
                })
            );
        }
        await flushMicrotasks();

        const { svg, warnings } = createSvg({
            viewRoot: coreView,
            logicalWidth: 500,
            logicalHeight: height,
        });
        const bounds = Array.from(
            svg.querySelectorAll(
                '[data-name="sample-groups"] [data-mark-type="rect"] path'
            ),
            (path) => {
                // Asymmetric rounded corners use a path whose first vertical edge
                // reaches the lower bound; corner radii do not alter either edge.
                const d = path.getAttribute("d");
                return [+d.match(/^M \S+ (\S+)/)[1], +d.match(/ V (\S+)/)[1]];
            }
        );
        const expected = view.locationManager
            .getLocations()
            .groups.filter((group) => group.key.depth > 0)
            .map(({ locSize }) => [
                view.childCoords.y + locSize.location,
                view.childCoords.y + locSize.location + locSize.size,
            ])
            .filter(([top, bottom]) => top < height && bottom > 0);

        expect(bounds).toHaveLength(expected.length);
        for (let i = 0; i < bounds.length; i++) {
            expect(Math.abs(bounds[i][0] - expected[i][0])).toBeLessThan(0.11);
            expect(Math.abs(bounds[i][1] - expected[i][1])).toBeLessThan(0.11);
        }
        expect(warnings).toEqual([]);

        if (height === 40) {
            // Fixed summaries exhaust the viewport: zero-height sample points
            // must be absent even though group chrome remains visible.
            expect(view.locationManager.getBandLayout().step).toBe(0);
            expect(
                svg.querySelectorAll(
                    '[data-name="sample-plot"] [data-mark-type="point"] circle'
                )
            ).toHaveLength(0);
        }

        if (height === 300) {
            expect(
                svg.querySelectorAll(
                    '[data-name="sample-plot"] [data-mark-type="point"] circle'
                )
            ).toHaveLength(4);
            const texts = svg.querySelectorAll(
                '[data-name="sample-groups"] text'
            );
            // Numeric zero must survive the group title fallback.
            expect(Array.from(texts, (text) => text.textContent)).toEqual([
                "0",
                "1",
                "first",
                "last",
                "last",
            ]);
            texts.forEach((text, i) => {
                const y = +text
                    .getAttribute("transform")
                    .match(/^translate\(\S+ (\S+)\)/)[1];
                expect(
                    Math.abs(y - (expected[i][0] + expected[i][1]) / 2)
                ).toBeLessThan(0.11);
            });

            // A nested ancestor spans the internal gap even when neither leaf
            // has a visible row or summary in the viewport.
            context.animator.requestTransition = (callback) =>
                callback(performance.now() + 1000);
            await view.locationManager.togglePeek(true, 80, "A");
            view.locationManager.setScrollOffset(400);
            const gap = createSvg({
                viewRoot: coreView,
                logicalWidth: 500,
                logicalHeight: height,
            });
            expect(
                gap.svg.querySelectorAll(
                    '[data-name="sample-plot"] [data-mark-type="point"] circle'
                )
            ).toHaveLength(0);
            const ancestor = gap.svg.querySelector(
                '[data-name="sample-groups"] [data-mark-type="rect"] path'
            );
            expect(ancestor).not.toBeNull();
            const d = ancestor.getAttribute("d");
            const top = +d.match(/^M \S+ (\S+)/)[1];
            const bottom = +d.match(/ V (\S+)/)[1];
            expect(top).toBeLessThan(view.childCoords.y);
            expect(bottom).toBeGreaterThan(
                view.childCoords.y + view.childCoords.height
            );
            expect(gap.warnings).toEqual([]);

            // Settled scrolling updates scalar resources while retaining the
            // group offset series used by GPU renderers.
            const groupMarks = view.sampleGroupView
                .getDescendants()
                .filter((descendant) => descendant instanceof UnitView)
                .map((descendant) => descendant.mark);
            for (const mark of groupMarks) {
                mark.initializeRenderingRevisions([]);
            }
            const revisions = groupMarks.map((mark) => ({
                configuration: mark.getRenderingRevision("configuration"),
                resources: mark.getRenderingRevision("resources"),
            }));
            view.locationManager.setScrollOffset(450);
            groupMarks.forEach((mark, index) => {
                expect(mark.getRenderingRevision("configuration")).toBe(
                    revisions[index].configuration
                );
                expect(mark.getRenderingRevision("resources")).toBeGreaterThan(
                    revisions[index].resources
                );
            });
        }
    }
);

it("keeps the plot and its grid aligned as groups split", async () => {
    const { view, context } = await createSampleViewForTest({
        initializeFlow: false,
        disableGroupUpdates: false,
        spec: {
            data: {
                values: [
                    { sample: "A", x: 0.25 },
                    { sample: "B", x: 0.75 },
                ],
            },
            samples: {},
            spec: {
                name: "plot",
                mark: "point",
                encoding: {
                    sample: { field: "sample" },
                    x: {
                        field: "x",
                        type: "quantitative",
                        axis: { grid: true },
                    },
                },
            },
        },
    });
    const root =
        /** @type {import("@genome-spy/core/view/view.js").default} */ (
            /** @type {unknown} */ (view)
        );
    prepareViewHierarchy(root);
    await initializeColumnarViewData(root);
    view.provenance.store.dispatch(
        view.actions.addMetadata({
            columnarMetadata: {
                sample: ["A", "B"],
                patient: ["P", "P"],
                time: ["first", "last"],
            },
            attributeDefs: {
                patient: { type: "nominal", scale: { domain: ["P"] } },
                time: { type: "nominal", scale: { domain: ["first", "last"] } },
            },
        })
    );
    await view.metadataView.awaitMetadataReady();
    const plot = root
        .getDescendants()
        .find((descendant) => descendant.name === "plot");
    const plotBounds = () => plot.facetCoords.values().next().value.presented();
    const surface = {
        getLogicalCanvasSize: () => ({ width: 400, height: 160 }),
        getDevicePixelRatio: () => 1,
        invalidateSize: () => false,
    };
    settleCanvasLayout(root, surface);

    /** @param {string} specifier */
    const groupBy = async (specifier) => {
        view.dispatchAttributeAction(
            view.actions.groupByNominal({
                attribute: { type: "SAMPLE_ATTRIBUTE", specifier },
            })
        );
        await flushMicrotasks();
    };
    await groupBy("patient");
    await refreshVisibility(root);
    const grid = /** @type {UnitView} */ (
        root
            .getDescendants()
            .find((descendant) => descendant.name === "grid_lines")
    );

    // Start from the painted single-level layout, with the column already visible.
    context.animator.transitionsEnabled = true;
    const motion = (context.layoutMotion = new LayoutMotion(context.animator));
    motion.painted(settleCanvasLayout(root, surface));
    const start = plotBounds().x;
    await groupBy("time");
    const { layoutResult } = settleCanvasLayout(root, surface);
    const gridDraws = layoutResult
        .getMarkOccurrences((mark) => mark === grid.mark)
        .get(grid.mark);
    expect(gridDraws).toHaveLength(2);

    const expectAlignedGrid = () => {
        const { x, width } = plotBounds();
        const horizontal = [x, width];
        for (const { coords, options } of gridDraws) {
            const grid = coords.presented();
            const clip = options.clip.rect.presented();
            expect([grid.x, grid.width]).toEqual(horizontal);
            expect([clip.x, clip.width]).toEqual(horizontal);
        }
    };
    motion.advance(0);
    expect(plotBounds().x).toBeCloseTo(start);
    expectAlignedGrid();
    motion.advance(110);
    const intermediate = plotBounds().x;
    expectAlignedGrid();
    expect(gridDraws[0].coords.presented().y).toBeLessThan(
        gridDraws[1].coords.presented().y
    );
    motion.advance(220);
    expect(intermediate).toBeGreaterThan(start);
    expect(intermediate).toBeLessThan(plotBounds().x);
});

describe("SampleGroupView helpers", () => {
    it("resolves group levels from horizontal level regions", () => {
        expect(getGroupLevelAtPosition(0, 72, 3)).toBe(1);
        expect(getGroupLevelAtPosition(23.9, 72, 3)).toBe(1);
        expect(getGroupLevelAtPosition(24, 72, 3)).toBe(2);
        expect(getGroupLevelAtPosition(47.9, 72, 3)).toBe(2);
        expect(getGroupLevelAtPosition(48, 72, 3)).toBe(3);
        expect(getGroupLevelAtPosition(71.9, 72, 3)).toBe(3);
    });

    it("rejects positions outside level regions", () => {
        expect(getGroupLevelAtPosition(-1, 72, 3)).toBeUndefined();
        expect(getGroupLevelAtPosition(72, 72, 3)).toBeUndefined();
        expect(getGroupLevelAtPosition(0, 72, 0)).toBeUndefined();
        expect(getGroupLevelAtPosition(0, 0, 3)).toBeUndefined();
    });

    it("formats level-specific context menu labels", () => {
        expect(formatGroupLevelHeader("Diagnosis", 1, 1)).toBe("Diagnosis");
        expect(formatGroupLevelHeader("Diagnosis", 1, 2)).toBe(
            "Diagnosis (level 1)"
        );
        expect(formatRemoveGroupLabel("Adenocarcinoma")).toBe(
            "Remove group Adenocarcinoma"
        );
        expect(formatUngroupLabel(1)).toBe("Ungroup");
        expect(formatUngroupLabel(2)).toBe("Ungroup from this level");
    });
});

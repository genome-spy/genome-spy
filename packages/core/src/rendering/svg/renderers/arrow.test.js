// @vitest-environment jsdom

import { describe, expect, test } from "vitest";
import { createHeadlessEngine } from "../../../genomeSpy/headlessBootstrap.js";
import { createSvg } from "../index.js";

describe("SVG arrow renderer", () => {
    // Unit vectors keep the projected segment lengths identical in every case.
    test.each([
        ["forward", 1, 0],
        ["reverse", 1, 0],
        ["forward", 0, 1],
        ["reverse", 0.6, 0.8],
    ])(
        "viewport heads stay put as a %s segment along (%s, %s) stretches",
        async (direction, dx, dy) => {
            const paths = [];
            // Both intervals contain the same complete heads at 20 px intervals.
            for (const [start, end] of [
                [0.08, 0.88],
                [0.12, 0.95],
            ]) {
                const { view } = await createHeadlessEngine({
                    data: { values: [{}] },
                    mark: {
                        type: "arrow",
                        direction: /** @type {"forward" | "reverse"} */ (
                            direction
                        ),
                        size: 2,
                        headWidth: 4,
                        headSpacing: 10,
                        headAnchor: "viewport",
                        stem: false,
                        fill: "black",
                        stroke: null,
                    },
                    encoding: {
                        x: { value: dx ? start * dx : 0.5 },
                        x2: { value: dx ? end * dx : 0.5 },
                        y: { value: dy ? 1 - start * dy : 0.5 },
                        y2: { value: dy ? 1 - end * dy : 0.5 },
                    },
                });
                try {
                    const { svg } = createSvg({
                        viewRoot: view,
                        logicalWidth: 100,
                        logicalHeight: 100,
                    });
                    const path = svg.querySelector(
                        '[data-mark-type="arrow"] path'
                    );
                    paths.push(path.getAttribute("d"));
                } finally {
                    view.disposeSubtree();
                }
            }
            expect(paths[0].match(/\bM /g)).toHaveLength(4);
            expect(paths[0]).toBe(paths[1]);
        }
    );

    test.each([true, false])(
        "exports a headless arrow with stem %s",
        async (stem) => {
            const { view } = await createHeadlessEngine({
                data: { values: [{}] },
                mark: {
                    type: "arrow",
                    direction: "none",
                    size: 10,
                    fill: "black",
                    stroke: null,
                    headPlacement: "outside",
                    startNotch: true,
                    headSpacing: 2,
                    stem,
                },
                encoding: {
                    x: { value: 0.2 },
                    x2: { value: 0.8 },
                    y: { value: 0.5 },
                },
            });
            try {
                const { svg } = createSvg({
                    viewRoot: view,
                    logicalWidth: 100,
                    logicalHeight: 100,
                    background: null,
                });
                const paths = Array.from(
                    svg.querySelectorAll('[data-mark-type="arrow"] path')
                );
                expect(paths.map((path) => path.getAttribute("d"))).toEqual(
                    stem ? ["M 80 50 L 80 55 L 20 55 L 20 45 L 80 45 Z"] : []
                );
            } finally {
                view.disposeSubtree();
            }
        }
    );

    test("exports basic forward and reverse arrows as paths", async () => {
        const { view } = await createHeadlessEngine({
            data: {
                values: [
                    { y: 0.3, direction: "forward", color: "#5b8def" },
                    { y: 0.7, direction: "reverse", color: "#ef5b8d" },
                ],
            },
            mark: {
                type: "arrow",
                size: 10,
                headWidth: 2,
                stroke: "black",
                strokeWidth: 1,
            },
            encoding: {
                x: { value: 0.2 },
                x2: { value: 0.8 },
                y: { field: "y", type: "quantitative", scale: null },
                direction: {
                    field: "direction",
                    type: "nominal",
                    scale: null,
                },
                fill: { field: "color", type: "nominal", scale: null },
            },
        });

        const { svg, warnings } = createSvg({
            viewRoot: view,
            logicalWidth: 100,
            logicalHeight: 100,
            background: null,
        });
        const arrows = Array.from(
            svg.querySelectorAll('[data-mark-type="arrow"] path')
        );

        expect(arrows).toHaveLength(2);
        expect(arrows.map((arrow) => arrow.getAttribute("fill"))).toEqual([
            "#5b8def",
            "#ef5b8d",
        ]);
        expect(svg.querySelector('[data-mark-type="arrow"] > g')).toBeNull();
        expect(arrows[0].getAttribute("d")).toContain("80 70");
        expect(arrows[1].getAttribute("d")).toContain("20 30");
        expect(warnings).toEqual([]);
    });

    test("exports an open arrowhead without a stem", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: [{}] },
            mark: {
                type: "arrow",
                headShape: "open",
                stem: false,
                size: 4,
                fill: "black",
                stroke: null,
            },
            encoding: {
                x: { value: 0.2 },
                x2: { value: 0.8 },
                y: { value: 0.5 },
            },
        });

        const { svg, warnings } = createSvg({
            viewRoot: view,
            logicalWidth: 100,
            logicalHeight: 100,
            background: null,
        });

        expect(
            svg.querySelectorAll('[data-mark-type="arrow"] path')
        ).toHaveLength(1);
        expect(warnings).toEqual([]);
    });

    test("exports bidirectional heads and ignores one-way decorations", async () => {
        /** @param {boolean} decorated */
        const createPath = async (decorated) => {
            const { view } = await createHeadlessEngine({
                data: { values: [{}] },
                mark: {
                    type: "arrow",
                    direction: /** @type {any} */ ("both"),
                    size: 10,
                    headWidth: 2,
                    startNotch: decorated,
                    headSpacing: decorated ? 2 : null,
                    fill: "black",
                    stroke: null,
                },
                encoding: {
                    x: { value: 0.2 },
                    x2: { value: 0.8 },
                    y: { value: 0.5 },
                },
            });
            return (
                createSvg({
                    viewRoot: view,
                    logicalWidth: 100,
                    logicalHeight: 100,
                    background: null,
                })
                    .svg.querySelector('[data-mark-type="arrow"] path')
                    ?.getAttribute("d") ?? ""
            );
        };
        const decorated = await createPath(true);

        expect(decorated).toContain("20 50");
        expect(decorated).toContain("80 50");
        expect(decorated.match(/\bM /g)).toHaveLength(3);
        expect(decorated).toBe(await createPath(false));
    });

    test("exports diagonal arrow geometry", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: [{ x: 0.2, y: 0.2, x2: 0.8, y2: 0.8 }] },
            mark: {
                type: "arrow",
                size: 8,
                fill: "#5b8def",
                stroke: "black",
            },
            encoding: {
                x: { field: "x", type: "quantitative", scale: null },
                x2: { field: "x2" },
                y: { field: "y", type: "quantitative", scale: null },
                y2: { field: "y2" },
            },
        });

        const { svg } = createSvg({
            viewRoot: view,
            logicalWidth: 100,
            logicalHeight: 100,
            background: null,
        });
        const body = svg.querySelector('[data-mark-type="arrow"] path');

        expect(body?.getAttribute("d")).toContain("80 20");
    });

    test("exports arrow start and head notches", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: [{ y: 0.35 }, { y: 0.65 }] },
            mark: {
                type: "arrow",
                size: 10,
                headWidth: 3,
                headAngle: 45,
                headNotchAngle: 60,
                startNotch: true,
                fill: "black",
                stroke: null,
            },
            encoding: {
                x: { value: 0.2 },
                x2: { value: 0.8 },
                y: { field: "y", type: "quantitative", scale: null },
            },
        });

        const { svg, warnings } = createSvg({
            viewRoot: view,
            logicalWidth: 100,
            logicalHeight: 100,
            background: null,
        });
        const bodies = Array.from(
            svg.querySelectorAll('[data-mark-type="arrow"] path')
        );

        // The start notch is five pixels deep for a 45-degree, 10-pixel stem.
        expect(bodies[0].getAttribute("d")).toContain("25 65");
        expect(warnings).toEqual([]);
    });

    test("exports notched standalone heads and short-arrow blunting", async () => {
        const { view: notchedView } = await createHeadlessEngine({
            data: { values: [{}] },
            mark: {
                type: "arrow",
                stem: false,
                size: 10,
                headWidth: 3,
                headAngle: 45,
                headNotchAngle: 60,
                fill: "black",
                stroke: null,
            },
            encoding: {
                x: { value: 0.2 },
                x2: { value: 0.8 },
                y: { value: 0.5 },
            },
        });
        const { svg: notchedSvg } = createSvg({
            viewRoot: notchedView,
            logicalWidth: 100,
            logicalHeight: 100,
            background: null,
        });

        expect(
            notchedSvg
                .querySelector('[data-mark-type="arrow"] path')
                ?.getAttribute("d")
        ).toContain("73.7 50");

        const { view: shortView } = await createHeadlessEngine({
            data: { values: [{}] },
            mark: {
                type: "arrow",
                size: 10,
                headWidth: 3,
                headAngle: 45,
                minStemLength: 15,
                fill: "black",
                stroke: null,
            },
            encoding: {
                x: { value: 0.4 },
                x2: { value: 0.6 },
                y: { value: 0.5 },
            },
        });
        const { svg: shortSvg, warnings } = createSvg({
            viewRoot: shortView,
            logicalWidth: 100,
            logicalHeight: 100,
            background: null,
        });

        // The configured 15-pixel head is blunted to preserve 15 pixels of stem.
        expect(
            shortSvg
                .querySelector('[data-mark-type="arrow"] path')
                ?.getAttribute("d")
        ).toContain("55 65");
        expect(warnings).toEqual([]);
    });

    test("preserves minimum stem length in block-notch arrows", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: [{}] },
            mark: {
                type: "arrow",
                style: "arrow-block-notch",
                size: 10,
                fill: "black",
                stroke: null,
            },
            encoding: {
                x: { value: 0.4 },
                x2: { value: 0.58 },
                y: { value: 0.5 },
            },
        });
        const { svg, warnings } = createSvg({
            viewRoot: view,
            logicalWidth: 100,
            logicalHeight: 100,
            background: null,
        });
        const body = svg.querySelector('[data-mark-type="arrow"] path');

        // The start notch is shortened to leave the configured 15-pixel stem.
        expect(body?.getAttribute("d")).toContain("43 50");
        expect(warnings).toEqual([]);
    });

    test.each(["triangle", "open"])(
        "merges repeated %s heads and the stem into one path",
        async (headShape) => {
            const { view } = await createHeadlessEngine({
                data: { values: [{}] },
                mark: {
                    type: "arrow",
                    headShape: /** @type {"triangle" | "open"} */ (headShape),
                    headSpacing: 3,
                    size: 4,
                    fill: "#5b8def",
                    stroke: "black",
                    strokeWidth: 1,
                },
                encoding: {
                    x: { value: 0.2 },
                    x2: { value: 0.8 },
                    y: { value: 0.5 },
                },
            });

            const { svg, warnings } = createSvg({
                viewRoot: view,
                logicalWidth: 100,
                logicalHeight: 100,
                background: null,
            });
            const path = svg.querySelector('[data-mark-type="arrow"] > path');
            const pathData = path?.getAttribute("d") ?? "";

            expect(
                svg.querySelectorAll('[data-mark-type="arrow"] > path')
            ).toHaveLength(1);
            expect(pathData.match(/\bM /g)).toHaveLength(1);
            expect(pathData).toContain("80 50");
            expect(pathData).toContain("62 56");
            expect(warnings).toEqual([]);
        }
    );

    test.each(["triangle", "open"])(
        "keeps repeated %s geometry when an invisible border changes width",
        async (headShape) => {
            const paths = [];
            for (const strokeWidth of [0, 4, 24]) {
                const { view } = await createHeadlessEngine({
                    data: { values: [{}] },
                    mark: {
                        type: "arrow",
                        headShape: /** @type {"triangle" | "open"} */ (
                            headShape
                        ),
                        stem: false,
                        size: 8,
                        headWidth: 2,
                        headSpacing: 0.5,
                        fill: "red",
                        stroke: "blue",
                        strokeOpacity: 0,
                        strokeWidth,
                    },
                    encoding: {
                        x: { value: 0.08 },
                        x2: { value: 0.56 },
                        y: { value: 0.5 },
                    },
                });
                const { svg } = createSvg({
                    viewRoot: view,
                    logicalWidth: 100,
                    logicalHeight: 100,
                    background: null,
                });
                const path = svg
                    .querySelector('[data-mark-type="arrow"] > path')
                    .getAttribute("d");
                expect(path.match(/\bM /g).length).toBeGreaterThan(1);
                paths.push(path);
            }
            expect(paths[1]).toBe(paths[0]);
            expect(paths[2]).toBe(paths[0]);
        }
    );

    test("skips polygon union for fill-only repeated heads", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: [{}] },
            mark: {
                type: "arrow",
                headSpacing: 3,
                size: 4,
                fill: "black",
                stroke: null,
            },
            encoding: {
                x: { value: 0.2 },
                x2: { value: 0.8 },
                y: { value: 0.5 },
            },
        });

        const { svg } = createSvg({
            viewRoot: view,
            logicalWidth: 100,
            logicalHeight: 100,
            background: null,
        });
        const pathData =
            svg
                .querySelector('[data-mark-type="arrow"] > path')
                ?.getAttribute("d") ?? "";

        expect(pathData.match(/\bM /g)?.length).toBeGreaterThan(1);
    });
});

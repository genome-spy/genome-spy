import { expect, test, vi } from "vitest";

import Animator from "../../utils/animator.js";
import { clipViewBounds } from "../renderingContext/clipOptions.js";
import ViewRenderingContext from "../renderingContext/viewRenderingContext.js";
import LayoutMotion from "./layoutMotion.js";
import Rectangle from "./rectangle.js";
import { createLayoutResult } from "./layoutResult.js";

test("records and replays ordered layout operations", () => {
    const child = createView("child");
    const mark = createMark();
    const root = createView("root", (context, coords, options) => {
        expect(context.getDevicePixelRatio()).toBe(1.5);
        expect(options).toEqual({ firstFacet: true });

        context.pushView(root, coords);
        context.beginSampleFacetBatch();
        context.pushView(child, coords);
        context.renderMark(mark, { facetId: ["sample-1"] });
        context.popView(child);
        context.endSampleFacetBatch();
        context.popView(root);
    });

    const result = createLayoutResult(root, Rectangle.create(0, 0, 100, 50), {
        devicePixelRatio: 1.5,
        renderingOptions: { firstFacet: true },
    });
    const context = new InspectRenderingContext();

    result.collectRenderCommands(context);

    expect(context.operations).toEqual([
        "push:root",
        "beginSampleFacetBatch",
        "push:child",
        "mark:sample-1",
        "pop:child",
        "endSampleFacetBatch",
        "pop:root",
    ]);
});

test("isolates option envelopes while preserving live geometry", () => {
    const mark = createMark();
    const locSize = { location: 0, size: 10 };
    const clipRect = Rectangle.create(0, 0, 100, 50);
    const options = {
        facetId: ["sample-1"],
        firstFacet: true,
        sampleFacetRenderingOptions: {
            locSize,
            pixelToUnit: 0.02,
        },
        clip: {
            rect: clipRect,
            clipX: true,
            clipY: false,
        },
    };
    const root = createView("root", (context, coords) => {
        context.pushView(root, coords);
        context.renderMark(mark, options);
        context.popView(root);
    });
    const coords = Rectangle.create(0, 0, 100, 50);
    const first = createLayoutResult(root, coords);

    options.facetId = ["sample-2"];
    options.firstFacet = false;
    options.sampleFacetRenderingOptions.pixelToUnit = 0.04;
    options.clip.clipX = false;
    locSize.location = 5;
    const second = createLayoutResult(root, coords);

    const firstOptions = collectRenderingOptions(first);
    const secondOptions = collectRenderingOptions(second);

    expect(firstOptions).toMatchObject({
        facetId: ["sample-1"],
        firstFacet: true,
        sampleFacetRenderingOptions: { pixelToUnit: 0.02 },
        clip: { clipX: true, clipY: false },
    });
    expect(secondOptions).toMatchObject({
        facetId: ["sample-2"],
        firstFacet: false,
        sampleFacetRenderingOptions: { pixelToUnit: 0.04 },
        clip: { clipX: false, clipY: false },
    });
    expect(firstOptions.sampleFacetRenderingOptions.locSize).toBe(locSize);
    expect(secondOptions.sampleFacetRenderingOptions.locSize).toBe(locSize);
    expect(firstOptions.sampleFacetRenderingOptions.locSize.location).toBe(5);
    expect(firstOptions.clip.rect).toBe(clipRect);
    expect(secondOptions.clip.rect).toBe(clipRect);
});

test("animates a shared sample pane and clip across a change in row count", () => {
    const animator = new Animator(() => {});
    vi.spyOn(animator, "requestRender").mockImplementation(() => {});
    const motion = new LayoutMotion(animator);
    const view = createView("sample-plot");
    const mark = createMark();
    const owner = {};

    /** @param {string[]} rows @param {Rectangle} coords @param {Rectangle} [clipRect] */
    const arrange = (rows, coords, clipRect = coords) => {
        const clip = { rect: clipRect, clipX: true, clipY: true };
        const root = createView("root", (context) => {
            context.withSamplePaneBounds({ owner, coords, clipRect }, () => {
                context.beginSampleFacetBatch();
                view.facetCoords.clear();
                for (const row of rows) {
                    view.facetCoords.set(row, clipViewBounds(coords, clip));
                    context.pushView(view, coords);
                    context.renderMark(mark, { facetId: [row], clip });
                    context.popView(view);
                }
                context.endSampleFacetBatch();
            });
        });
        const canvasSize = { width: 120, height: 40 };
        return {
            layoutResult: createLayoutResult(root, coords),
            canvasSize,
            devicePixelRatio: 1,
            screenDpr: 1,
        };
    };

    motion.painted(arrange(["a", "b", "c"], Rectangle.create(80, 0, 40, 40)));
    motion.requested = true;
    const prepare = motion.beginLayout();
    const pass = arrange(
        ["d", "e"],
        Rectangle.create(0, 0, 120, 40),
        Rectangle.create(0, 8, 120, 32)
    );
    prepare(pass);

    motion.advance(16);
    const draws = pass.layoutResult.getMarkOccurrences(() => true).get(mark);
    expect(draws.map(({ options }) => options.facetId[0])).toEqual(["d", "e"]);
    expect(draws.map(({ coords }) => coords.presented().x)).toEqual([80, 80]);

    motion.advance(126);
    for (const { coords, options } of draws) {
        expect(coords.presented()).toEqual(Rectangle.create(10, 0, 110, 40));
        expect(options.clip.rect.presented()).toEqual(
            Rectangle.create(10, 7, 110, 33)
        );
    }
    const clippedBounds = Rectangle.create(10, 7, 110, 33);
    expect(view.facetCoords.get("d").presented()).toEqual(clippedBounds);

    motion.painted(pass);
    motion.requested = true;
    const retarget = motion.beginLayout();
    const reverse = arrange(["a", "b", "c"], Rectangle.create(80, 0, 40, 40));
    retarget(reverse);
    motion.advance(142);
    const [draw] = reverse.layoutResult
        .getMarkOccurrences(() => true)
        .get(mark);
    expect(draw.options.clip.rect.presented()).toEqual(clippedBounds);
    expect(view.facetCoords.get("a").presented()).toEqual(clippedBounds);
});

test("rejects unbalanced layout scopes", () => {
    const child = createView("child");
    const wrongView = createView("wrong");
    const unbalancedViews = createView("root", (context, coords) => {
        context.pushView(child, coords);
        context.popView(wrongView);
    });
    const unclosedBatch = createView("root", (context) => {
        context.beginSampleFacetBatch();
    });
    const coords = Rectangle.create(0, 0, 100, 50);

    expect(() => createLayoutResult(unbalancedViews, coords)).toThrow(
        "Unbalanced view scope"
    );
    expect(() => createLayoutResult(unclosedBatch, coords)).toThrow(
        "Unclosed sample facet batch scope"
    );
});

class InspectRenderingContext extends ViewRenderingContext {
    /** @type {string[]} */
    operations = [];

    /** @type {import("../../types/rendering.js").RenderingOptions[]} */
    renderingOptions = [];

    constructor() {
        super({ picking: false });
    }

    /** @override */
    beginSampleFacetBatch() {
        this.operations.push("beginSampleFacetBatch");
    }

    /** @override */
    endSampleFacetBatch() {
        this.operations.push("endSampleFacetBatch");
    }

    /**
     * @param {import("../view.js").default} view
     * @override
     */
    pushView(view) {
        this.operations.push("push:" + view.name);
    }

    /**
     * @param {import("../view.js").default} view
     * @override
     */
    popView(view) {
        this.operations.push("pop:" + view.name);
    }

    /**
     * @param {import("../../marks/mark.js").default} _mark
     * @param {import("../../types/rendering.js").RenderingOptions} options
     * @override
     */
    renderMark(_mark, options) {
        this.renderingOptions.push(options);
        this.operations.push("mark:" + options.facetId[0]);
    }
}

/**
 * @param {string} name
 * @param {(
 *     context: ViewRenderingContext,
 *     coords: Rectangle,
 *     options: import("../../types/rendering.js").RenderingOptions
 * ) => void} [arrange]
 * @returns {import("../view.js").default}
 */
function createView(name, arrange = () => undefined) {
    return /** @type {import("../view.js").default} */ (
        /** @type {unknown} */ ({ name, arrange, facetCoords: new Map() })
    );
}

/** @returns {import("../../marks/mark.js").default} */
function createMark() {
    return /** @type {import("../../marks/mark.js").default} */ (
        /** @type {unknown} */ ({})
    );
}

/**
 * @param {import("./layoutResult.js").default} result
 * @returns {import("../../types/rendering.js").RenderingOptions}
 */
function collectRenderingOptions(result) {
    const context = new InspectRenderingContext();
    result.collectRenderCommands(context);
    return context.renderingOptions[0];
}

import { describe, expect, test } from "vitest";
import Rectangle from "./layout/rectangle.js";
import { getScaleProjectionCoords } from "./scaleProjection.js";

/**
 * @param {number} x
 * @param {number} width
 * @param {object[]} ancestors
 * @param {boolean} [visible]
 */
function createMember(x, width, ancestors, visible = true) {
    const view = /** @type {any} */ ({
        coords: Rectangle.create(x, 0, width, 100),
        isVisible: () => visible,
        getLayoutAncestors: () => [view, ...ancestors],
        layoutParent: ancestors[0],
    });

    return { view };
}

describe("scale projections", () => {
    test("only includes visible plot members in the requested layout scope", () => {
        const scope = {
            /** @returns {object} */
            getAnnotationLayer: () => annotation,
        };
        const annotation = { layoutParent: scope };
        const scaleResolution = {
            getOrderedMembers: () => [
                createMember(10, 100, [scope]),
                createMember(0, 100, [scope], false),
                createMember(200, 50, []),
                // An overlay shares the scale but must not expand the plot.
                createMember(0, 300, [annotation, scope]),
            ],
        };

        const projection = getScaleProjectionCoords(
            /** @type {any} */ (scaleResolution),
            "x",
            Rectangle.create(0, 0, 300, 100),
            /** @type {any} */ (scope)
        );

        expect(projection.x).toBe(10);
        expect(projection.width).toBe(100);
    });
});

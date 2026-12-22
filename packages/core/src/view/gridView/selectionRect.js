import { createGeneratedChromeOverlay } from "./generatedChromeOverlay.js";
import {
    createSelectionRectSpec,
    INTERVAL_DRAG_ACTIVE_PARAM,
} from "./selectionRectSpec.js";

export { INTERVAL_DRAG_ACTIVE_PARAM };

/**
 * @typedef {import("../../spec/channel.js").PrimaryPositionalChannel} PrimaryPositionalChannel
 * @typedef {ReturnType<typeof createSelectionRectOverlay>} SelectionRectOverlay
 */

/**
 * Creates a generated chrome overlay for an interval selection rectangle.
 *
 * @param {{
 *     selectionExpression: string,
 *     channels: PrimaryPositionalChannel[],
 *     brushConfig?: import("../../spec/parameter.js").BrushConfig,
 *     context: import("../../types/viewContext.js").default,
 *     layoutParent: import("../containerView.js").default,
 *     dataParent: import("../view.js").default,
 *     scaleResolutionSource: { getScaleResolution: (channel: PrimaryPositionalChannel) => import("../../scales/scaleResolution.js").default },
 *     name?: string,
 * }} options
 */
export function createSelectionRectOverlay({
    selectionExpression,
    channels,
    brushConfig = {},
    context,
    layoutParent,
    dataParent,
    scaleResolutionSource,
    name = "selectionRect",
}) {
    const { zindex = 1, ...brushMarkProps } = brushConfig;

    const overlay = createGeneratedChromeOverlay({
        spec: createSelectionRectSpec({
            scaleResolutionSource,
            selectionExpression,
            channels,
            brushConfig: brushMarkProps,
        }),
        context,
        layoutParent,
        dataParent,
        name,
        zindex,
    });

    return {
        ...overlay,
        /** @param {boolean} translating */
        setDragActive(translating) {
            overlay.view.paramRuntime.setValue(
                INTERVAL_DRAG_ACTIVE_PARAM,
                translating
            );
        },
    };
}

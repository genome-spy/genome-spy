import { propagateInteraction } from "./interactionRouting.js";
import ContainerView from "./containerView.js";
import { FlexDimensions } from "./layout/flexLayout.js";
import Rectangle from "./layout/rectangle.js";
import {
    clipCoords,
    normalizeClipOptions,
} from "./renderingContext/clipOptions.js";

/**
 * Rotation experiment. The container owns physical coordinates while its
 * single child is arranged exactly as a horizontal track.
 * @extends {ContainerView<import("../spec/view.js").LayerSpec>}
 */
export default class RotatedView extends ContainerView {
    /** @type {import("./view.js").default} */
    track;

    async initializeChildren() {
        this.track = await this.context.createOrImportView(
            this.spec.layer[0],
            this,
            this,
            "track",
            undefined,
            { rotatedRoot: true, resolutionBoundaryChannels: ["x", "y"] }
        );
    }

    *[Symbol.iterator]() {
        if (this.track) yield this.track;
    }

    /** @param {import("../utils/interaction.js").default} event */
    propagateInteraction(event) {
        propagateInteraction(this, event, () =>
            this.track.propagateInteraction(event)
        );
    }

    getSize() {
        if (!this.isConfiguredVisible()) return super.getSize();
        return new FlexDimensions(
            this.track.getSize().height,
            super.getSize().height
        );
    }

    /** @type {import("../types/rendering.js").ArrangeMethod} */
    arrange(context, coords, options = {}) {
        if (!this.isConfiguredVisible()) return;
        super.arrange(context, coords, options);
        context.pushView(this, coords);
        const local = Rectangle.create(0, 0, coords.height, coords.width);
        const visible = clipCoords(coords, normalizeClipOptions(options));
        const clipRect = Rectangle.create(
            coords.y2 - visible.y2,
            visible.x - coords.x,
            visible.height,
            visible.width
        );
        this.track.arrange(context, local, {
            ...options,
            rotation: { frame: coords, visible },
            clip: undefined,
            clipRect,
        });
        context.popView(this);
    }
}

/** Resolve a physical alignment check against a track's authored channels.
 * @param {import("./view.js").default} view
 * @param {import("../spec/channel.js").PrimaryPositionalChannel} channel
 */
export function localTrackChannel(view, channel) {
    for (let ancestor = view; ancestor; ancestor = ancestor.layoutParent) {
        if (ancestor.options.rotatedRoot) return channel === "x" ? "y" : "x";
    }
    return channel;
}

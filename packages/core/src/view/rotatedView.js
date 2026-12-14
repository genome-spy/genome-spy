import { propagateInteraction } from "./interactionRouting.js";
import ContainerView from "./containerView.js";
import { FlexDimensions } from "./layout/flexLayout.js";
import Padding from "./layout/padding.js";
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
    /** @type {import("./concatView.js").default} */
    grid;

    async initializeChildren() {
        this.grid = /** @type {import("./concatView.js").default} */ (
            await this.context.createOrImportView(
                {
                    vconcat: [this.spec.layer[0]],
                    config: {
                        axisRight: {
                            labelAngle: 90,
                            labelAlign: "center",
                            labelBaseline: "bottom",
                        },
                    },
                },
                this,
                this,
                "track",
                undefined,
                {
                    rotatedRoot: true,
                    reverseQuantitativeY:
                        this.layoutParent.options.surroundSide === "right",
                    resolutionBoundaryChannels: ["x", "y"],
                }
            )
        );
    }

    *[Symbol.iterator]() {
        if (this.grid) yield this.grid;
    }

    /** @param {import("../utils/interaction.js").default} event */
    propagateInteraction(event) {
        propagateInteraction(this, event, () =>
            this.grid.children[0].propagateInteraction(event)
        );
    }

    // Reserve the local guides outside the physical plot so controllers
    // and aligned tracks continue to use only the data rectangle.
    getPadding() {
        const { top, right, bottom, left } = this.grid.getOverhang();
        return new Padding(right, bottom, left, top);
    }

    getSize() {
        if (!this.isConfiguredVisible()) return super.getSize();
        const plot = this.grid
            .getSize()
            .subtractPadding(this.grid.getOverhang());
        return new FlexDimensions(plot.height, plot.width);
    }

    /** @type {import("../types/rendering.js").ArrangeMethod} */
    arrange(context, coords, options = {}) {
        if (!this.isConfiguredVisible()) return;
        super.arrange(context, coords, options);
        coords = coords.expand(this.getPadding());
        context.pushView(this, coords);
        const local = Rectangle.create(0, 0, coords.height, coords.width);
        const canvas = this.getLayoutAncestors().at(-1).layoutCoords;
        const visible = clipCoords(canvas, normalizeClipOptions(options));
        const clipRect = Rectangle.create(
            coords.y2 - visible.y2,
            visible.x - coords.x,
            visible.height,
            visible.width
        );
        this.grid.arrange(context, local, {
            ...options,
            rotationFrame: coords,
            clip: { rect: clipRect, clipX: true, clipY: true },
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

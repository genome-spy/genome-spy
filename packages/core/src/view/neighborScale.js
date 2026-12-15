import { isInChromeSubtree } from "./viewChrome.js";
import ViewError from "./viewError.js";
import {
    isHConcatSpec,
    isVConcatSpec,
    isLayerSpec,
    isUnitSpec,
} from "./viewSpecGuards.js";
import { getResolvedTriangleDirection } from "./triangleProjection.js";
import { invalidate } from "../utils/propertyCacher.js";

/** @typedef {import("./view.js").default} View */
/** @typedef {import("./unitView.js").default} Unit */
/** @typedef {import("../spec/channel.js").PositionalChannel} Position */
/** @typedef {import("../spec/channel.js").NeighborScale["neighbor"]} Direction */
/** @typedef {{target:View, resolution:import("../scales/scaleResolution.js").default}} NeighborBinding */

/**
 * @param {unknown} def
 * @returns {Direction | undefined}
 */
export function neighborDirection(def) {
    if (
        def &&
        typeof def === "object" &&
        "scale" in def &&
        def.scale &&
        typeof def.scale === "object" &&
        "neighbor" in def.scale
    ) {
        return /** @type {Direction} */ (def.scale.neighbor);
    }
}

/**
 * A secondary data endpoint follows the primary unless explicitly redirected.
 * @param {import("../spec/channel.js").Encoding} encoding
 * @param {Position} channel
 */
export function endpointDirection(encoding, channel) {
    const def = encoding[channel];
    if (!def || "value" in def || ("scale" in def && def.scale === null))
        return;
    return (
        neighborDirection(def) ??
        (channel === "x2"
            ? neighborDirection(encoding.x)
            : channel === "y2"
              ? neighborDirection(encoding.y)
              : undefined)
    );
}

/** @param {Unit} unit @param {string} channel @param {string} reason */
function error(unit, channel, reason) {
    return new ViewError(
        "Invalid neighbor scale on " + channel + ". " + reason,
        unit
    ).withSpecLocation(unit.spec, ["encoding", channel, "scale"]);
}

/** @param {Unit} unit @param {import("../spec/channel.js").Encoding} encoding */
export function validateNeighborDefinitions(unit, encoding) {
    for (const [channel, def] of Object.entries(encoding)) {
        const direction = neighborDirection(def);
        if (direction === undefined) continue;
        const axis = channel[0];
        const supported = unit.mark.getSupportedChannels().includes(channel);
        if (!supported && !(channel in (unit.spec.encoding ?? {}))) continue;
        const secondary =
            channel === "x"
                ? encoding.x2
                : channel === "y"
                  ? encoding.y2
                  : undefined;
        if (
            secondary &&
            "scale" in secondary &&
            secondary.scale &&
            !neighborDirection(secondary)
        ) {
            throw error(
                unit,
                channel + "2",
                "An inherited neighbor scale cannot be configured locally."
            );
        }
        if (
            (channel === "x2" && !encoding.x) ||
            (channel === "y2" && !encoding.y) ||
            (["rule", "arrow"].includes(unit.getMarkType()) &&
                encoding.x &&
                encoding.y &&
                !encoding.x2 &&
                !encoding.y2)
        ) {
            throw error(
                unit,
                channel,
                "Specify explicit endpoints instead of inferring a baseline."
            );
        }
        if (
            !["x", "x2", "y", "y2"].includes(channel) ||
            !(axis === "x" ? ["above", "below"] : ["left", "right"]).includes(
                direction
            ) ||
            !["point", "rule", "link", "arrow"].includes(unit.getMarkType()) ||
            !supported ||
            getResolvedTriangleDirection(unit)
        ) {
            throw error(
                unit,
                channel,
                "Expected a Cartesian position perpendicular to the concat direction."
            );
        }
        if (
            "axis" in def ||
            "value" in def ||
            "resolutionChannel" in def ||
            !("scale" in def) ||
            Object.keys(def.scale).length !== 1
        ) {
            throw error(
                unit,
                channel,
                "Specify a data position without a local axis or scale options."
            );
        }
    }
}

/** @param {View} root */
export function bindNeighborScales(root) {
    for (const view of root.getDescendants()) {
        if (!isUnitSpec(view.spec) || isInChromeSubtree(view)) continue;
        const unit = /** @type {Unit} */ (view);
        const encoding = unit.mark.encoding;
        for (const channel of /** @type {const} */ (["x", "x2", "y", "y2"])) {
            const direction = endpointDirection(encoding, channel);
            if (!direction) continue;
            const binding = resolveNeighbor(unit, channel, direction);
            const def = encoding[channel];
            if (
                ("type" in def &&
                    def.type &&
                    def.type !== binding.resolution.type) ||
                ("chrom" in def && binding.resolution.type !== "locus")
            ) {
                throw error(
                    unit,
                    channel,
                    "The endpoint type must match the neighboring scale."
                );
            }
            unit.neighborScales.set(channel, binding);
        }
        if (unit.neighborScales.size) {
            invalidate(unit.mark, "encoding");
            const parent = /** @type {import("./concatView.js").default} */ (
                outerLayer(unit).layoutParent
            );
            parent.neighborConsumers.add(unit);
            unit.registerDisposer(() => parent.neighborConsumers.delete(unit));
        }
    }
}

/** @param {Unit} unit */
function outerLayer(unit) {
    /** @type {View} */
    let source = unit;
    while (source.layoutParent && isLayerSpec(source.layoutParent.spec))
        source = source.layoutParent;
    return source;
}

/** @param {Unit} unit @param {Position} channel @param {Direction} direction @param {Edit} [edit] */
function resolveNeighbor(unit, channel, direction, edit) {
    const axis = channel === "x" || channel === "x2" ? "x" : "y";
    const aligned = axis === "x" ? isVConcatSpec : isHConcatSpec;
    const viewport = axis === "x" ? "viewportWidth" : "viewportHeight";
    const source = outerLayer(unit);
    const parent = /** @type {import("./concatView.js").default} */ (
        source.layoutParent
    );
    if (
        !parent ||
        !aligned(parent.spec) ||
        source.options.rotatedRoot ||
        source.spec[viewport] != null
    ) {
        throw error(
            unit,
            channel,
            "Expected an aligned sibling in the nearest concat."
        );
    }
    const children =
        edit?.container === parent ? edit.children : parent.children;
    const index = children.indexOf(source);
    const target =
        children[
            index + (direction === "above" || direction === "left" ? -1 : 1)
        ];
    if (index < 0 || !target)
        throw error(unit, channel, "Missing sibling " + direction + ".");
    const resolution = target.getScaleResolution(axis);
    // Ancestor lookup alone can return a scale unrelated to this sibling.
    if (!resolution || resolution.direct || !exposesScale(target)) {
        throw error(
            unit,
            channel,
            "The adjacent sibling must expose a shared " + axis + " scale."
        );
    }
    return { target, resolution };

    /** @param {View} plot @returns {boolean} */
    function exposesScale(plot) {
        if (
            plot.options.rotatedRoot ||
            plot.spec[viewport] != null ||
            !(
                isUnitSpec(plot.spec) ||
                isLayerSpec(plot.spec) ||
                aligned(plot.spec)
            )
        ) {
            throw error(
                unit,
                channel,
                "All neighboring tracks must use one aligned plotting interval."
            );
        }
        let participates =
            plot.resolutions.scale[axis] === resolution &&
            resolution.isExplicitlyOwned();
        if (isUnitSpec(plot.spec)) {
            const member = /** @type {Unit} */ (plot);
            const def = member.mark.encoding[axis];
            if (neighborDirection(def))
                throw error(
                    unit,
                    channel,
                    "A borrowed primary cannot be a neighbor target."
                );
            if (def && !("value" in def)) {
                if (plot.getScaleResolution(axis) !== resolution)
                    throw error(
                        unit,
                        channel,
                        "All neighboring tracks must use the shared " +
                            axis +
                            " scale."
                    );
                participates = true;
            }
        } else {
            const children =
                edit?.container === plot
                    ? edit.children
                    : /** @type {import("./concatView.js").default | import("./layerView.js").default} */ (
                          plot
                      ).children;
            for (const child of children) {
                if (exposesScale(child)) participates = true;
            }
            // Removing the final flexible track can shrink a nested plot even
            // when its shared resolution survives. Dynamic sizes are checked
            // after layout, when plot coordinates are available.
            if (
                edit?.container === plot &&
                edit.removed &&
                aligned(plot.spec) &&
                unit.layoutCoords
            ) {
                const span = axis === "x" ? "width" : "height";
                const sizes = children
                    .filter((child) => child.isConfiguredVisible())
                    .map((child) => child.spec[span]);
                if (
                    sizes.length &&
                    sizes.every((size) => typeof size === "number") &&
                    Math.max(...sizes) < unit.layoutCoords[span] - 0.5
                ) {
                    throw error(
                        unit,
                        channel,
                        "Removing this track would leave a narrower fixed plotting interval."
                    );
                }
            }
        }
        return participates;
    }
}

/** @typedef {{container:View,children: View[],removed?:View}} Edit */

/**
 * Only siblings of the edited plot or of its ancestors can lose a binding.
 * @param {Edit} edit
 */
export function validateNeighborEdit(edit) {
    for (const parent of edit.container.getLayoutAncestors()) {
        if (!isVConcatSpec(parent.spec) && !isHConcatSpec(parent.spec))
            continue;
        const concat = /** @type {import("./concatView.js").default} */ (
            parent
        );
        for (const unit of concat.neighborConsumers) {
            if (
                edit.removed &&
                unit.getLayoutAncestors().includes(edit.removed)
            )
                continue;
            for (const [key, previous] of unit.neighborScales) {
                const channel = /** @type {Position} */ (key);
                const next = resolveNeighbor(
                    unit,
                    channel,
                    endpointDirection(unit.mark.encoding, channel),
                    edit
                );
                if (
                    next.target !== previous.target ||
                    next.resolution !== previous.resolution
                )
                    throw error(
                        unit,
                        channel,
                        "This edit would redirect an existing reference."
                    );
            }
        }
    }
}

/**
 * Check actual plot edges after all siblings have arranged, including forward references.
 * @param {Unit} unit
 */
export function validateNeighborLayout(unit) {
    const source = unit.layoutCoords;
    if (!source) return;
    for (const [channel, { target, resolution }] of unit.neighborScales) {
        const axis = resolution.channel === "x" ? "x" : "y";
        const span = axis === "x" ? "width" : "height";
        if (!target.layoutCoords) continue;
        if (isVConcatSpec(target.spec) || isHConcatSpec(target.spec)) {
            const concat = /** @type {import("./concatView.js").default} */ (
                target
            );
            for (const { content } of concat.getTrackPlotPlacements())
                check(content);
        } else check(target.layoutCoords);

        /** @param {import("./layout/rectangle.js").default} plot */
        function check(plot) {
            if (
                Math.abs(source[axis] - plot[axis]) > 0.5 ||
                Math.abs(source[span] - plot[span]) > 0.5
            )
                throw error(
                    unit,
                    channel,
                    "The connector and neighboring plot must have aligned plot edges."
                );
        }
    }
}

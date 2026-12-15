import {
    getPrimaryChannel,
    getSecondaryChannel,
    isPositionalChannel,
    positionalChannels,
} from "../encoder/encoder.js";
import { invalidate } from "../utils/propertyCacher.js";
import { getLargestSize, getSizeDefMaxPx } from "./layout/flexLayout.js";
import { getResolvedTriangleDirection } from "./triangleProjection.js";
import { isInChromeSubtree } from "./viewChrome.js";
import ViewError from "./viewError.js";
import {
    isHConcatSpec,
    isVConcatSpec,
    isLayerSpec,
    isUnitSpec,
} from "./viewSpecGuards.js";

/** @typedef {import("./view.js").default} View */
/** @typedef {import("./unitView.js").default} Unit */
/** @typedef {import("./concatView.js").default} Concat */
/** @typedef {import("../spec/channel.js").Encoding} Encoding */
/** @typedef {import("../spec/channel.js").PositionalChannel} Position */
/** @typedef {import("../spec/channel.js").PrimaryPositionalChannel} Axis */
/** @typedef {import("../spec/channel.js").NeighborScale["neighbor"]} Direction */
/** @typedef {{target:View, resolution:import("../scales/scaleResolution.js").default}} NeighborBinding */
/** @typedef {{container:View, children:View[], removed?:View}} Edit */

/** @param {Encoding[keyof Encoding]} def */
function neighborScale(def) {
    const scale = def && typeof def === "object" && "scale" in def && def.scale;
    if (scale && typeof scale === "object" && "neighbor" in scale) return scale;
}

/**
 * A secondary data endpoint follows the primary unless explicitly redirected.
 * @param {Encoding} encoding
 * @param {Position} channel
 */
export function endpointDirection(encoding, channel) {
    const def = encoding[channel];
    if (!def || "value" in def || ("scale" in def && def.scale === null))
        return;
    return (
        neighborScale(def) ??
        neighborScale(encoding[getPrimaryChannel(channel)])
    )?.neighbor;
}

/** @param {Unit} unit @param {string} channel @param {string} reason */
function error(unit, channel, reason) {
    return new ViewError(
        `Invalid neighbor scale on ${channel}. ${reason}`,
        unit
    ).withSpecLocation(unit.spec, ["encoding", channel, "scale"]);
}

/** @param {Unit} unit @param {Encoding} encoding */
export function validateNeighborDefinitions(unit, encoding) {
    for (const [channel, def] of Object.entries(encoding)) {
        const scale = neighborScale(def);
        if (!scale) continue;
        const supported = unit.mark.getSupportedChannels().includes(channel);
        if (!supported && !(channel in (unit.spec.encoding ?? {}))) continue;

        const mark = unit.getMarkType();
        const axis = getPrimaryChannel(channel);
        const directions =
            axis === "x" ? ["above", "below"] : ["left", "right"];
        if (
            !supported ||
            !isPositionalChannel(channel) ||
            !directions.includes(scale.neighbor) ||
            !["point", "rule", "link", "arrow"].includes(mark) ||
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
            Object.keys(scale).length !== 1
        ) {
            throw error(
                unit,
                channel,
                "Specify a data position without a local axis or scale options."
            );
        }

        const { x, y, x2, y2 } = encoding;
        if (
            !encoding[axis] ||
            ((mark === "rule" || mark === "arrow") && x && y && !x2 && !y2)
        ) {
            throw error(
                unit,
                channel,
                "Specify explicit endpoints instead of inferring a baseline."
            );
        }
        if (channel !== axis) continue;
        const secondary = getSecondaryChannel(channel);
        const end = encoding[secondary];
        if (end && "scale" in end && end.scale && !neighborScale(end)) {
            throw error(
                unit,
                secondary,
                "An inherited neighbor scale cannot be configured locally."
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
        for (const channel of positionalChannels) {
            const direction = endpointDirection(encoding, channel);
            if (!direction) continue;
            const binding = resolveNeighbor(unit, channel, direction);
            const def = encoding[channel];
            const type = binding.resolution.type;
            if (
                ("type" in def && def.type && def.type !== type) ||
                ("chrom" in def && type !== "locus")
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
            const parent = /** @type {Concat} */ (
                outerLayer(unit).layoutParent
            );
            parent.neighborConsumers.add(unit);
            unit.registerDisposer(() => parent.neighborConsumers.delete(unit));
        }
    }
}

/** @param {View} source */
function outerLayer(source) {
    while (source.layoutParent && isLayerSpec(source.layoutParent.spec))
        source = source.layoutParent;
    return source;
}

/** @param {View} plot @param {Edit} [edit] */
function childrenOf(plot, edit) {
    return edit?.container === plot
        ? edit.children
        : /** @type {Concat | import("./layerView.js").default} */ (plot)
              .children;
}

/** @param {Unit} unit @param {Position} channel @param {Direction} direction @param {Edit} [edit] */
function resolveNeighbor(unit, channel, direction, edit) {
    const axis = /** @type {Axis} */ (getPrimaryChannel(channel));
    const aligned = axis === "x" ? isVConcatSpec : isHConcatSpec;
    const viewport = axis === "x" ? "viewportWidth" : "viewportHeight";
    const source = outerLayer(unit);
    const parent = source.layoutParent;

    /** @param {string} reason */
    const invalid = (reason) => error(unit, channel, reason);

    if (
        !parent ||
        !aligned(parent.spec) ||
        source.options.rotatedRoot ||
        source.spec[viewport] != null
    ) {
        throw invalid("Expected an aligned sibling in the nearest concat.");
    }

    const siblings = childrenOf(parent, edit);
    const index = siblings.indexOf(source);
    const step = direction === "above" || direction === "left" ? -1 : 1;
    const target = siblings[index + step];
    if (index < 0 || !target) throw invalid(`Missing sibling ${direction}.`);

    // Ancestor lookup alone can return a scale unrelated to this sibling.
    const resolution = target.getScaleResolution(axis);
    if (!resolution || resolution.direct || !exposesScale(target)) {
        throw invalid(
            `The adjacent sibling must expose a shared ${axis} scale.`
        );
    }
    return { target, resolution };

    /** @param {View} plot @returns {boolean} */
    function exposesScale(plot) {
        const { spec } = plot;
        if (
            plot.options.rotatedRoot ||
            spec[viewport] != null ||
            !(isUnitSpec(spec) || isLayerSpec(spec) || aligned(spec))
        ) {
            throw invalid(
                "All neighboring tracks must use one aligned plotting interval."
            );
        }

        const owns =
            plot.resolutions.scale[axis] === resolution &&
            resolution.isExplicitlyOwned();
        if (isUnitSpec(spec)) {
            const def = /** @type {Unit} */ (plot).mark.encoding[axis];
            if (neighborScale(def))
                throw invalid(
                    "A borrowed primary cannot be a neighbor target."
                );
            if (!def || "value" in def) return owns;
            if (plot.getScaleResolution(axis) !== resolution)
                throw invalid(
                    `All neighboring tracks must use the shared ${axis} scale.`
                );
            return true;
        }

        const children = childrenOf(plot, edit);
        let participates = owns;
        // Check every track, even after finding a participant.
        for (const child of children) {
            if (exposesScale(child)) participates = true;
        }

        if (
            edit?.removed &&
            edit.container === plot &&
            aligned(spec) &&
            unit.layoutCoords
        ) {
            const span = axis === "x" ? "width" : "height";
            const sizes = children
                .filter((child) => child.isConfiguredVisible())
                .map((child) => child.getAlignment(axis).size);
            const max = getSizeDefMaxPx(getLargestSize(sizes));
            if (
                sizes.length &&
                max !== undefined &&
                max < unit.layoutCoords[span] - 0.5
            ) {
                throw invalid(
                    "Removing this track would leave a narrower fixed plotting interval."
                );
            }
        }
        return participates;
    }
}

/**
 * Only siblings of the edited plot or of its ancestors can lose a binding.
 * @param {Edit} edit
 */
export function validateNeighborEdit(edit) {
    for (const parent of edit.container.getLayoutAncestors()) {
        if (!isVConcatSpec(parent.spec) && !isHConcatSpec(parent.spec))
            continue;
        const concat = /** @type {Concat} */ (parent);
        for (const unit of concat.neighborConsumers) {
            if (
                edit.removed &&
                unit.getLayoutAncestors().includes(edit.removed)
            )
                continue;
            for (const [key, previous] of unit.neighborScales) {
                const channel = /** @type {Position} */ (key);
                const direction = endpointDirection(
                    unit.mark.encoding,
                    channel
                );
                const next = resolveNeighbor(unit, channel, direction, edit);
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
            const concat = /** @type {Concat} */ (target);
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

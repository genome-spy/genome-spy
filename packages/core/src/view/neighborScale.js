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
        if (
            !["x", "x2", "y", "y2"].includes(channel) ||
            !(axis === "x" ? ["above", "below"] : ["left", "right"]).includes(
                direction
            ) ||
            !["point", "rule", "link", "arrow"].includes(unit.getMarkType()) ||
            !unit.mark.getSupportedChannels().includes(channel) ||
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
        if (unit.neighborScales.size) invalidate(unit.mark, "encoding");
    }
}

/** @param {Unit} unit @param {Position} channel @param {Direction} direction @param {Edit} [edit] */
function resolveNeighbor(unit, channel, direction, edit) {
    const axis = channel === "x" || channel === "x2" ? "x" : "y";
    const aligned = axis === "x" ? isVConcatSpec : isHConcatSpec;
    const viewport = axis === "x" ? "viewportWidth" : "viewportHeight";
    /** @type {View} */
    let source = unit;
    while (source.layoutParent && isLayerSpec(source.layoutParent.spec))
        source = source.layoutParent;
    const parent = source.layoutParent;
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
        edit?.container === parent
            ? edit.children
            : /** @type {import("./concatView.js").default} */ (parent)
                  .children;
    const index = children.indexOf(source);
    const target =
        children[
            index + (direction === "above" || direction === "left" ? -1 : 1)
        ];
    if (
        index < 0 ||
        !target ||
        target.options.rotatedRoot ||
        target.spec[viewport] != null ||
        !(
            isUnitSpec(target.spec) ||
            isLayerSpec(target.spec) ||
            aligned(target.spec)
        )
    ) {
        throw error(
            unit,
            channel,
            "Missing or unaligned sibling " + direction + "."
        );
    }
    const resolution = target.getScaleResolution(axis);
    // Ancestor lookup alone can return a scale unrelated to this sibling.
    if (
        !resolution ||
        resolution.direct ||
        (!(
            target.resolutions.scale[axis] === resolution &&
            resolution.isExplicitlyOwned()
        ) &&
            !resolution
                .getOrderedMembers()
                .some(
                    (member) =>
                        member.channel === axis &&
                        !isInChromeSubtree(member.view) &&
                        member.view.getLayoutAncestors().includes(target) &&
                        (!edit?.removed ||
                            !member.view
                                .getLayoutAncestors()
                                .includes(edit.removed))
                ))
    ) {
        throw error(
            unit,
            channel,
            "The adjacent sibling must expose a shared " + axis + " scale."
        );
    }
    return { target, resolution };
}

/** @typedef {{container:View,children: View[],removed?:View}} Edit */

/**
 * Only siblings of the edited plot or of its ancestors can lose a binding.
 * Stop descending at each nested concat, which has its own adjacency scope.
 * @param {Edit} edit
 */
export function validateNeighborEdit(edit) {
    for (const parent of edit.container.getLayoutAncestors()) {
        if (!isVConcatSpec(parent.spec) && !isHConcatSpec(parent.spec))
            continue;
        for (const child of /** @type {import("./concatView.js").default} */ (
            parent
        ).children) {
            if (child !== edit.removed) check(child);
        }
        if (!edit.removed) break;
    }

    /** @param {View} view */
    function check(view) {
        if (isLayerSpec(view.spec)) {
            for (const child of /** @type {import("./layerView.js").default} */ (
                view
            ).children) {
                if (child !== edit.removed) check(child);
            }
        } else if (isUnitSpec(view.spec)) {
            const unit = /** @type {Unit} */ (view);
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
                ) {
                    throw error(
                        unit,
                        channel,
                        "This edit would redirect an existing reference."
                    );
                }
            }
        }
    }
}

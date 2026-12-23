import { endpointDirection } from "./neighborScale.js";
import ScaleResolution from "../scales/scaleResolution.js";
import AxisResolution from "../scales/axisResolution.js";
import LegendResolution from "../scales/legendResolution.js";
import {
    isPositionalChannel,
    getPrimaryChannel,
    isChannelWithScale,
    isPrimaryPositionalChannel,
    isOffsetChannel,
    isSecondaryChannel,
} from "../encoder/channels.js";
import { findChannelDefWithScale } from "../encoder/channelDef.js";
import { isInChromeSubtree } from "./viewChrome.js";

/**
 * @typedef {object} ResolutionMember
 * @prop {import("./view.js").default} view
 * @prop {import("../spec/channel.js").Channel} channel
 * @prop {import("../spec/channel.js").ChannelDefWithScale} channelDef
 * @prop {import("../spec/channel.js").ChannelWithScale} targetChannel
 * @prop {boolean} direct
 */

/**
 * @typedef {import("../spec/view.js").ResolutionTarget} ResolutionPlannerTarget
 */

/**
 * @param {import("./view.js").default} view
 * @param {ResolutionPlannerTarget} type
 * @param {import("../spec/channel.js").ChannelWithScale} targetChannel
 * @returns {import("./view.js").default}
 */
export const getResolutionView = (view, type, targetChannel) => {
    let resolutionView = view;
    while (
        !resolutionView.isResolutionBoundary(targetChannel) &&
        (getResolutionBehavior(resolutionView, type, targetChannel) ==
            "forced" ||
            (resolutionView.dataParent &&
                ["shared", "excluded", "forced"].includes(
                    getResolutionBehavior(
                        resolutionView.dataParent,
                        type,
                        targetChannel
                    )
                ))) &&
        getResolutionBehavior(resolutionView, type, targetChannel) !=
            "excluded" &&
        !(
            type === "scale" &&
            resolutionView.resolutions.scale[targetChannel]?.isExplicitlyOwned()
        )
    ) {
        resolutionView = resolutionView.dataParent;
    }

    return resolutionView;
};

/**
 * @param {import("./view.js").default} view
 * @param {ResolutionPlannerTarget} type
 * @param {import("../spec/channel.js").ChannelWithScale} channel
 * @returns {import("../spec/view.js").ResolutionBehavior}
 */
function getResolutionBehavior(view, type, channel) {
    const behavior = view.getConfiguredOrDefaultResolution(channel, type);

    switch (behavior) {
        case "independent":
        case "shared":
        case "excluded":
        case "forced":
            return behavior;
        case "collected":
            if (type == "legend") {
                // Collection controls physical placement only. Preserve the
                // normal legend topology by following the scale resolution.
                return getResolutionBehavior(view, "scale", channel);
            } else {
                throw new Error(
                    `Resolution behavior "collected" is only supported for legends, not ${type}s.`
                );
            }
        default:
            throw new Error(`Unknown ${type} resolution behavior: ${behavior}`);
    }
}

/**
 * @param {import("./unitView.js").default} view
 * @param {ResolutionPlannerTarget} type
 * @param {import("../spec/channel.js").Channel} channel
 * @param {unknown} channelDef
 * @returns {ResolutionMember | undefined}
 */
const getResolutionMember = (view, type, channel, channelDef) => {
    const channelDefWithScale = findChannelDefWithScale(channelDef);
    if (!channelDefWithScale) {
        return undefined;
    }

    if (
        isPositionalChannel(channel) &&
        endpointDirection(view.mark.encoding, channel)
    )
        return;
    const targetChannel = getPrimaryChannel(
        channelDefWithScale.resolutionChannel ?? channel
    );
    if (!isChannelWithScale(targetChannel)) {
        return undefined;
    }

    const direct =
        channelDefWithScale.scale === null ||
        (isSecondaryChannel(channel) &&
            findChannelDefWithScale(view.mark.encoding[targetChannel])
                ?.scale === null);
    if (direct && type !== "scale") {
        return undefined;
    }

    if (type == "axis" && !isPositionalChannel(targetChannel)) {
        return undefined;
    }
    if (
        type == "legend" &&
        (isPositionalChannel(targetChannel) || isOffsetChannel(targetChannel))
    ) {
        return undefined;
    }
    return {
        view: direct ? view : getResolutionView(view, type, targetChannel),
        channel,
        channelDef: channelDefWithScale,
        targetChannel,
        direct,
    };
};

/**
 * @param {import("./unitView.js").default} view
 * @param {(channel: import("../spec/channel.js").Channel, channelDef: unknown) => void} callback
 */
const forEachEncodedChannel = (view, callback) => {
    for (const [channel, channelDef] of Object.entries(view.mark.encoding)) {
        if (!channelDef || Array.isArray(channelDef)) {
            continue;
        }

        callback(
            /** @type {import("../spec/channel.js").Channel} */ (channel),
            channelDef
        );
    }
};

/**
 * @param {import("./unitView.js").default} view
 * @returns {ResolutionMember[]}
 */
const collectLegendResolutionMembers = (view) => {
    /** @type {ResolutionMember[]} */
    const legendMembers = [];
    for (const [channel, channelDef] of Object.entries(view.getEncoding())) {
        if (channel === "retain" || !channelDef || Array.isArray(channelDef)) {
            continue;
        }

        const member = getResolutionMember(view, "legend", channel, channelDef);
        if (member && !isPositionalChannel(member.channel)) {
            legendMembers.push(member);
        }
    }

    return legendMembers;
};

/**
 * Resolves guide placement independently of scale ownership. Multiple axes may
 * reference one scale; a shared axis must reference exactly one scale.
 * @param {import("./view.js").default} host
 * @param {import("../spec/channel.js").PrimaryPositionalChannel} channel
 * @param {ScaleResolution} scale
 */
export function ensureAxisResolution(host, channel, scale) {
    let resolution = host.resolutions.axis[channel];
    if (host.getScaleResolution(channel) !== scale) {
        throw new Error(
            `Shared axes must have a shared scale! Declare or share the ${channel} scale at the axis host or an ancestor.`
        );
    }
    if (!resolution) {
        resolution = new AxisResolution(channel, scale, host);
        host.resolutions.axis[channel] = resolution;
        const release = scale.registerDisposer(() => {
            delete host.resolutions.axis[channel];
        });
        host.registerDisposer(() => {
            release();
            delete host.resolutions.axis[channel];
        });
    }
    return resolution;
}

/** @param {import("./unitView.js").default} view */
const registerAxisContributions = (view) => {
    forEachEncodedChannel(view, (channel, channelDef) => {
        const member = getResolutionMember(view, "axis", channel, channelDef);
        if (
            !member ||
            !isPositionalChannel(channel) ||
            !isPrimaryPositionalChannel(member.targetChannel)
        )
            return;
        const resolution = ensureAxisResolution(
            member.view,
            member.targetChannel,
            view.getScaleResolution(member.targetChannel)
        );
        view.registerDisposer(
            resolution.registerMember({
                view,
                channel,
                channelDef: member.channelDef,
            })
        );
    });
};

/**
 * @param {import("./unitView.js").default} view
 * @param {ResolutionMember[]} legendMembers
 */
const registerLegendResolutionMembers = (view, legendMembers) => {
    for (const {
        view: resolutionView,
        channel,
        targetChannel,
    } of legendMembers) {
        if (isPositionalChannel(channel)) {
            continue;
        }

        const legendChannel =
            /** @type {import("../spec/channel.js").ChannelWithScale} */ (
                targetChannel
            );
        if (!resolutionView.resolutions.legend[legendChannel]) {
            resolutionView.resolutions.legend[legendChannel] =
                new LegendResolution(legendChannel);
        }

        const resolution = resolutionView.resolutions.legend[legendChannel];
        const unregister = resolution.registerMember({
            view,
            channel:
                /** @type {import("../spec/channel.js").ChannelWithScale} */ (
                    channel
                ),
        });
        view.registerDisposer(() => {
            if (
                unregister() &&
                resolutionView.resolutions.legend[legendChannel] === resolution
            ) {
                delete resolutionView.resolutions.legend[legendChannel];
            }
        });
    }
};

/** @param {import("./unitView.js").default} view */
function registerScaleResolutionMembers(view) {
    /** @type {Map<ScaleResolution, import("../scales/scaleResolution.js").ScaleMemberRegistration[]>} */
    const registrations = new Map();
    forEachEncodedChannel(view, (channel, definition) => {
        const planned = getResolutionMember(view, "scale", channel, definition);
        if (!planned) return;
        const { channelDef, direct } = planned;
        // Only the owner changes. A local x2 still reads its original accessor.
        let { view: host, targetChannel } = planned;
        if (!direct && host.options.rotatedRoot && targetChannel === "x") {
            targetChannel = "y";
            host = getResolutionView(host.dataParent, "scale", targetChannel);
        }
        const resolution = (host.resolutions.scale[targetChannel] ??=
            new ScaleResolution(targetChannel, host, direct));

        let entries =
            view.options.deferredScaleRegistrations?.get(resolution) ??
            registrations.get(resolution);
        if (!entries) registrations.set(resolution, (entries = []));
        entries.push({
            member: {
                view,
                channel:
                    /** @type {import("../spec/channel.js").ChannelWithScale} */ (
                        channel
                    ),
                channelDef,
                contributesToDomain: !view.isDomainInert(),
            },
            setDisposer: (unregister) =>
                view.registerDisposer(() => {
                    if (
                        unregister() &&
                        host.resolutions.scale[targetChannel] === resolution
                    ) {
                        resolution.dispose();
                        delete host.resolutions.scale[targetChannel];
                    }
                }),
        });
    });
    ScaleResolution.registerInBatch(registrations);
}

/**
 * Resolves scale and axis members for a view.
 *
 * @param {import("./unitView.js").default} view
 * @param {ResolutionPlannerTarget} type
 */
export const resolveViewResolutions = (view, type) => {
    // Chrome still uses scales, but must never contribute more guides.
    if (type !== "scale" && isInChromeSubtree(view)) {
        return;
    }

    if (type == "axis") {
        registerAxisContributions(view);
    } else if (type == "legend") {
        registerLegendResolutionMembers(
            view,
            collectLegendResolutionMembers(view)
        );
    } else {
        registerScaleResolutionMembers(view);
    }
};

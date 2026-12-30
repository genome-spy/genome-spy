import { isColorChannel } from "../encoder/channels.js";
import {
    findChannelDefWithScale,
    isFieldDef,
    isValueDef,
} from "../encoder/channelDef.js";
import { getConfiguredLegendDefaults } from "../config/legendConfig.js";
import { shallowArrayEquals } from "../utils/arrayUtils.js";
import { orderResolutionMembers } from "./resolutionMemberOrder.js";
import { getResolutionOwnerPrecedence } from "./resolutionOwnerPrecedence.js";
import { isChromeView } from "../view/viewChrome.js";

/**
 * @typedef {"symbol" | "gradient"} LegendType
 * @typedef {object} LegendResolutionMember
 * @prop {import("../view/unitView.js").default} view
 * @prop {import("../spec/channel.js").ChannelWithScale} channel
 *
 * @typedef {{
 *     view: import("../view/unitView.js").default,
 *     channel: import("../spec/channel.js").ChannelWithScale,
 *     field?: string,
 *     type: LegendType,
 *     symbolChannels?: Partial<Record<import("../spec/channel.js").ChannelWithScale, string>>,
 *     symbolGeometry?: "point" | "stroke",
 *     legend: import("../spec/legend.js").LegendConfig,
 *     format?: string,
 *     dataType: import("../spec/channel.js").Type,
 *     scaleResolution: import("./scaleResolution.js").default,
 *     binding?: import("../view/legend/legendBinding.js").LegendBinding
 * }} LegendDefinition
 */

const SYMBOL_LEGEND_CHANNELS = new Set([
    "color",
    "fill",
    "stroke",
    "opacity",
    "fillOpacity",
    "strokeOpacity",
    "shape",
    "size",
]);
const GRADIENT_LEGEND_CHANNELS = new Set(["color", "fill", "stroke"]);

export default class LegendResolution {
    /** @type {Map<import("./scaleResolution.js").default, import("../view/legend/legendBinding.js").LegendBinding>} */
    selectionBindings = new Map();

    /** @type {Set<LegendResolutionMember>} */
    #members = new Set();

    /** @type {{ view: import("../view/view.js").default, props: import("../spec/legend.js").Legend } | undefined} */
    #viewLevelLegendProps;

    /**
     * @param {import("../spec/channel.js").ChannelWithScale} channel
     */
    constructor(channel) {
        this.channel = channel;
    }

    /**
     * @param {LegendResolutionMember} member
     * @returns {() => boolean}
     */
    registerMember(member) {
        this.#assertNoMixing(member);
        this.#members.add(member);
        return () => this.removeMember(member) && this.#members.size === 0;
    }

    /**
     * @param {LegendResolutionMember} member
     * @returns {boolean}
     */
    removeMember(member) {
        return this.#members.delete(member);
    }

    /**
     * @returns {LegendDefinition[]}
     */
    getLegendDefs() {
        /** @type {Set<import("./scaleResolution.js").default>} */
        const seenScaleResolutions = new Set();
        /** @type {LegendDefinition[]} */
        const definitions = [];

        for (const member of orderResolutionMembers(this.#members)) {
            const definition = this.#createLegendDefinition(member);
            if (
                definition &&
                !seenScaleResolutions.has(definition.scaleResolution)
            ) {
                seenScaleResolutions.add(definition.scaleResolution);
                definition.binding = this.selectionBindings.get(
                    definition.scaleResolution
                );
                definitions.push(definition);
            }
        }

        return definitions;
    }

    /**
     * @param {LegendResolutionMember} member
     * @returns {LegendDefinition | undefined}
     */
    #createLegendDefinition(member) {
        const { channel, view: legendParent } = member;
        if (hasRedundantPrimaryLegend(channel, legendParent)) {
            return undefined;
        }

        const channelDef = getLegendChannelDef(channel, legendParent);
        if (!channelDef || isValueDef(channelDef)) {
            return undefined;
        }

        const memberLegend =
            "legend" in channelDef ? channelDef.legend : undefined;
        if (!this.#viewLevelLegendProps && memberLegend === null) {
            return undefined;
        }

        if ("scale" in channelDef && channelDef.scale === null) {
            return undefined;
        }

        const explicitLegend =
            this.#viewLevelLegendProps?.props ?? memberLegend;
        const legendOverrides =
            explicitLegend === undefined
                ? undefined
                : /** @type {import("../spec/legend.js").LegendConfig} */ ({
                      disable: false,
                      .../** @type {import("../spec/legend.js").Legend} */ (
                          explicitLegend
                      ),
                  });
        const scaleResolution = legendParent.getScaleResolution(channel);
        if (!scaleResolution) {
            return undefined;
        }

        const legendDefaults = getConfiguredLegendDefaults(
            legendParent.getConfigScopes(),
            legendOverrides,
            { track: isTrackLegendParent(legendParent) }
        );
        if (legendDefaults.disable === true) {
            return undefined;
        }

        const legendType = getLegendType(channel, channelDef);
        if (!legendType) {
            return undefined;
        }

        const channelTitle =
            /** @type {import("../spec/legend.js").Legend["title"] | undefined} */ (
                "title" in channelDef ? channelDef.title : undefined
            );
        const title =
            legendDefaults.title !== undefined
                ? legendDefaults.title
                : channelTitle !== undefined
                  ? channelTitle
                  : isFieldDef(channelDef)
                    ? channelDef.field
                    : undefined;
        const format = "format" in channelDef ? channelDef.format : undefined;
        const symbolChannels =
            legendType == "symbol"
                ? getRedundantSymbolChannels(channel, legendParent)
                : undefined;
        const symbolGeometry =
            legendType == "symbol"
                ? getSymbolGeometry(channel, legendParent)
                : undefined;

        return {
            view: legendParent,
            channel,
            field: isFieldDef(channelDef) ? channelDef.field : undefined,
            type: legendType,
            symbolChannels,
            symbolGeometry,
            legend: {
                ...legendDefaults,
                title,
            },
            format,
            dataType: channelDef.type,
            scaleResolution,
        };
    }

    /**
     * @returns {boolean}
     */
    hasVisibleNonChromeMember() {
        for (const member of this.#members) {
            if (
                member.view.isVisible() &&
                !member.view.getLayoutAncestors().some(isChromeView)
            ) {
                return true;
            }
        }

        return false;
    }

    getDebugState() {
        const legendDefs = this.getLegendDefs();
        return {
            kind: "legend",
            channel: this.channel,
            hostView:
                legendDefs[0]?.scaleResolution.getDebugState().hostView ??
                this.#viewLevelLegendProps?.view ??
                this.#members.values().next().value?.view,
            legendDefs: legendDefs.map((definition) => ({
                ...definition,
                view: definition.view,
                scaleResolution: definition.scaleResolution,
                legend: structuredClone(definition.legend),
            })),
            hasVisibleNonChromeMember: this.hasVisibleNonChromeMember(),
            members: orderResolutionMembers(this.#members).map((member) => ({
                view: member.view,
                channel: member.channel,
            })),
            viewLevelLegendProps: this.#viewLevelLegendProps
                ? {
                      view: this.#viewLevelLegendProps.view,
                      props: structuredClone(this.#viewLevelLegendProps.props),
                  }
                : undefined,
        };
    }

    /**
     * @param {import("../view/view.js").default} view
     * @param {import("../spec/legend.js").Legend} props
     */
    attachViewLevelLegendProps(view, props) {
        if (
            this.#viewLevelLegendProps &&
            this.#viewLevelLegendProps.view !== view
        ) {
            const precedence = getResolutionOwnerPrecedence(
                this.#viewLevelLegendProps.view,
                view
            );
            if (precedence === "current") {
                return;
            } else if (precedence === "conflict") {
                throw new Error(
                    `Multiple view-level legend declarations target the same ${this.channel} legend resolution.`
                );
            }
        }

        const memberWithProps = Array.from(this.#members).find((member) =>
            hasExplicitLegendProps(member)
        );
        if (memberWithProps) {
            throw new Error(
                `Cannot mix view-level legends.${this.channel} with encoding.${memberWithProps.channel}.legend in the same legend resolution.`
            );
        }
        this.#viewLevelLegendProps = { view, props };
    }

    /**
     * @param {import("../view/view.js").default} view
     */
    clearViewLevelLegendProps(view) {
        if (this.#viewLevelLegendProps?.view === view) {
            this.#viewLevelLegendProps = undefined;
        }
    }

    getViewLevelLegendProps() {
        return this.#viewLevelLegendProps;
    }

    /**
     * @param {LegendResolutionMember} member
     */
    #assertNoMixing(member) {
        if (this.#viewLevelLegendProps && hasExplicitLegendProps(member)) {
            throw new Error(
                `Cannot mix view-level legends.${this.channel} with encoding.${member.channel}.legend in the same legend resolution.`
            );
        }
    }
}

/**
 * @param {LegendResolutionMember} member
 * @returns {boolean}
 */
function hasExplicitLegendProps(member) {
    const channelDef = getLegendChannelDef(member.channel, member.view);
    return Boolean(
        channelDef && "legend" in channelDef && channelDef.legend !== undefined
    );
}

/**
 * @param {import("../spec/channel.js").ChannelWithScale} channel
 * @param {import("../view/unitView.js").default} legendParent
 * @returns {"point" | "stroke"}
 */
function getSymbolGeometry(channel, legendParent) {
    const markType = legendParent.getMarkType();
    return channel == "size" && (markType == "rule" || markType == "link")
        ? "stroke"
        : "point";
}

/**
 * @param {import("../view/unitView.js").default} legendParent
 * @returns {boolean}
 */
function isTrackLegendParent(legendParent) {
    const xDef = getLegendChannelDef("x", legendParent);
    const xScaleType = legendParent
        .getScaleResolution("x")
        ?.getResolvedScaleType();

    return (
        xDef?.type == "index" ||
        xDef?.type == "locus" ||
        xScaleType == "index" ||
        xScaleType == "locus"
    );
}

/**
 * Classifies currently implemented legend support. Deferred and unsupported
 * channels intentionally return undefined so accidental legends are not
 * generated before their visual representation is designed.
 *
 * @param {import("../spec/channel.js").ChannelWithScale} channel
 * @param {import("../spec/channel.js").ChannelDefWithScale} channelDef
 * @returns {LegendType | undefined}
 */
function getLegendType(channel, channelDef) {
    if (
        ["opacity", "fillOpacity", "strokeOpacity", "size"].includes(channel) &&
        channelDef.type == "quantitative"
    ) {
        return "symbol";
    } else if (
        (channelDef.type === "nominal" || channelDef.type === "ordinal") &&
        SYMBOL_LEGEND_CHANNELS.has(channel)
    ) {
        return "symbol";
    } else if (
        channelDef.type === "quantitative" &&
        GRADIENT_LEGEND_CHANNELS.has(channel)
    ) {
        return "gradient";
    } else {
        return undefined;
    }
}

/**
 * @param {import("../spec/channel.js").ChannelWithScale} channel
 * @param {import("../view/unitView.js").default} legendParent
 * @returns {import("../spec/channel.js").ChannelDefWithScale | undefined}
 */
function getLegendChannelDef(channel, legendParent) {
    return findChannelDefWithScale(legendParent.getEncoding()[channel]);
}

/**
 * @param {import("../spec/channel.js").ChannelWithScale} channel
 * @param {import("../view/unitView.js").default} legendParent
 * @returns {boolean}
 */
function isExplicitLegendNull(channel, legendParent) {
    const channelDef = getLegendChannelDef(channel, legendParent);
    return Boolean(
        channelDef && "legend" in channelDef && channelDef.legend === null
    );
}

/**
 * @param {import("../spec/channel.js").ChannelWithScale} primary
 * @param {import("../spec/channel.js").ChannelWithScale} secondary
 * @param {import("../view/unitView.js").default} legendParent
 * @returns {boolean}
 */
function canMergeSymbolChannels(primary, secondary, legendParent) {
    const primaryDef = getLegendChannelDef(primary, legendParent);
    const secondaryDef = getLegendChannelDef(secondary, legendParent);
    const primaryResolution = legendParent.getScaleResolution(primary);
    const secondaryResolution = legendParent.getScaleResolution(secondary);

    return (
        isFieldDef(primaryDef) &&
        isFieldDef(secondaryDef) &&
        primaryDef.field === secondaryDef.field &&
        primaryResolution &&
        secondaryResolution &&
        ((!primaryResolution.labels && !secondaryResolution.labels) ||
            primaryResolution
                .getDomain()
                .every(
                    (value) =>
                        primaryResolution.labels?.get(value) ===
                        secondaryResolution.labels?.get(value)
                )) &&
        shallowArrayEquals(
            primaryResolution.getDomain(),
            secondaryResolution.getDomain()
        )
    );
}

/**
 * @param {import("../spec/channel.js").ChannelWithScale} channel
 * @param {import("../view/unitView.js").default} legendParent
 * @returns {boolean}
 */
function hasRedundantPrimaryLegend(channel, legendParent) {
    if (channel !== "shape") {
        return false;
    }

    const channelDef = getLegendChannelDef(channel, legendParent);
    if (!isFieldDef(channelDef)) {
        return false;
    }

    for (const primary of /** @type {const} */ (["color", "fill", "stroke"])) {
        if (
            canMergeSymbolChannels(primary, channel, legendParent) &&
            !isExplicitLegendNull(primary, legendParent)
        ) {
            return true;
        }
    }

    return false;
}

/**
 * @param {import("../spec/channel.js").ChannelWithScale} channel
 * @param {import("../view/unitView.js").default} legendParent
 * @returns {Partial<Record<import("../spec/channel.js").ChannelWithScale, string>>}
 */
function getRedundantSymbolChannels(channel, legendParent) {
    if (!isColorChannel(channel)) {
        return {};
    }

    const channelDef = getLegendChannelDef(channel, legendParent);
    const shapeDef = getLegendChannelDef("shape", legendParent);
    const shapeResolution = legendParent.getScaleResolution("shape");

    if (
        isFieldDef(channelDef) &&
        isFieldDef(shapeDef) &&
        shapeResolution &&
        canMergeSymbolChannels(channel, "shape", legendParent) &&
        !isExplicitLegendNull("shape", legendParent)
    ) {
        return {
            shape: shapeResolution.name ?? "shape",
        };
    }

    return {};
}

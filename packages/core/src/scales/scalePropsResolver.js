import { color } from "d3-color";
import { isDiscrete } from "vega-scale";
import {
    getOffsetChannel,
    isColorChannel,
    isOffsetChannel,
    isPrimaryPositionalChannel,
} from "../encoder/channels.js";
import { isNestedDiscreteOffsetDef } from "../encoder/channelDef.js";
import deepEqual from "../utils/deepEqual.js";
import mergeObjects from "../utils/mergeObjects.js";
import {
    getConfiguredScaleConfig,
    getConfiguredScaleDefaults,
    getConfiguredNamedRange,
    isConfigRangeName,
} from "../config/scaleConfig.js";
import { collectConfiguredDomainExprRefs } from "./domainExpressions.js";
import {
    applyLockedProperties,
    isCategoricalPositionScale,
    getDefaultScaleType,
    validateScaleTypeCompatibility,
} from "./scaleRules.js";
import { INDEX, LOCUS } from "./scaleResolutionConstants.js";

/**
 * @typedef {import("../spec/channel.js").Channel} Channel
 * @typedef {import("../spec/scale.js").Scale} Scale
 * @typedef {import("./scaleResolution.js").ScaleResolutionMember} ScaleResolutionMember
 */

/**
 * @param {object} options
 * @param {Channel} options.channel
 * @param {import("../spec/channel.js").Type} options.dataType
 * @param {ScaleResolutionMember[]} options.orderedMembers
 * @param {{ view: import("../view/view.js").default, props: Scale } | undefined} [options.viewLevelScaleProps]
 * @param {boolean} [options.reverseQuantitativeY]
 * @param {boolean} options.isExplicitDomain
 * @param {import("../spec/config.js").GenomeSpyConfig[]} options.configScopes
 * @param {(channel: import("../spec/channel.js").ChannelWithScale) => import("./scaleResolution.js").default | undefined} [options.getOwnerScaleResolution]
 * @returns {Scale}
 */
export function resolveScalePropsBase({
    channel,
    dataType,
    reverseQuantitativeY,
    orderedMembers,
    viewLevelScaleProps,
    isExplicitDomain,
    configScopes,
    getOwnerScaleResolution,
}) {
    const memberList = orderedMembers;

    const markTypes = memberList
        .map((member) =>
            typeof member.view.getMarkType == "function"
                ? member.view.getMarkType()
                : undefined
        )
        .filter((markType) => !!markType);

    const propArray = viewLevelScaleProps
        ? [viewLevelScaleProps.props]
        : memberList
              .map((member) => member.channelDef.scale)
              .filter((props) => props !== undefined);

    // TODO: Disabled scale: https://vega.github.io/vega-lite/docs/scale.html#disable
    const mergedProps = mergeObjects(propArray, "scale", [
        "domain",
        "labelRange",
    ]);
    if (mergedProps === null || mergedProps.type == "null") {
        return /** @type {Scale} */ ({ type: "null" });
    }

    const props = {
        ...getConfiguredScaleDefaults(configScopes, {
            channel,
            dataType,
            isExplicitDomain,
            markTypes: /** @type {import("../spec/mark.js").MarkType[]} */ (
                markTypes
            ),
            hasDomainMid: mergedProps.domainMid !== undefined,
        }),
        ...mergedProps,
    };

    if (!props.type) {
        // TODO: When discrete positional scale inference is revisited, plumb
        // mark-level context into getDefaultScaleType instead of deciding only
        // from channel + data type. The `markTypes` collection above is the
        // natural starting point for a Vega-Lite-like band-vs-point choice,
        // including future rect-backed marks such as "bar".
        props.type = getDefaultScaleType(channel, dataType);
    }

    // A categorical color key has a finite domain. Use the same ordinal
    // mapping for the legend, selection, and all rendering backends.
    if (
        props.type === "identity" &&
        isColorChannel(channel) &&
        (dataType === "nominal" || dataType === "ordinal")
    ) {
        const domain = propArray.find(
            (scale) => scale.domain !== undefined
        )?.domain;
        if (
            !Array.isArray(domain) ||
            !domain.length ||
            !domain.every(
                (value) => typeof value === "string" && color(value)
            ) ||
            new Set(/** @type {unknown[]} */ (domain)).size !== domain.length ||
            propArray.some(
                (scale) =>
                    scale.domain !== undefined &&
                    !deepEqual(scale.domain, domain)
            )
        )
            throw new Error(
                "An identity color scale requires an explicit domain of unique CSS colors shared by all contributors."
            );
        if (mergedProps.range || mergedProps.scheme || mergedProps.reverse)
            throw new Error(
                "An identity color scale cannot specify range, scheme or reverse."
            );
        props.reverse = false;
        props.type = "ordinal";
        props.range = /** @type {string[]} */ (domain);
    }

    if (props.labelRange !== undefined)
        throw new Error(
            "Specify labelRange alongside a domain on the scale, outside config.scale."
        );

    const labeled = propArray.find((scale) => scale.labelRange !== undefined);
    if (labeled) {
        const { domain, labelRange } = labeled;
        if (
            !isDiscrete(props.type) ||
            !Array.isArray(domain) ||
            domain.some(
                (value) =>
                    !["string", "number", "boolean"].includes(typeof value)
            ) ||
            new Set(/** @type {unknown[]} */ (domain)).size !== domain.length ||
            !Array.isArray(labelRange) ||
            labelRange.some((label) => typeof label !== "string") ||
            labelRange.length !== domain.length
        )
            throw new Error(
                "labelRange requires one string per unique value in an explicit literal discrete domain."
            );

        for (const scale of propArray) {
            if (
                (scale.domain !== undefined &&
                    !deepEqual(scale.domain, domain)) ||
                (scale.labelRange !== undefined &&
                    !deepEqual(scale.labelRange, labelRange))
            )
                throw new Error(
                    "Shared scales require matching domains and labelRange values."
                );
        }
        props.labelRange = labelRange;
    }

    const hasNestedOffset =
        isPrimaryPositionalChannel(channel) &&
        memberList.some((member) =>
            isNestedDiscreteOffsetDef(
                member.view.getEncoding()[getOffsetChannel(channel)]
            )
        );

    if (
        hasNestedOffset &&
        props.type == "band" &&
        props.padding === undefined
    ) {
        // Primary padding separates groups; offset-scale padding separates
        // marks within each group. Based on Vega-Lite's group-level defaults:
        // https://github.com/vega/vega-lite/blob/f0e76dfc7efa720817249f612f66599e2ca5ead4/src/scale.ts
        // Explicit values win, and the padding shortcut controls both values.
        props.paddingInner ??= 0.2;
        props.paddingOuter ??= 0.2;
    }

    validateScaleTypeCompatibility(
        channel,
        dataType,
        viewLevelScaleProps ? props.type : undefined,
        `View-level scales.${channel}.type`
    );

    if (typeof props.range == "string") {
        if (!isConfigRangeName(props.range)) {
            throw new Error(
                'Unknown named scale range "' +
                    props.range +
                    '". Supported names: shape, size, angle, heatmap, ramp, diverging.'
            );
        }

        const resolvedNamedRange = getConfiguredNamedRange(
            configScopes,
            props.range
        );
        if (resolvedNamedRange === undefined) {
            throw new Error(
                'Named scale range "' +
                    props.range +
                    '" is not configured in config.range.'
            );
        }

        if (
            isColorChannel(channel) &&
            (typeof resolvedNamedRange == "string" ||
                (resolvedNamedRange != null &&
                    typeof resolvedNamedRange == "object" &&
                    !Array.isArray(resolvedNamedRange)))
        ) {
            props.scheme =
                /** @type {import("../spec/scale.js").Scale["scheme"]} */ (
                    resolvedNamedRange
                );
            delete props.range;
        } else {
            props.range =
                /** @type {import("../spec/scale.js").Scale["range"]} */ (
                    resolvedNamedRange
                );
        }
    }

    // Right-side signals grow outward unless the author specified a direction.
    if (
        channel == "y" &&
        props.reverse == undefined &&
        (isDiscrete(props.type) ||
            (reverseQuantitativeY &&
                dataType === "quantitative" &&
                props.range === undefined))
    ) {
        props.reverse = true;
    }

    if (isOffsetChannel(channel) && isDiscrete(props.type) && !props.range) {
        const positionChannel = channel == "xOffset" ? "x" : "y";
        const positionResolution = getOwnerScaleResolution?.(positionChannel);

        if (positionResolution?.getResolvedScaleType() == "band") {
            if (positionResolution.hasGroupingGaps())
                throw new Error(
                    "Automatically fitted categorical offsets do not support grouping gaps on the primary band scale."
                );
            // Initialize the dependency before binding the reactive range.
            // Otherwise its first range notification can re-enter bandwidth()
            // while the offset scale itself is being initialized.
            positionResolution.getScale();
            const size = positionChannel == "x" ? "width" : "height";
            props.range = [
                0,
                { expr: `bandwidth("${positionChannel}") * ${size}` },
            ];
        }
    }

    if (props.range && props.scheme) {
        delete props.scheme;
        // TODO: Props should be set more intelligently
    }

    if (props.domainTransition === undefined) {
        const hasExprDrivenDomain =
            memberList.some(
                (member) =>
                    collectConfiguredDomainExprRefs(
                        member.channelDef.scale?.domain
                    ).length > 0
            ) ||
            collectConfiguredDomainExprRefs(viewLevelScaleProps?.props.domain)
                .length > 0;
        props.domainTransition = !hasExprDrivenDomain;
    }

    // By default, index and locus scales are zoomable, others are not.
    // Config can override this baseline via scale.zoom.
    if (!("zoom" in props)) {
        const scaleConfig = getConfiguredScaleConfig(configScopes, dataType);
        if (scaleConfig.zoom !== undefined) {
            props.zoom = scaleConfig.zoom;
        } else if ([INDEX, LOCUS].includes(props.type)) {
            props.zoom = true;
        }
    }

    applyLockedProperties(props, channel);

    const categorical = isCategoricalPositionScale(props.type);
    if (
        (props.viewport !== undefined || (categorical && props.zoom)) &&
        (!categorical || !["x", "y"].includes(channel))
    )
        throw new Error(
            "Categorical viewports and navigation require a positional band or point scale."
        );
    if (categorical && typeof props.zoom === "object")
        throw new Error(
            "Categorical zoom must be boolean; its bounds are the full domain."
        );
    if (categorical && props.round && (props.zoom || props.viewport != null))
        throw new Error(
            "Categorical scale navigation does not support round: true."
        );

    return props;
}

/**
 * @param {Scale} props
 * @param {Channel} channel
 */

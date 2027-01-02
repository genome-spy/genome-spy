import {
    resolveMinorTicks,
    tickEncoder,
    tickFilter,
} from "./axisTickEncoding.js";
import { isContinuous } from "vega-scale";

import LayerView from "./layerView.js";
import { FlexDimensions } from "./layout/flexLayout.js";
import { refreshMeasurements } from "./layout/measure.js";
import UnitView from "./unitView.js";
import { markViewAsChrome, markViewAsNonAddressable } from "./viewSelectors.js";
import { getConfiguredAxisDefaults } from "../config/axisConfig.js";
import { getConfiguredMarkDefaults } from "../config/markConfig.js";
import {
    LINE_ADVANCE,
    labelSpan,
    getProjectedTextExtent,
} from "../fonts/textMetrics.js";
import { hasEffectiveGroupingGaps } from "../genome/indexGapMapping.js";
import { GAP_PEER } from "../marks/markUtils.js";

export { getExternalAxisOverhang } from "./gridView/legendLayout.js";

const CHROM_LAYER_NAME = "chromosome_ticks_and_labels";
const LABELS_LAYER_NAME = "labels_main";
const TICKS_AND_LABELS_LAYER_NAME = "ticks_and_labels";
const DOMAIN_GAPS_PARAM = "domainGapsEnabled";
const LABEL_WIDTH_FIELD = "labelWidth";
const LABEL_VISIBLE_FIELD = "labelVisible";
const LABEL_OFFSET_FIELD = "labelOffset";
const CHROM_LABEL_WIDTH_FIELD = "chromLabelWidth";
const CHROM_LABEL_RANGE_PADDING = 4;
const CHROM_LABEL_TICK_SPACING = 5;
const Y_AXIS_LABEL_HEURISTIC_PX = 10;
const AUTO_EXTENT_GROW_THRESHOLD_PX = 2;

/**
 * @typedef {"pixel" | "anchor"} AxisLabelClipPolicy
 */

/**
 * @param {import("../spec/channel.js").PrimaryPositionalChannel} channel
 * @returns {import("../spec/channel.js").PrimaryPositionalChannel}
 */
function getPerpendicularChannel(channel) {
    return channel == "x" ? "y" : "x";
}

/**
 * @type {Record<import("../spec/channel.js").PrimaryPositionalChannel, AxisOrient[]>}
 */
export const CHANNEL_ORIENTS = {
    x: ["bottom", "top"],
    y: ["left", "right"],
};

/**
 * @type {Record<AxisOrient, import("../spec/channel.js").PrimaryPositionalChannel>}
 */
export const ORIENT_CHANNELS = {
    bottom: "x",
    top: "x",
    left: "y",
    right: "y",
};

/**
 * @param {AxisOrient} slot
 */
export function orient2channel(slot) {
    return ORIENT_CHANNELS[slot];
}

/**
 * @param {AxisOrient} orient
 * @returns {AxisOrient}
 */
function getOppositeOrient(orient) {
    switch (orient) {
        case "left":
            return "right";
        case "right":
            return "left";
        case "top":
            return "bottom";
        case "bottom":
            return "top";
        default:
            throw new Error("Invalid axis orient: " + orient);
    }
}

/**
 * @param {Axis} axisProps
 */
function getAxisGeometry(axisProps) {
    const tickSide =
        axisProps.placement === "inside"
            ? getOppositeOrient(axisProps.orient)
            : axisProps.orient;

    const anchor = tickSide == "bottom" || tickSide == "left" ? 1 : 0;
    const offsetDirection =
        tickSide == "bottom" || tickSide == "right" ? 1 : -1;

    return {
        tickSide,
        anchor,
        offsetDirection,
    };
}

/**
 * An axis and its grid use the same style, orientation and scale type.
 * @param {import("../scales/axisResolution.js").default} resolution
 * @param {Axis} props
 * @param {import("./view.js").default} [parent]
 */
export function axisDefaults(resolution, props, parent = resolution.hostView) {
    const { channel, scaleResolution } = resolution;
    return getConfiguredAxisDefaults(parent.getConfigScopes(), {
        channel,
        orient: props.orient ?? CHANNEL_ORIENTS[channel][0],
        type: /** @type {import("../spec/channel.js").Type} */ (
            scaleResolution.type
        ),
        style: props.style,
    });
}

/** An internal view that renders an axis. */
export default class AxisView extends LayerView {
    #effectiveExtent;

    /** @type {(() => void) | undefined} Pending post-scale setup. */
    #configureDomainGaps;

    /** @type {UnitView | undefined} */
    #labelsView;

    // This assumes the labels collector identity stays stable for the lifetime
    // of the AxisView. If flow reinitialization starts replacing collectors for
    // existing axis views, track the collector instance instead of a boolean.
    #labelsObserverAttached = false;

    #measurementScheduled = false;

    /**
     *
     * @typedef {import("../spec/view.js").LayerSpec} LayerSpec
     * @typedef {import("./view.js").default} View
     * @typedef {import("../spec/axis.js").Axis} Axis
     * @typedef {import("../spec/axis.js").GenomeAxis} GenomeAxis
     * @typedef {import("../spec/axis.js").AxisOrient} AxisOrient
     * @typedef {import("./layout/flexLayout.js").SizeDef} SizeDef
     * @typedef {import("./view.js").ViewOptions & {
     *     labelClipPolicy?: AxisLabelClipPolicy
     * }} AxisViewOptions
     */

    /**
     * @param {Axis} axisProps
     * @param {import("../scales/axisResolution.js").default} resolution
     * @param {import("./containerView.js").default} layoutParent
     * @param {import("./view.js").default} [dataParent]
     * @param {AxisViewOptions} [options]
     */
    constructor(
        axisProps,
        resolution,
        layoutParent,
        dataParent = layoutParent,
        options
    ) {
        const { channel } = resolution;
        const type = resolution.scaleResolution.type;
        const scaleResolution = dataParent.getScaleResolution(channel);
        const zoomable = scaleResolution.isZoomable();
        const hasConfiguredZoomExtent =
            scaleResolution.hasConfiguredZoomExtent();
        const configuredDefaults = axisDefaults(
            resolution,
            axisProps,
            dataParent
        );
        const textDefaults = getConfiguredMarkDefaults(
            dataParent.getConfigScopes(),
            "text",
            undefined
        );

        /** @type {Axis} */
        const preliminaryAxisProps = {
            ...configuredDefaults,
            ...axisProps,
            title: resolution.getTitle(configuredDefaults.title),
        };

        // Now the presence of genomeAxis is based on field type, not scale type.
        // TODO: Use scale instead. However, it would make the initialization much more
        // complex because scales are not available before scale resolution.
        const genomeAxis = type == "locus";

        /** @type {GenomeAxis} */
        const fullAxisProps = resolveMinorTicks(
            {
                ...getDefaultAngleAndAlign(type, preliminaryAxisProps),
                ...preliminaryAxisProps,
                ...(genomeAxis
                    ? getFixedGenomeAxisProps(preliminaryAxisProps)
                    : {}),
            },
            scaleResolution
        );

        if (
            fullAxisProps.labelSqueeze &&
            scaleResolution.getResolvedScaleType() !== "band"
        )
            throw new Error("Axis labelSqueeze requires a band scale.");

        const axisSpec = genomeAxis
            ? createGenomeAxis(
                  fullAxisProps,
                  type,
                  textDefaults,
                  zoomable,
                  hasConfiguredZoomExtent
              )
            : createAxis(
                  fullAxisProps,
                  type,
                  zoomable,
                  hasConfiguredZoomExtent,
                  options?.labelClipPolicy ?? "pixel",
                  textDefaults
              );
        const gappedDomain =
            fullAxisProps.domain && scaleResolution.hasGroupingGaps();
        if (gappedDomain) {
            const categorical = ["band", "point"].includes(
                scaleResolution.getResolvedScaleType()
            );
            const domain = /** @type {import("../spec/view.js").UnitSpec} */ (
                axisSpec.layer[0]
            );
            axisSpec.layer[0] = {
                name: "domain",
                layer: [
                    {
                        ...domain,
                        name: "continuous",
                        transform: [
                            { type: "filter", expr: "!" + DOMAIN_GAPS_PARAM },
                        ],
                    },
                    {
                        ...domain,
                        name: "groups",
                        data: {
                            lazy: { type: "scaleGroups", channels: [channel] },
                        },
                        transform: [
                            { type: "filter", expr: DOMAIN_GAPS_PARAM },
                        ],
                        mark: {
                            .../** @type {import("../spec/mark.js").RuleProps} */ (
                                domain.mark
                            ),
                            clamp: channel,
                        },
                        // Categorical endpoints include whole bands; numeric
                        // index/locus intervals retain half-open endpoints.
                        encoding: {
                            [channel]: {
                                field: channel + "Start",
                                type,
                                band: 0,
                                ...(categorical
                                    ? {}
                                    : { [GAP_PEER]: channel + "2" }),
                            },
                            [channel + "2"]: {
                                field: channel + "End",
                                band: categorical ? 1 : 0,
                                ...(categorical ? {} : { [GAP_PEER]: channel }),
                            },
                        },
                    },
                ],
            };
        }

        super(
            axisSpec,
            layoutParent.context,
            layoutParent,
            dataParent,
            `axis_${axisProps.orient}`,
            options
        );

        /** @type {AxisLabelClipPolicy} */
        this.labelClipPolicy = options?.labelClipPolicy ?? "pixel";

        this.axisProps = fullAxisProps;
        this.#effectiveExtent = getExtent(fullAxisProps);

        if (gappedDomain) {
            const setEnabled = this.paramRuntime.allocateSetter(
                DOMAIN_GAPS_PARAM,
                false
            );
            this.#configureDomainGaps = () => {
                const mapping = scaleResolution.getMappingRef();
                setEnabled(hasEffectiveGroupingGaps(mapping.get()));
                this.registerDisposer(
                    this.paramRuntime.effect([mapping], () =>
                        setEnabled(hasEffectiveGroupingGaps(mapping.get()))
                    )
                );
            };
        }

        markViewAsNonAddressable(this, { skipSubtree: true });
        markViewAsChrome(this, { skipSubtree: true });
    }

    configurePostScaleParams() {
        super.configurePostScaleParams();
        this.#configureDomainGaps?.();
        this.#configureDomainGaps = undefined;
    }

    async initializeChildren() {
        await super.initializeChildren();

        const labelsView = this.getDescendants().find(
            (view) =>
                view instanceof UnitView && view.name === LABELS_LAYER_NAME
        );
        if (labelsView instanceof UnitView) {
            this.#labelsView = labelsView;
        }

        if (!this.axisProps.labels || !this.#labelsView) {
            return;
        }

        this.registerDisposer(
            this._addBroadcastHandler("subtreeDataReady", () =>
                this.#ensureLabelsObserver()
            )
        );
    }

    getSize() {
        /** @type {SizeDef} */
        const perpendicularSize = { px: this.getPerpendicularSize() };

        /** @type {SizeDef} */
        const mainSize = { grow: 1 };

        if (ORIENT_CHANNELS[this.axisProps.orient] == "x") {
            return new FlexDimensions(mainSize, perpendicularSize);
        } else {
            return new FlexDimensions(perpendicularSize, mainSize);
        }
    }

    getPerpendicularSize() {
        return this.#effectiveExtent;
    }

    isPickingSupported() {
        return false;
    }

    #scheduleAutoExtentMeasurement() {
        if (this.#measurementScheduled) {
            return;
        }

        this.#measurementScheduled = true;
        queueMicrotask(() => {
            this.#measurementScheduled = false;
            this.#updateAutoExtent();
        });
    }

    #ensureLabelsObserver() {
        if (this.#labelsObserverAttached) {
            return;
        }

        const readout = this.#labelsView?.getDataReadout();
        if (!readout) {
            return;
        }

        this.#labelsObserverAttached = true;
        this.registerDisposer(
            readout.observe(() => this.#scheduleAutoExtentMeasurement())
        );

        if (readout.completed) {
            this.#scheduleAutoExtentMeasurement();
        }
    }

    #updateAutoExtent() {
        const channel = orient2channel(this.axisProps.orient);
        const scaleResolution = this.dataParent.getScaleResolution(channel);
        if (
            scaleResolution &&
            !hasMeasurableDomain(scaleResolution.getScale())
        ) {
            return;
        }

        const measuredLabelExtent = getMeasuredLabelExtent(
            this.axisProps,
            this.#labelsView
        );
        if (measuredLabelExtent === undefined) {
            return;
        }

        const nextExtent = getExtent(this.axisProps, measuredLabelExtent);
        const willGrow =
            nextExtent >= this.#effectiveExtent + AUTO_EXTENT_GROW_THRESHOLD_PX;

        if (!willGrow) {
            return;
        }

        this.#effectiveExtent = nextExtent;
        refreshMeasurements();
        this.context.requestLayoutReflow();
    }
}

/**
 * Axis extent can grow as soon as the displayed domain is usable, even while
 * other contributors are pending. Ignore empty or degenerate domains so their
 * provisional labels cannot permanently enlarge the grow-only axis extent.
 * @param {import("../types/encoder.js").VegaScale} scale
 */
function hasMeasurableDomain(scale) {
    const domain = scale.domain();
    if (!isContinuous(scale.type)) return domain.length > 0;
    return (
        domain.length >= 2 &&
        domain.every((value) => Number.isFinite(Number(value))) &&
        domain.some((value) => Number(value) !== Number(domain[0]))
    );
}

/**
 * @param {Axis} axisProps
 * @param {number} [measuredLabelExtent]
 */
function getExtent(axisProps, measuredLabelExtent) {
    /** @type {number} */
    let extent = getFixedAxisExtent(axisProps);

    if (axisProps.labels) {
        extent += measuredLabelExtent ?? getHeuristicLabelExtent(axisProps);
    }

    // TODO: Include chrom ticks and labels!

    return clampAxisExtent(axisProps, extent);
}

/** @param {Axis} axis */
function tickExtent(axis) {
    return Math.max(
        axis.ticks ? axis.tickSize : 0,
        axis.minorTicks ? (axis.minorTickSize ?? axis.tickSize / 2) : 0
    );
}

/**
 * @param {Axis} axisProps
 */
function getFixedAxisExtent(axisProps) {
    let extent = tickExtent(axisProps);

    if (axisProps.labels) {
        extent += axisProps.labelPadding;
    }

    if (axisProps.title) {
        extent +=
            axisProps.titlePadding +
            axisProps.titleFontSize +
            labelSpan(axisProps.title, axisProps.titleFontSize);
    }

    return extent;
}

/**
 * @param {Axis} axisProps
 */
function getHeuristicLabelExtent(axisProps) {
    return orient2channel(axisProps.orient) == "x"
        ? axisProps.labelFontSize
        : Y_AXIS_LABEL_HEURISTIC_PX;
}

/**
 * @param {Axis} axisProps
 * @param {number} extent
 */
function clampAxisExtent(axisProps, extent) {
    return Math.min(
        axisProps.maxExtent || Infinity,
        Math.max(axisProps.minExtent || 0, extent)
    );
}

/**
 * @param {Axis} axisProps
 * @param {UnitView | undefined} labelsView
 */
function getMeasuredLabelExtent(axisProps, labelsView) {
    const readout = labelsView?.getDataReadout();
    if (!readout?.completed) {
        return undefined;
    }

    const textMark = /** @type {import("../marks/text.js").default} */ (
        labelsView.mark
    );
    const size = Number(textMark.properties.size);
    const height = textMark.fontMeasurement.getHeight(size);
    const direction =
        orient2channel(axisProps.orient) == "x" ? "vertical" : "horizontal";
    let perpendicularExtent = getProjectedTextExtent(
        { width: 0, height },
        axisProps.labelAngle,
        direction
    );
    readout.visitData((datum) => {
        const width = Number(datum[LABEL_WIDTH_FIELD]) || 0;
        perpendicularExtent = Math.max(
            perpendicularExtent,
            getProjectedTextExtent(
                { width, height: height + labelSpan(datum.label, size) },
                axisProps.labelAngle,
                direction
            )
        );
    });

    return Math.ceil(perpendicularExtent);
}

/**
 * @param {GenomeAxis} axisProps
 * @returns {Axis}
 */
function getFixedGenomeAxisProps(axisProps) {
    switch (getAxisGeometry(axisProps).tickSide) {
        case "bottom":
        case "top":
            return {};
        case "left":
            return {
                labelAngle: -90,
                labelAlign: "center",
                labelPadding: 6,
            };
        case "right":
            return {
                labelAngle: 90,
                labelAlign: "center",
                labelPadding: 6,
            };
        default:
            throw new Error("Invalid axis orient: " + axisProps.orient);
    }
}

/**
 * @param {string} type
 * @param {Axis} axisProps
 */
function getDefaultAngleAndAlign(type, axisProps) {
    const orient = getAxisGeometry(axisProps).tickSide;
    const discrete = type == "nominal" || type == "ordinal";

    /** @type {import("../spec/font.js").Align} */
    let align = "center";
    /** @type {import("../spec/font.js").Baseline} */
    let baseline = "middle";

    /** @type {number} */
    let angle =
        axisProps.labelAngle ??
        ((orient == "top" || orient == "bottom") && discrete ? -90 : 0);

    // TODO: Setting labelAngle of left or right axis to 90 or -90 should center the labels

    switch (orient) {
        case "left":
            align = "right";
            break;
        case "right":
            align = "left";
            break;
        case "top":
        case "bottom":
            if (Math.abs(angle) > 30) {
                align = angle > 0 === (orient == "bottom") ? "left" : "right";
                baseline = "middle";
            } else {
                baseline = orient == "top" ? "alphabetic" : "top";
            }
            break;
        default:
    }

    return {
        labelAlign: align,
        labelAngle: angle,
        labelBaseline: baseline,
    };
}

/**
 * @param {string} type
 * @param {Axis} axisProps
 * @returns {false | "auto" | "parity" | "greedy"}
 */
function getLabelOverlap(type, axisProps) {
    const supportedAngle = axisProps.labelAngle % 90 == 0;
    const configured = axisProps.labelOverlap;

    if (configured === undefined) {
        return isContinuousAxisType(type) && supportedAngle ? "auto" : false;
    } else if (configured === false) {
        return false;
    } else if (!supportedAngle) {
        throw new Error(
            "Axis label overlap removal requires an axis-aligned label angle."
        );
    } else {
        return configured === true ? "parity" : configured;
    }
}

/**
 * @param {string} type
 * @param {Axis} axisProps
 * @param {boolean} zoomable
 * @returns {false | number}
 */
function getLabelFlush(type, axisProps, zoomable) {
    const supportedAngle = axisProps.labelAngle % 90 == 0;
    const configured = axisProps.labelFlush;

    if (configured === undefined) {
        return orient2channel(axisProps.orient) == "x" &&
            isContinuousAxisType(type) &&
            !zoomable &&
            supportedAngle
            ? 1
            : false;
    } else if (configured === false) {
        return false;
    } else if (!isContinuousAxisType(type)) {
        throw new Error(
            "Axis label flushing requires a quantitative, index, or locus axis."
        );
    } else if (!supportedAngle) {
        throw new Error(
            "Axis label flushing requires an axis-aligned label angle."
        );
    } else {
        return configured === true ? 1 : configured;
    }
}

/**
 * @param {string} type
 * @param {Axis} axisProps
 * @param {boolean} zoomable
 * @param {boolean} hasConfiguredZoomExtent
 */
function getLabelFlushZoomExtent(
    type,
    axisProps,
    zoomable,
    hasConfiguredZoomExtent
) {
    return (
        axisProps.labelFlush !== false &&
        orient2channel(axisProps.orient) == "x" &&
        isContinuousAxisType(type) &&
        axisProps.labelAngle % 90 == 0 &&
        zoomable &&
        hasConfiguredZoomExtent
    );
}

/** @param {string} type */
function isContinuousAxisType(type) {
    switch (type) {
        case "quantitative":
        case "index":
        case "locus":
            return true;
        case "nominal":
        case "ordinal":
            return false;
        default:
            throw new Error("Invalid axis field type: " + type);
    }
}

/**
 * @param {Axis} axisProps
 * @param {string} type
 * @param {boolean} zoomable
 * @param {boolean} hasConfiguredZoomExtent
 * @param {"pixel" | "anchor"} labelClipPolicy
 * @param {Record<string, any>} [textDefaults]
 * @param {{
 *     textStyle: ReturnType<typeof resolveTextStyle>,
 *     align: "left" | "center" | "right",
 *     padding: number,
 * }} [chromLabelLayout]
 * @returns {LayerSpec}
 */
function createAxis(
    axisProps,
    type,
    zoomable,
    hasConfiguredZoomExtent,
    labelClipPolicy = "pixel",
    textDefaults = {},
    chromLabelLayout
) {
    // TODO: Ensure that no channels except the positional ones are shared

    const ap = axisProps;
    const labelTextStyle = resolveTextStyle(
        ap.labelFont,
        ap.labelFontStyle,
        ap.labelFontWeight,
        ap.labelFontSize,
        textDefaults
    );
    const labelOverlap = ap.labelSqueeze ? false : getLabelOverlap(type, ap);
    const labelFlush = getLabelFlush(type, ap, zoomable);
    const labelFlushZoomExtent = getLabelFlushZoomExtent(
        type,
        ap,
        zoomable,
        hasConfiguredZoomExtent
    );
    const layoutLabels =
        !!chromLabelLayout ||
        !!labelOverlap ||
        labelFlush !== false ||
        labelFlushZoomExtent;

    const main = orient2channel(ap.orient);
    const secondary = getPerpendicularChannel(main);

    const { anchor, offsetDirection, tickSide } = getAxisGeometry(ap);

    const makeMainDomainDef = () => ({
        field: "value",
        type,
    });

    /**
     * @return {import("../spec/transform.js").TransformParams[]}
     */
    const createLabelTransforms = () => {
        const labelFont = {
            fontSize: labelTextStyle.size,
            font: labelTextStyle.font,
            fontStyle: labelTextStyle.fontStyle,
            fontWeight: labelTextStyle.fontWeight,
        };
        /** @type {import("../spec/transform.js").TransformParams[]} */
        const transform = [];
        if ((ap.labelLimit ?? 0) > 0) {
            transform.push({
                type: "truncateText",
                field: "label",
                limit: ap.labelLimit,
                ...labelFont,
            });
        }
        transform.push({
            type: "measureText",
            field: "label",
            as: LABEL_WIDTH_FIELD,
            ...labelFont,
        });

        if (chromLabelLayout) {
            const style = chromLabelLayout.textStyle;
            transform.push({
                type: "measureText",
                field: "chromLabel",
                as: CHROM_LABEL_WIDTH_FIELD,
                fontSize: style.size,
                font: style.font,
                fontStyle: style.fontStyle,
                fontWeight: style.fontWeight,
            });
        }

        if (layoutLabels) {
            transform.push({
                type: "axisLabelLayout",
                channel: main,
                labelWidth: LABEL_WIDTH_FIELD,
                labelFontSize: labelTextStyle.size,
                labelAngle: ap.labelAngle,
                labelAlign: ap.labelAlign,
                labelBaseline: ap.labelBaseline,
                labelFlush,
                labelFlushZoomExtent,
                labelFlushOffset: ap.labelFlushOffset ?? 0,
                labelOffset: LABEL_OFFSET_FIELD,
                labelOverlap,
                labelSeparation: ap.labelSeparation ?? 2,
                labelVisible: LABEL_VISIBLE_FIELD,
                ...(chromLabelLayout
                    ? {
                          chromLabelWidth: CHROM_LABEL_WIDTH_FIELD,
                          chromLabelAlign: chromLabelLayout.align,
                          chromLabelPadding: chromLabelLayout.padding,
                          chromLabelSpacing: CHROM_LABEL_TICK_SPACING,
                      }
                    : {}),
            });
        }

        return transform;
    };

    /** @type {LayerSpec} */
    const axisSpec = {
        // Force the resolution towards the parent view even if it has "independent" behavior
        resolve: { scale: { [main]: "forced" } },
        domainInert: true,
        data: {
            lazy: {
                type: "axisTicks",
                channel: main,
                axis: axisProps,
            },
        },
        layer: [],
    };

    if (ap.domain) {
        axisSpec.layer.push({
            name: "domain",
            data: { values: [{}] },
            mark: {
                type: "rule",
                clip: false,
                strokeDash: ap.domainDash,
                strokeCap: ap.domainCap,
                color: ap.domainColor,
                [secondary]: anchor,
                size: ap.domainWidth,
            },
        });
    }

    const subdivide = ap.minorTicks || ap.minorGrid;
    if (ap.ticks || ap.minorTicks || ap.labels) {
        /** @type {LayerSpec} */
        const ticksAndLabels = {
            name: TICKS_AND_LABELS_LAYER_NAME,
            transform: ap.labels ? createLabelTransforms() : undefined,
            encoding: {
                [main]: makeMainDomainDef(),
            },
            layer: [],
        };

        if (ap.ticks || ap.minorTicks) {
            const encode = tickEncoder(ap.minorTicks);
            const length = offsetDirection * ap.tickSize;
            ticksAndLabels.layer.push({
                name: "ticks",
                transform: subdivide
                    ? tickFilter(ap.ticks, ap.minorTicks)
                    : undefined,
                mark: {
                    type: "rule",
                    clip: false,
                    clamp: main,
                    strokeDash: ap.tickDash,
                    strokeCap: ap.tickCap,
                },
                encoding: {
                    [secondary]: { value: anchor },
                    [secondary + "2"]: { value: anchor },
                    // The second endpoint shares the first endpoint's offset scale.
                    ...(ap.minorTicks
                        ? { [secondary + "Offset"]: { expr: "0", scale: null } }
                        : {}),
                    [secondary + "2Offset"]: encode(
                        length,
                        offsetDirection * (ap.minorTickSize ?? ap.tickSize / 2)
                    ),
                    color: encode(ap.tickColor, ap.minorTickColor),
                    size: encode(ap.tickWidth, ap.minorTickWidth),
                },
            });
        }

        if (ap.labels) {
            ticksAndLabels.layer.push({
                name: LABELS_LAYER_NAME,
                transform: layoutLabels
                    ? [{ type: "filter", expr: `datum.${LABEL_VISIBLE_FIELD}` }]
                    : subdivide
                      ? [{ type: "filter", expr: "datum.major" }]
                      : undefined,
                mark: {
                    type: "text",
                    lineHeight: LINE_ADVANCE,
                    clip: labelClipPolicy === "anchor" ? "never" : false,
                    cullByVisibleRange:
                        labelClipPolicy === "anchor" ? main : undefined,
                    ...(ap.labelSqueeze
                        ? { squeeze: true, flushX: false, flushY: false }
                        : {}),
                    align: ap.labelAlign,
                    angle: ap.labelAngle,
                    baseline: ap.labelBaseline,
                    font: labelTextStyle.font,
                    fontStyle: labelTextStyle.fontStyle,
                    fontWeight: labelTextStyle.fontWeight,
                    [secondary + "Offset"]:
                        ((ap.minorTicks ? tickExtent(ap) : ap.tickSize) +
                            ap.labelPadding) *
                        offsetDirection,
                    [secondary]: anchor,
                    size: labelTextStyle.size,
                    color: ap.labelColor,
                },
                encoding: {
                    [main]: {
                        ...makeMainDomainDef(),
                        ...(ap.labelSqueeze ? { band: 0 } : {}),
                    },
                    ...(ap.labelSqueeze
                        ? { [main + "2"]: { ...makeMainDomainDef(), band: 1 } }
                        : {}),
                    ...(labelFlush !== false || labelFlushZoomExtent
                        ? {
                              [main + "Offset"]: {
                                  field: LABEL_OFFSET_FIELD,
                                  type: "quantitative",
                                  scale: null,
                              },
                          }
                        : {}),
                    text: { field: "label" },
                },
            });
        }

        axisSpec.layer.push(ticksAndLabels);
    }

    if (ap.title) {
        /** @type {Partial<import("../spec/mark.js").TextProps>} */
        const rangedTitleProps =
            ap.titleFit === "range"
                ? {
                      [main]: 0,
                      [main + "2"]: 1,
                      [main === "x" ? "flushX" : "flushY"]: true,
                  }
                : {
                      [main]: 0.5,
                  };

        axisSpec.layer.push({
            name: "title",
            data: { values: [{}] },
            mark: {
                ...rangedTitleProps,
                type: "text",
                lineHeight: LINE_ADVANCE,
                clip: false,
                align: "center",
                baseline: tickSide == "bottom" ? "bottom" : "top",
                angle: [0, 90, 0, -90][
                    ["top", "right", "bottom", "left"].indexOf(tickSide)
                ],
                text: ap.title,
                color: ap.titleColor,
                font: ap.titleFont,
                size: ap.titleFontSize,
                fontStyle: ap.titleFontStyle,
                fontWeight: ap.titleFontWeight,
                [secondary]: 1 - anchor,
            },
        });
    }

    return axisSpec;
}

/**
 * @param {GenomeAxis} axisProps
 * @param {string} type
 * @param {Record<string, any>} [textDefaults]
 * @param {boolean} [zoomable]
 * @param {boolean} [hasConfiguredZoomExtent]
 * @returns {LayerSpec}
 */
export function createGenomeAxis(
    axisProps,
    type,
    textDefaults = {},
    zoomable = true,
    hasConfiguredZoomExtent = false
) {
    const ap = axisProps;
    const chromLabelTextStyle = resolveTextStyle(
        ap.chromLabelFont,
        ap.chromLabelFontStyle,
        ap.chromLabelFontWeight,
        ap.chromLabelFontSize,
        textDefaults
    );

    const main = orient2channel(ap.orient);
    const secondary = getPerpendicularChannel(main);

    const { anchor, offsetDirection, tickSide } = getAxisGeometry(ap);
    const chromLabelLayout = {
        textStyle: chromLabelTextStyle,
        align: /** @type {"left" | "center" | "right"} */ (
            tickSide == "right" ? "left" : ap.chromLabelAlign
        ),
        padding: CHROM_LABEL_RANGE_PADDING,
    };

    // Create an ordinary axis
    const axisSpec = createAxis(
        axisProps,
        type,
        zoomable,
        hasConfiguredZoomExtent,
        "pixel",
        textDefaults,
        axisProps.chromLabels ? chromLabelLayout : undefined
    );

    if (axisProps.chromTicks || axisProps.chromLabels) {
        /** @type {import("../spec/view.js").LayerSpec} */
        const chromLayerSpec = {
            // TODO: Configuration
            name: CHROM_LAYER_NAME,
            data: {
                lazy: {
                    type: "axisGenome",
                    channel: main,
                },
            },
            encoding: {
                // TODO: { chrom: "name", type: "locus" } // without pos = pos is 0
                [main]: {
                    field: "continuousStart",
                    type,
                    band: 0,
                },
            },
            layer: [],
        };

        if (axisProps.chromTicks) {
            chromLayerSpec.layer.push({
                name: "chromosome_ticks",
                mark: {
                    type: "rule",
                    strokeDash: axisProps.chromTickDash,
                    strokeDashOffset: axisProps.chromTickDashOffset,
                    [secondary]: anchor,
                    [secondary + "2"]: anchor,
                    [secondary + "2Offset"]: offsetDirection * ap.chromTickSize,
                    color: axisProps.chromTickColor,
                    size: ap.chromTickWidth,
                },
            });
        }

        if (axisProps.chromLabels) {
            const horizontal = main === "x";
            const fadeProps = horizontal
                ? {
                      viewportEdgeFadeWidthLeft: 20,
                      viewportEdgeFadeWidthRight: 20,
                      viewportEdgeFadeDistanceRight: -10,
                      viewportEdgeFadeDistanceLeft: -20,
                  }
                : tickSide === "left"
                  ? {
                        viewportEdgeFadeWidthBottom: 20,
                        viewportEdgeFadeWidthTop: 20,
                        viewportEdgeFadeDistanceBottom: -20,
                        viewportEdgeFadeDistanceTop: -10,
                    }
                  : {};

            chromLayerSpec.layer.push({
                name: "chromosome_labels",
                mark: {
                    type: "text",
                    lineHeight: LINE_ADVANCE,
                    size: chromLabelTextStyle.size,
                    font: chromLabelTextStyle.font,
                    fontWeight: chromLabelTextStyle.fontWeight,
                    fontStyle: chromLabelTextStyle.fontStyle,
                    color: ap.chromLabelColor,
                    align:
                        tickSide === "right"
                            ? "right"
                            : axisProps.chromLabelAlign,
                    baseline: "alphabetic",
                    clip: false,
                    [secondary]: anchor,
                    angle: horizontal ? 0 : tickSide === "left" ? -90 : 90,
                    [horizontal ? "paddingX" : "paddingY"]:
                        chromLabelLayout.padding,
                    dy:
                        tickSide === "bottom"
                            ? ap.chromLabelPadding +
                              ap.chromLabelFontSize * 0.73
                            : -ap.chromLabelPadding,
                    ...fadeProps,
                },
                encoding: {
                    [main + "2"]: {
                        field: "continuousEnd",
                        type,
                    },
                    text: { field: "name" },
                },
            });
        }

        axisSpec.layer.push(chromLayerSpec);
    }

    return axisSpec;
}

/**
 * Resolves axis-specific font properties over the effective text-mark defaults.
 *
 * @param {string | undefined} font
 * @param {import("../spec/font.js").FontStyle | undefined} fontStyle
 * @param {import("../spec/font.js").FontWeight | undefined} fontWeight
 * @param {number | undefined} size
 * @param {Record<string, any>} textDefaults
 */
function resolveTextStyle(font, fontStyle, fontWeight, size, textDefaults) {
    return {
        font: font ?? textDefaults.font,
        fontStyle: fontStyle ?? textDefaults.fontStyle,
        fontWeight: fontWeight ?? textDefaults.fontWeight,
        size: size ?? textDefaults.size,
    };
}

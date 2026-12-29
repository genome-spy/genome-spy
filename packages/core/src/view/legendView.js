/**
 * Legend generation is largely modeled after Vega and Vega-Lite legends,
 * including the public properties, default values, and legend-type/entry
 * logic. The most relevant references are:
 *
 * - vega-lite/src/legend.ts
 * - vega-lite/src/compile/legend/*
 * - vega/packages/vega-parser/src/parsers/legend.js
 * - vega/packages/vega-parser/src/parsers/guides/legend-*.js
 * - vega/packages/vega-view-transforms/src/layout/legend.js
 *
 * GenomeSpy's implementation is intentionally different. Vega emits a Vega
 * legend definition and relies on the scenegraph plus legend layout transform
 * for final mark bounds and placement. GenomeSpy instead builds legends from
 * ordinary internal views and marks, uses `measureText`/`packLegendLabels` for
 * symbol entry layout, and lets `GridChild` own local side/corner placement and
 * stacked legend regions.
 */

import { isLogarithmic } from "vega-scale";
import ContainerView from "./containerView.js";
import {
    FlexDimensions,
    getLargestSize,
    getSizeDefMaxPx,
    getSizeDefMinPx,
    getMinimumSize,
    mapToPixelCoords,
    sumSizeDefs,
    wrapFlexItems,
} from "./layout/flexLayout.js";
import { refreshMeasurements } from "./layout/measure.js";
import UnitView from "./unitView.js";
import {
    createBackground,
    createBackgroundStroke,
} from "./gridView/viewBackground.js";
import { getConfiguredViewBackground } from "../config/viewConfig.js";
import { propagateInteraction } from "./interactionRouting.js";
import { getLegendAnchorFactor } from "./gridView/legendLayout.js";
import { markViewAsChrome, markViewAsNonAddressable } from "./viewSelectors.js";
import { truncateText } from "../fonts/truncateText.js";
import { measureText, requestFont, labelSpan } from "../fonts/textMetrics.js";
import {
    bindGradientLegend,
    gradientBrushLayers,
} from "./legend/gradientLegendBinding.js";
import { bindLegend } from "./legend/legendBinding.js";
import { adaptiveTickCountExpr } from "../config/defaults/axisDefaults.js";
import {
    DEFAULT_GRADIENT_STROKE_WIDTH,
    DEFAULT_GRADIENT_THICKNESS,
    DEFAULT_GRADIENT_TICK_COUNT,
} from "../config/defaults/legendDefaults.js";

const LABEL_WIDTH_FIELD = "_legendLabelWidth";
const SYMBOL_SIZE_FIELD = "_legendSymbolSize";
const SYMBOL_STROKE_WIDTH_FIELD = "_legendStrokeWidth";
const DEFAULT_GRADIENT_LEGEND_LENGTH = 200;
const DEFAULT_GRADIENT_SAMPLE_COUNT = 256;
const DEFAULT_GRADIENT_TICK_SIZE = 4;
const MIN_GRADIENT_LEGEND_LENGTH = 40;
const AUTO_EXTENT_GROW_THRESHOLD_PX = 2;
const TITLE_ALIGN_BY_ANCHOR = /** @type {const} */ ({
    start: "left",
    middle: "center",
    end: "right",
});
const TITLE_BASELINE_BY_ANCHOR = /** @type {const} */ ({
    start: "top",
    middle: "middle",
    end: "bottom",
});
/** @type {import("../spec/view.js").ViewBackground} */
const LEGEND_VIEW_BACKGROUND = {
    fillOpacity: 0,
    shadowOpacity: 0,
    strokeOpacity: 0,
};

/**
 * @typedef {import("../spec/legend.js").LegendConfig} LegendConfig
 * @typedef {import("./legend/legendEntries.js").LegendEntry} LegendEntry
 * @typedef {import("../spec/view.js").VConcatSpec | import("../spec/view.js").HConcatSpec} LegendRootSpec
 * @typedef {{
 *     mark?: Partial<import("../spec/mark.js").PointProps>,
 *     encoding?: Partial<import("../spec/channel.js").Encoding>
 * }} SymbolLegendStyle
 */

/**
 * @param {LegendConfig} legend
 * @returns {import("../spec/view.js").ViewBackground}
 */
function createLegendViewBackground(legend) {
    return {
        fill: legend.backgroundFill,
        fillOpacity: legend.backgroundFill
            ? (legend.backgroundFillOpacity ?? 1)
            : 0,
        stroke: legend.backgroundStroke,
        strokeWidth: legend.backgroundStrokeWidth,
        strokeOpacity: legend.backgroundStroke
            ? (legend.backgroundStrokeOpacity ?? 1)
            : 0,
        shadowOpacity: 0,
    };
}

/**
 * @param {LegendConfig} legend
 * @param {import("../types/viewContext.js").default} context
 * @returns {import("../spec/view.js").UnitSpec | undefined}
 */
function createLegendTitleSpec(legend, context) {
    const title = legend.title;

    if (!title) {
        return undefined;
    }

    const titleFontSize = legend.titleFontSize ?? 11;
    const titlePadding = legend.titlePadding ?? 5;
    const sideTitle = isSideTitle(legend);
    const titleWidth = Math.ceil(getTitleWidth(legend, context));
    const sideTitleWidth = titleWidth + titlePadding;
    const anchor = legend.titleAnchor ?? (sideTitle ? "middle" : "start");
    const anchorFactor = getLegendAnchorFactor(anchor);

    return {
        name: "title",
        width: sideTitle ? sideTitleWidth : undefined,
        height: sideTitle ? { grow: 1 } : getTitleHeight(legend) + titlePadding,
        view: LEGEND_VIEW_BACKGROUND,
        data: {
            values: [{ label: title }],
        },
        transform: [
            {
                type: "truncateText",
                field: "label",
                limit: legend.titleLimit,
                fontSize: titleFontSize,
                font: legend.titleFont,
                fontStyle: legend.titleFontStyle,
                fontWeight: legend.titleFontWeight,
            },
        ],
        mark: {
            type: "text",
            clip: false,
            x: sideTitle
                ? getTitleOrient(legend) == "right" && sideTitleWidth > 0
                    ? titlePadding / sideTitleWidth
                    : 0
                : anchorFactor,
            y: sideTitle ? 1 - anchorFactor : 0.5,
            align:
                legend.titleAlign ??
                (sideTitle ? "left" : TITLE_ALIGN_BY_ANCHOR[anchor]),
            baseline: sideTitle ? TITLE_BASELINE_BY_ANCHOR[anchor] : "middle",
            color: legend.titleColor,
            font: legend.titleFont,
            fontStyle: legend.titleFontStyle,
            fontWeight: legend.titleFontWeight,
            size: titleFontSize,
        },
        encoding: {
            text: { field: "label" },
        },
    };
}

/**
 * @param {LegendConfig} legend
 * @param {import("../spec/view.js").ViewSpec} body
 * @param {import("../types/viewContext.js").default} context
 * @param {import("../spec/channel.js").ChannelWithScale[]} [forcedScaleChannels]
 * @returns {LegendRootSpec}
 */
function createLegendRootSpec(legend, body, context, forcedScaleChannels = []) {
    const title = createLegendTitleSpec(legend, context);
    /** @type {{ vconcat: import("../spec/view.js").ViewSpec[] } | { hconcat: import("../spec/view.js").ViewSpec[] }} */
    let children;

    if (!title) {
        children = { vconcat: [body] };
    } else if (getTitleOrient(legend) == "bottom") {
        children = { vconcat: [body, title] };
    } else if (getTitleOrient(legend) == "left") {
        children = { hconcat: [title, body] };
    } else if (getTitleOrient(legend) == "right") {
        children = { hconcat: [body, title] };
    } else {
        children = { vconcat: [title, body] };
    }

    return {
        name: "legend_" + (legend.orient ?? "right"),
        config: { mark: { tooltip: null } },
        padding: legend.padding,
        resolve: {
            scale: Object.fromEntries(
                forcedScaleChannels.map((channel) => [channel, "forced"])
            ),
        },
        spacing: 0,
        ...children,
    };
}

/**
 * @param {LegendConfig} legend
 */
function isHorizontalLegend(legend) {
    return legend.direction == "horizontal";
}

/**
 * @param {LegendConfig} legend
 */
function hasHorizontalRegionAxis(legend) {
    return legend.orient == "top" || legend.orient == "bottom";
}

/**
 * @param {LegendConfig} legend
 * @returns {import("../spec/legend.js").LegendTitleOrient}
 */
function getTitleOrient(legend) {
    return legend.titleOrient ?? "top";
}

/**
 * @param {LegendConfig} legend
 */
function isSideTitle(legend) {
    const titleOrient = getTitleOrient(legend);

    return titleOrient == "left" || titleOrient == "right";
}

/**
 * Returns the total space needed for a centered gradient border stroke.
 *
 * @param {LegendConfig} legend
 */
function getGradientBorderOutset(legend) {
    return legend.gradientStrokeColor !== undefined
        ? (legend.gradientStrokeWidth ?? DEFAULT_GRADIENT_STROKE_WIDTH)
        : 0;
}

/**
 * @param {string | import("../spec/parameter.js").ExprRef | undefined} value
 * @returns {import("../spec/channel.js").ValueDef | undefined}
 */
function createBaseColorEncoding(value) {
    if (value === undefined) {
        return undefined;
    } else if (value == "transparent") {
        return { value: null };
    } else {
        return { value };
    }
}

/**
 * Rule and link marks use the `size` channel as stroke width. Vega/Vega-Lite
 * still represent comparable guides as symbol legends; GenomeSpy renders this
 * variant as a short rule so the legend explains stroke width directly.
 *
 * @param {object} options
 * @param {import("../spec/channel.js").ChannelWithScale} options.channel
 * @param {import("../spec/channel.js").Type} options.dataType
 * @param {import("../spec/scale.js").Scale} options.horizontalPixelScale
 * @param {import("../spec/scale.js").Scale} options.verticalPixelScale
 * @param {LegendConfig} options.legend
 * @param {SymbolLegendStyle} options.symbolStyle
 * @returns {import("../spec/view.js").UnitSpec}
 */
function createStrokeSymbolLayer({
    channel,
    dataType,
    horizontalPixelScale,
    verticalPixelScale,
    legend,
    symbolStyle,
}) {
    const styleEncoding =
        /** @type {Partial<import("../spec/channel.js").Encoding>} */ (
            symbolStyle.encoding ?? {}
        );
    const color =
        createBaseColorEncoding(legend.symbolStrokeColor) ??
        styleEncoding.color ??
        styleEncoding.stroke ??
        styleEncoding.fill ??
        createBaseColorEncoding(legend.symbolBaseStrokeColor);

    return {
        name: "symbols",
        mark: {
            type: "rule",
            clip: false,
            cullByVisibleRange: false,
            opacity: symbolStyle.mark?.opacity,
        },
        encoding: {
            x: {
                field: "symbolX",
                type: "quantitative",
                scale: horizontalPixelScale,
                buildIndex: false,
            },
            x2: {
                field: "symbolX2",
                type: "quantitative",
                scale: horizontalPixelScale,
            },
            y: {
                field: "labelY2",
                type: "quantitative",
                scale: verticalPixelScale,
            },
            y2: {
                field: "labelY2",
                type: "quantitative",
                scale: verticalPixelScale,
            },
            [channel]: {
                field: "value",
                type: dataType,
                domainInert: true,
            },
            ...(color ? { color } : {}),
            ...(styleEncoding.opacity
                ? { opacity: styleEncoding.opacity }
                : {}),
        },
    };
}

/**
 * @param {object} options
 * @param {LegendEntry[]} [options.entries]
 * @param {import("./legend/legendBinding.js").LegendBinding} [options.binding]
 * @param {import("../spec/channel.js").ChannelWithScale} options.channel
 * @param {Partial<Record<import("../spec/channel.js").ChannelWithScale, string>>} [options.symbolChannels]
 * @param {SymbolLegendStyle} [options.symbolStyle]
 * @param {"point" | "stroke"} [options.symbolGeometry]
 * @param {LegendConfig} options.legend
 * @param {string} [options.format]
 * @param {import("../spec/channel.js").Type} options.dataType
 * @param {import("../types/viewContext.js").default} options.context
 * @returns {LegendRootSpec}
 */
export function createSymbolLegendSpec({
    entries,
    binding,
    channel,
    symbolChannels = {},
    symbolStyle = {},
    symbolGeometry = "point",
    legend,
    format,
    dataType,
    context,
}) {
    const strokeSymbol = symbolGeometry == "stroke";
    const labelAlign = legend.labelAlign ?? "left";
    const labelBaseline = legend.labelBaseline ?? "middle";
    const labelFontSize = legend.labelFontSize ?? 10;
    const scaledSymbolChannels = new Set([
        channel,
        ...Object.keys(symbolChannels),
    ]);
    const filled = symbolStyle.mark?.filled ?? channel == "fill";
    const styledScaleChannels = new Set(scaledSymbolChannels);
    if (styledScaleChannels.has("color")) {
        styledScaleChannels.add(filled ? "fill" : "stroke");
    }

    // Legend overrides replace inherited constants and reactive expressions.
    // The channel explained by the legend always retains its scale encoding.
    const symbolEncoding = { ...symbolStyle.encoding };
    for (const [channel, value] of /** @type {const} */ ([
        ["opacity", legend.symbolOpacity],
        ["fill", legend.symbolFillColor],
        ["stroke", legend.symbolStrokeColor],
        ["size", legend.symbolSize],
        ["shape", legend.symbolType],
        ["strokeWidth", legend.symbolStrokeWidth],
    ])) {
        if (value !== undefined && !styledScaleChannels.has(channel)) {
            symbolEncoding[channel] = /** @type {any} */ (
                channel == "fill" || channel == "stroke"
                    ? createBaseColorEncoding(
                          /** @type {string | import("../spec/parameter.js").ExprRef} */ (
                              value
                          )
                      )
                    : { value }
            );
        }
    }
    if (
        legend.symbolFillColor !== undefined &&
        !styledScaleChannels.has("fill") &&
        !styledScaleChannels.has("fillOpacity")
    ) {
        // Explicit fill colors also work for otherwise unfilled symbols.
        symbolEncoding.fillOpacity ??= scaledSymbolChannels.has("opacity")
            ? {
                  field: "value",
                  type: dataType,
                  resolutionChannel: "opacity",
                  domainInert: true,
              }
            : (symbolEncoding.opacity ?? {
                  value:
                      symbolStyle.mark?.fillOpacity ??
                      symbolStyle.mark?.opacity ??
                      1,
              });
    }
    symbolStyle = { ...symbolStyle, encoding: symbolEncoding };
    const isBaseColorChannelScaled = (
        /** @type {import("../spec/channel.js").ChannelWithScale} */ channel
    ) => scaledSymbolChannels.has(channel) || scaledSymbolChannels.has("color");
    const baseSymbolEncoding = Object.fromEntries(
        /** @type {const} */ ([
            ["fill", createBaseColorEncoding(legend.symbolBaseFillColor)],
            ["stroke", createBaseColorEncoding(legend.symbolBaseStrokeColor)],
        ])
            .filter(
                ([channel, encoding]) =>
                    !isBaseColorChannelScaled(channel) && encoding !== undefined
            )
            .map(([channel, encoding]) => [channel, encoding])
    );
    const horizontalPixelScale = {
        domain: [0, { expr: "width" }],
        zero: false,
        nice: false,
    };
    const verticalPixelScale = {
        domain: [0, { expr: "height" }],
        zero: false,
        nice: false,
    };

    /** @type {import("../spec/view.js").UnitSpec[]} */
    const layer = [
        strokeSymbol
            ? createStrokeSymbolLayer({
                  channel,
                  dataType,
                  horizontalPixelScale,
                  verticalPixelScale,
                  legend,
                  symbolStyle,
              })
            : {
                  name: "symbols",
                  mark: {
                      type: "point",
                      clip: false,
                      cullByVisibleRange: false,
                      filled: channel == "fill",
                      shape: legend.symbolType ?? "circle",
                      size: legend.symbolSize,
                      strokeWidth: legend.symbolStrokeWidth ?? 1.5,
                      ...symbolStyle.mark,
                  },
                  encoding: {
                      x: {
                          field: "entryX",
                          type: "quantitative",
                          scale: horizontalPixelScale,
                          buildIndex: false,
                      },
                      y: {
                          field: "labelY2",
                          type: "quantitative",
                          scale: verticalPixelScale,
                      },
                      [channel]: {
                          field: "value",
                          type: dataType,
                          domainInert: true,
                      },
                      ...baseSymbolEncoding,
                      ...symbolStyle.encoding,
                      ...Object.fromEntries(
                          Object.entries(symbolChannels).map(([channel]) => [
                              channel,
                              {
                                  field: "value",
                                  type: dataType,
                                  domainInert: true,
                              },
                          ])
                      ),
                  },
              },
    ];

    layer.push({
        name: "labels",
        mark: {
            type: "text",
            clip: false,
            cullByVisibleRange: false,
            align: labelAlign,
            baseline: labelBaseline,
            color: legend.labelColor,
            font: legend.labelFont,
            fontStyle: legend.labelFontStyle,
            fontWeight: legend.labelFontWeight,
            size: labelFontSize,
        },
        encoding: {
            x: {
                field: "labelX",
                type: "quantitative",
                scale: horizontalPixelScale,
                buildIndex: false,
            },
            y: {
                ...(labelBaseline === "middle"
                    ? { field: "labelY2" }
                    : {
                          expr:
                              labelBaseline === "top"
                                  ? "datum.labelSpan ? datum.entryY2 : datum.labelY2"
                                  : "datum.labelSpan ? datum.entryY2 - datum.entryHeight : datum.labelY2",
                      }),
                type: "quantitative",
                scale: verticalPixelScale,
            },
            text: { field: "label" },
        },
    });

    if (binding) {
        layer.push({
            name: "entries",
            mark: {
                type: "rect",
                tooltip: false,
                cursor: "pointer",
                clip: false,
                fillOpacity: 0,
                strokeWidth: 0,
                cullByVisibleRange: false,
            },
            encoding: {
                x: {
                    field: "symbolX",
                    type: "quantitative",
                    scale: horizontalPixelScale,
                    buildIndex: false,
                },
                x2: {
                    expr: "datum.symbolX + datum.entryWidth",
                    type: "quantitative",
                    scale: horizontalPixelScale,
                },
                y: {
                    field: "entryY2",
                    type: "quantitative",
                    scale: verticalPixelScale,
                },
                y2: {
                    expr: "datum.entryY2 - datum.entryHeight",
                    type: "quantitative",
                    scale: verticalPixelScale,
                },
            },
        });
    }

    return createLegendRootSpec(
        legend,
        {
            name: "legendBody",
            height: { grow: 1 },
            view: LEGEND_VIEW_BACKGROUND,
            resolve: {
                scale: { x: "excluded", y: "excluded" },
            },
            data: entries
                ? { values: entries }
                : {
                      lazy: {
                          type: "legendEntries",
                          channel,
                          dataType,
                          format,
                          values: legend.values,
                          sizeMode: strokeSymbol ? "strokeWidth" : "area",
                      },
                  },
            transform: [
                {
                    type: "truncateText",
                    field: "label",
                    limit: legend.labelLimit,
                    fontSize: labelFontSize,
                    font: legend.labelFont,
                    fontStyle: legend.labelFontStyle,
                    fontWeight: legend.labelFontWeight,
                },
                {
                    type: "measureText",
                    field: "label",
                    as: LABEL_WIDTH_FIELD,
                    fontSize: labelFontSize,
                    font: legend.labelFont,
                    fontStyle: legend.labelFontStyle,
                    fontWeight: legend.labelFontWeight,
                },
                {
                    type: "packLegendLabels",
                    label: "label",
                    labelWidth: LABEL_WIDTH_FIELD,
                    columns: legend.columns,
                    symbolSize: strokeSymbol
                        ? legend.symbolSize
                        : channel == "size"
                          ? SYMBOL_SIZE_FIELD
                          : legend.symbolSize,
                    symbolStrokeWidth: strokeSymbol
                        ? SYMBOL_STROKE_WIDTH_FIELD
                        : legend.symbolStrokeWidth,
                    labelOffset: legend.labelOffset,
                    fontSize: labelFontSize,
                    rowPadding: legend.rowPadding,
                    columnPadding: legend.columnPadding,
                    symbolOffset: legend.symbolOffset,
                    yOffset: 0,
                    yExtent: { expr: "height" },
                    direction: legend.direction ?? "vertical",
                },
            ],
            layer,
        },
        context,
        [channel, ...Object.keys(symbolChannels)]
    );
}

/**
 * @param {object} options
 * @param {import("../spec/channel.js").ChannelWithScale} options.channel
 * @param {LegendConfig} options.legend
 * @param {import("./legend/legendBinding.js").LegendBinding} [options.binding]
 * @param {string} [options.format]
 * @param {boolean} options.logarithmic
 * @param {import("../types/viewContext.js").default} options.context
 * @returns {LegendRootSpec}
 */
export function createGradientLegendSpec({
    channel,
    legend,
    format,
    logarithmic,
    context,
    binding,
}) {
    const h = isHorizontalLegend(legend);
    const gradientThickness =
        legend.gradientThickness ?? DEFAULT_GRADIENT_THICKNESS;
    const gradientStrokeWidth =
        legend.gradientStrokeWidth ?? DEFAULT_GRADIENT_STROKE_WIDTH;
    const gradientBorderOutset = getGradientBorderOutset(legend);
    const hasGradientBorder = gradientBorderOutset > 0;
    const gradientLength =
        legend.gradientLength === undefined
            ? {
                  grow: 1,
                  minPx: MIN_GRADIENT_LEGEND_LENGTH + gradientBorderOutset,
              }
            : legend.gradientLength + gradientBorderOutset;
    const labelAlign = h ? "center" : (legend.labelAlign ?? "left");
    const labelBaseline = h ? "top" : (legend.labelBaseline ?? "middle");
    const labelFontSize = legend.labelFontSize ?? 10;
    const labelOffset = legend.labelOffset ?? 4;
    const qs = {
        domain: [0, { expr: h ? "height" : "width" }],
        zero: false,
        nice: false,
    };
    const ps = {
        domain: [0, 1],
        domainTransition: false,
        zero: false,
        nice: false,
    };
    const labelY = labelFontSize;
    const tickY = labelY + labelOffset;
    const tickY2 = tickY + DEFAULT_GRADIENT_TICK_SIZE;
    const gradientY = tickY2;
    const gradientY2 = gradientY + gradientThickness;
    const tickX = gradientThickness;
    const tickX2 = gradientThickness + DEFAULT_GRADIENT_TICK_SIZE;
    const labelX = tickX2 + labelOffset;
    // p is the gradient axis; q is the cross axis.
    const p = h ? "x" : "y";
    const length = h ? "width" : "height";
    const p2 = /** @type {"x2" | "y2"} */ (p + "2");
    const q = h ? "y" : "x";
    const q2 = /** @type {"x2" | "y2"} */ (q + "2");
    const bandStart = h ? gradientY : 0;
    const bandStop = h ? gradientY2 : gradientThickness;
    /**
     * @param {string | number} position
     * @param {import("../spec/scale.js").Scale} scale
     * @param {boolean} [disableIndex]
     * @returns {import("../spec/channel.js").PositionFieldDef | import("../spec/channel.js").PositionDatumDef}
     */
    const enc = (position, scale, disableIndex = false) => ({
        ...(typeof position === "string"
            ? { field: position }
            : { datum: position }),
        type: "quantitative",
        scale,
        ...(disableIndex ? { buildIndex: false } : {}),
    });
    /** @type {import("../spec/data.js").Data} */
    const tickData = {
        lazy: {
            type: "legendGradientTicks",
            channel,
            count:
                legend.tickCount ??
                (logarithmic && !legend.values
                    ? {
                          expr: `${length} > 0 ? ${adaptiveTickCountExpr(length)} : ${DEFAULT_GRADIENT_TICK_COUNT}`,
                      }
                    : undefined),
            format,
            values: legend.values,
        },
    };
    /** @type {(import("../spec/view.js").UnitSpec | import("../spec/view.js").LayerSpec)[]} */
    const bodyLayer = [
        {
            name: "gradientRamp",
            mark: {
                type: "rect",
                clip: false,
                opacity: legend.gradientOpacity,
                ...(binding
                    ? { cursor: h ? "text" : "vertical-text", tooltip: false }
                    : {}),
            },
            encoding: {
                [p]: enc(h ? "position0" : "position1", ps, p == "x"),
                [p2]: enc(h ? "position1" : "position0", ps),
                [q]: enc(bandStart, qs, q == "x"),
                [q2]: enc(bandStop, qs),
                [channel]: {
                    field: "value",
                    type: "quantitative",
                    domainInert: true,
                },
            },
        },
        {
            name: "gradientGuide",
            data: tickData,
            layer: [
                {
                    name: "gradientTicks",
                    mark: {
                        type: "rule",
                        clip: false,
                    },
                    encoding: {
                        [p]: enc("position", ps, p == "x"),
                        [p2]: enc("position", ps),
                        [q]: enc(h ? tickY : tickX, qs, q == "x"),
                        [q2]: enc(h ? tickY2 : tickX2, qs),
                    },
                },
                {
                    name: "gradientLabels",
                    transform: [
                        { type: "filter", expr: "datum.label" },
                        {
                            type: "truncateText",
                            field: "label",
                            limit: legend.labelLimit,
                            fontSize: labelFontSize,
                            font: legend.labelFont,
                            fontStyle: legend.labelFontStyle,
                            fontWeight: legend.labelFontWeight,
                        },
                        {
                            type: "measureText",
                            field: "label",
                            as: LABEL_WIDTH_FIELD,
                            fontSize: labelFontSize,
                            font: legend.labelFont,
                            fontStyle: legend.labelFontStyle,
                            fontWeight: legend.labelFontWeight,
                        },
                    ],
                    mark: {
                        type: "text",
                        clip: false,
                        align: labelAlign,
                        baseline: labelBaseline,
                        color: legend.labelColor,
                        font: legend.labelFont,
                        fontStyle: legend.labelFontStyle,
                        fontWeight: legend.labelFontWeight,
                        size: labelFontSize,
                    },
                    encoding: {
                        [p]: enc("position", ps, p == "x"),
                        [q]: enc(h ? labelY : labelX, qs, q == "x"),
                        text: { field: "label" },
                    },
                },
            ],
        },
    ];

    if (binding) {
        bodyLayer.push(
            /** @type {import("../spec/view.js").UnitSpec} */ ({
                ...gradientBrushLayers(binding),
                encoding: {
                    [p]: {
                        datum: {
                            expr: h ? "legendBrush.start" : "legendBrush.end",
                        },
                        type: "quantitative",
                        scale: ps,
                    },
                    [p2]: {
                        datum: {
                            expr: h ? "legendBrush.end" : "legendBrush.start",
                        },
                        type: "quantitative",
                        scale: ps,
                    },
                    [q]: enc(bandStart, qs),
                    [q2]: enc(bandStop, qs),
                },
            })
        );
    }

    if (hasGradientBorder) {
        bodyLayer.push({
            name: "gradientBorder",
            data: {
                values: [{}],
            },
            mark: {
                type: "rect",
                clip: false,
                fillOpacity: 0,
                stroke: legend.gradientStrokeColor,
                strokeWidth: gradientStrokeWidth,
            },
            encoding: {
                [p]: enc(0, ps, p == "x"),
                [p2]: enc(1, ps),
                [q]: enc(bandStart, qs, q == "x"),
                [q2]: enc(bandStop, qs),
            },
        });
    }

    const body = {
        name: "gradientBody",
        padding: gradientBorderOutset / 2,
        width: h ? gradientLength : undefined,
        height: h ? { grow: 1 } : gradientLength,
        view: LEGEND_VIEW_BACKGROUND,
        resolve: {
            scale: { x: "excluded", y: "excluded" },
        },
        data: {
            lazy: {
                type: "legendGradient",
                channel,
                count: DEFAULT_GRADIENT_SAMPLE_COUNT,
            },
        },
        layer: bodyLayer,
    };
    const feedback = {
        name: "gradientSelectionFeedback",
        height: 20,
        data: { values: [{}] },
        transform: [
            { type: "formula", expr: "legendBrush.label", as: "label" },
            {
                type: "truncateText",
                field: "label",
                limit: { expr: "width" },
                fontSize: labelFontSize,
                font: legend.labelFont,
                fontStyle: legend.labelFontStyle,
                fontWeight: legend.labelFontWeight,
            },
        ],
        mark: {
            type: "text",
            align: "left",
            baseline: "middle",
            size: labelFontSize,
            color: legend.labelColor,
            font: legend.labelFont,
            fontStyle: legend.labelFontStyle,
            fontWeight: legend.labelFontWeight,
        },
        encoding: {
            x: { value: 0 },
            y: { value: 0.5 },
            text: { field: "label" },
        },
    };
    return createLegendRootSpec(
        legend,
        /** @type {import("../spec/view.js").ViewSpec} */ (
            binding && legend.selectionLabel !== false
                ? {
                      vconcat: [body, feedback],
                      spacing: 0,
                      resolve: { scale: { [channel]: "forced" } },
                  }
                : body
        ),
        context,
        [channel]
    );
}

export class LegendRegionView extends ContainerView {
    /** @type {LegendView[]} */
    #legendViews = [];

    #stackSpacing;

    #wrap;

    /** @type {number[][] | undefined} */
    #lines;

    /** @type {LegendView[]} Legends used by the cached wrap indices. */
    #lineViews = [];

    /** @type {import("../spec/legend.js").LegendRegionAnchor} */
    #anchor;

    /** @type {import("../spec/legend.js").LegendDirection} */
    #direction;

    /**
     * @param {import("../spec/legend.js").LegendOrient} orient
     * @param {import("../spec/legend.js").LegendRegionAnchor} anchor
     * @param {import("../spec/legend.js").LegendDirection} direction
     * @param {boolean} wrap
     * @param {number} stackSpacing
     * @param {import("../types/viewContext.js").default} context
     * @param {import("./containerView.js").default} layoutParent
     * @param {import("./view.js").default} dataParent
     */
    constructor(
        orient,
        anchor,
        direction,
        wrap,
        stackSpacing,
        context,
        layoutParent,
        dataParent
    ) {
        super(
            { layer: [] },
            context,
            layoutParent,
            dataParent,
            "legend_region_" + orient
        );

        this.needsAxes = { x: false, y: false };
        this.orient = orient;
        this.#anchor = anchor;
        this.#direction = direction;
        this.#wrap = wrap;
        this.#stackSpacing = stackSpacing;

        markViewAsNonAddressable(this, { skipSubtree: true });
        markViewAsChrome(this, { skipSubtree: true });
    }

    /**
     * @param {LegendView} legendView
     */
    addLegendView(legendView) {
        legendView.layoutParent = this;
        this.#legendViews.push(legendView);
    }

    /**
     * @returns {LegendView[]}
     */
    #getVisibleLegendViews() {
        const visible = this.#legendViews.filter((legendView) =>
            legendView.isActive()
        );
        // Visibility may change before the next layout pass. Old wrap indices
        // belong to the previous list and cannot size or arrange this one.
        if (
            this.#lineViews.length !== visible.length ||
            visible.some((view, index) => view !== this.#lineViews[index])
        ) {
            this.#lines = undefined;
        }
        return visible;
    }

    /**
     * Resolves wrap lines against the allocated plot size.
     *
     * @param {number} width
     * @param {number} height
     * @returns {boolean} Whether the line assignment changed
     */
    prepareLayoutSize(width, height) {
        if (!this.#wrap) {
            return false;
        }

        const legendViews = this.#getVisibleLegendViews();
        const horizontal = this.#direction == "horizontal";
        const mainSizes = legendViews.map((legendView) => {
            const size = legendView.getSize();
            return horizontal ? size.width : size.height;
        });
        const lines = wrapFlexItems(mainSizes, horizontal ? width : height, {
            spacing: this.#stackSpacing,
        });
        const changed = !sameLines(this.#lines, lines);
        this.#lines = lines;
        this.#lineViews = legendViews;
        if (changed) refreshMeasurements();
        return changed;
    }

    /**
     * @returns {ArrayIterator<LegendView>}
     */
    [Symbol.iterator]() {
        return this.#legendViews.values();
    }

    isActive() {
        return this.#legendViews.some((view) => view.isActive());
    }

    getSize() {
        // Reactive legend disable is separate from configured view visibility.
        const legendViews = this.#getVisibleLegendViews();

        if (!legendViews.length) {
            const empty = { px: 0, grow: 0 };
            return new FlexDimensions(empty, empty);
        }

        const horizontal = this.#direction == "horizontal";
        const sizes = legendViews.map((view) => view.getSize());
        const main = sizes.map((size) =>
            horizontal ? size.width : size.height
        );
        const cross = sizes.map((size) =>
            horizontal ? size.height : size.width
        );
        // Negative gaps change the base size while the content keeps its bounds.
        /** @param {import("./layout/flexLayout.js").SizeDef[]} sizes */
        const sumWithSpacing = (sizes) =>
            sumSizeDefs([
                ...sizes,
                { px: (sizes.length - 1) * this.#stackSpacing },
            ]);
        const wrapped = this.#wrap && this.#lines && this.#lines.length > 1;
        const mainSize = wrapped ? { grow: 1, minPx: 0 } : sumWithSpacing(main);
        const crossSize = wrapped
            ? sumWithSpacing(
                  this.#lines.map((line) =>
                      getLargestSize(line.map((index) => cross[index]))
                  )
              )
            : getLargestSize(cross);

        return horizontal
            ? new FlexDimensions(mainSize, crossSize)
            : new FlexDimensions(crossSize, mainSize);
    }

    getPerpendicularSize() {
        return this.orient === "top" || this.orient === "bottom"
            ? this.getHeight()
            : this.getWidth();
    }

    getWidth() {
        return getSizeDefMinPx(this.getSize().width);
    }

    getHeight() {
        return getSizeDefMinPx(this.getSize().height);
    }

    getOffset() {
        return Math.max(
            0,
            ...this.#getVisibleLegendViews().map((legendView) =>
                legendView.getOffset()
            )
        );
    }

    getAnchor() {
        return this.#anchor;
    }

    getParallelSize() {
        const legendViews = this.#getVisibleLegendViews();
        if (!legendViews.length) {
            return 0;
        }

        if (this.#wrap && this.#lines && this.#lines.length > 1) {
            return undefined;
        }

        const size = this.getSize();
        const parallelSize =
            this.orient == "top" || this.orient == "bottom"
                ? size.width
                : size.height;
        // Undefined asks legendLayout to stretch the region to the available
        // viewport size. Fixed stacks return a numeric natural extent.
        if (getSizeDefMaxPx(parallelSize) === undefined) {
            return undefined;
        }

        return getSizeDefMinPx(parallelSize);
    }

    isPickingSupported() {
        return this.#legendViews.some((legend) => legend.isPickingSupported());
    }

    /**
     * @param {import("./renderingContext/viewRenderingContext.js").default} context
     * @param {import("./layout/rectangle.js").default} coords
     * @param {import("../types/rendering.js").RenderingOptions} [options]
     */
    arrange(context, coords, options = {}) {
        super.arrange(context, coords, options);

        if (!this.isConfiguredVisible()) {
            return;
        }

        context.pushView(this, coords);
        const legendViews = this.#getVisibleLegendViews();
        const horizontal = this.#direction == "horizontal";
        const sizes = legendViews.map((legendView) => legendView.getSize());
        const mainSizes = sizes.map((size) =>
            horizontal ? size.width : size.height
        );
        const crossSizes = sizes.map((size) =>
            horizontal ? size.height : size.width
        );
        const lines = this.#lines ?? [legendViews.map((_, index) => index)];
        const lineCrossSizes = lines.map((line) =>
            getLargestSize(line.map((index) => crossSizes[index]))
        );
        const lineLocSizes = mapToPixelCoords(
            lineCrossSizes,
            horizontal ? coords.height : coords.width,
            { spacing: this.#stackSpacing }
        );

        for (const [lineIndex, line] of lines.entries()) {
            const lineSizes = line.map((index) => mainSizes[index]);
            const availableMainSize = horizontal ? coords.width : coords.height;
            const fixed = lineSizes.every(
                (size) => getSizeDefMaxPx(size) !== undefined
            );
            const lineMainSize = fixed
                ? getMinimumSize(lineSizes, { spacing: this.#stackSpacing })
                : availableMainSize;
            const anchorOffset =
                getLegendAnchorFactor(this.#anchor) *
                Math.max(0, availableMainSize - lineMainSize);
            const itemLocSizes = mapToPixelCoords(lineSizes, lineMainSize, {
                spacing: this.#stackSpacing,
                offset: anchorOffset,
                devicePixelRatio: context.getDevicePixelRatio(),
            });
            const lineLocSize = lineLocSizes[lineIndex];

            for (const [itemIndex, legendIndex] of line.entries()) {
                const legendView = legendViews[legendIndex];
                const itemLocSize = itemLocSizes[itemIndex];
                const itemCrossSize = getSizeDefMinPx(crossSizes[legendIndex]);
                const crossOffset =
                    legendView.legendProps.title != null &&
                    getTitleOrient(legendView.legendProps) == "top"
                        ? 0
                        : Math.max(0, (lineLocSize.size - itemCrossSize) / 2);
                const cross = lineLocSize.location + crossOffset;
                const legendCoords = horizontal
                    ? coords.translate(itemLocSize.location, cross).modify({
                          width: itemLocSize.size,
                          height: itemCrossSize,
                      })
                    : coords.translate(cross, itemLocSize.location).modify({
                          width: itemCrossSize,
                          height: itemLocSize.size,
                      });
                legendView.arrange(context, legendCoords, options);
            }
        }
        context.popView(this);
    }

    /**
     * @param {import("../utils/interaction.js").default} event
     */
    propagateInteraction(event) {
        event.target = this;
        propagateInteraction(this, event, () => {
            // A refreshed region can contain new legends that have not been placed yet.
            const legend = this.#getVisibleLegendViews().find((view) =>
                view.coords?.containsPoint(event.point.x, event.point.y)
            );
            legend?.propagateInteraction(event);
        });
    }
}

/**
 * @param {number[][] | undefined} a
 * @param {number[][]} b
 */
function sameLines(a, b) {
    return (
        a?.length == b.length &&
        a.every(
            (line, index) =>
                line.length == b[index].length &&
                line.every((item, itemIndex) => item == b[index][itemIndex])
        )
    );
}

/** @extends {ContainerView<LegendRootSpec>} */
export default class LegendView extends ContainerView {
    /** @type {import("./legend/legendBinding.js").LegendBinding | undefined} */
    #binding;

    /** @type {string | undefined} */
    #format;

    #effectiveExtent;

    /** @type {import("./view.js").default | undefined} */
    #child;

    /** @type {UnitView[]} */
    #backgroundViews = [];

    /** @type {"symbol" | "gradient"} */
    #type;

    /** @type {() => boolean} */
    #activePredicate = () => true;

    /** @type {MeasuredLabels | undefined} */
    #measuredLabels;

    #stackedParallelSize = 0;

    /** @type {UnitView[]} */
    #labelViews = [];

    /** @type {Set<import("../data/dataReadout.js").DataReadout>} */
    #observedReadouts = new Set();

    #measurementScheduled = false;

    /**
     * @param {object} props
     * @param {LegendEntry[]} [props.entries]
     * @param {import("./legend/legendBinding.js").LegendBinding} [props.binding]
     * @param {import("../spec/channel.js").ChannelWithScale} props.channel
     * @param {Partial<Record<import("../spec/channel.js").ChannelWithScale, string>>} [props.symbolChannels]
     * @param {SymbolLegendStyle} [props.symbolStyle]
     * @param {"point" | "stroke"} [props.symbolGeometry]
     * @param {"symbol" | "gradient"} [props.type]
     * @param {LegendConfig} props.legend
     * @param {string} [props.format]
     * @param {import("../spec/channel.js").Type} props.dataType
     * @param {import("../types/viewContext.js").default} context
     * @param {import("./containerView.js").default} layoutParent
     * @param {import("./view.js").default} dataParent
     * @param {import("./view.js").ViewOptions} [options]
     */
    constructor(
        {
            entries,
            binding,
            channel,
            symbolChannels,
            symbolStyle,
            symbolGeometry,
            type,
            legend,
            format,
            dataType,
        },
        context,
        layoutParent,
        dataParent,
        options
    ) {
        const spec =
            type == "gradient"
                ? createGradientLegendSpec({
                      binding,
                      channel,
                      legend,
                      format,
                      logarithmic: isLogarithmic(
                          dataParent
                              .getScaleResolution(channel)
                              ?.getResolvedScaleType()
                      ),
                      context,
                  })
                : createSymbolLegendSpec({
                      entries,
                      binding,
                      channel,
                      symbolChannels,
                      symbolStyle,
                      symbolGeometry,
                      legend,
                      format,
                      dataType,
                      context,
                  });

        super(
            spec,
            context,
            layoutParent,
            dataParent,
            "legend_" + (legend.orient ?? "right"),
            options
        );

        this.needsAxes = { x: false, y: false };
        this.#binding = binding;
        this.#format = format;
        this.legendProps = legend;
        this.#type = type ?? "symbol";
        this.#effectiveExtent = getMinimumLegendExtent(
            this.#type,
            this.legendProps
        );

        markViewAsNonAddressable(this, { skipSubtree: true });
        markViewAsChrome(this, { skipSubtree: true });
    }

    async initializeChildren() {
        const childSpec = { ...this.spec };
        delete childSpec.name;

        const background = getConfiguredViewBackground(
            this.getConfigScopes(),
            createLegendViewBackground(this.legendProps)
        );
        for (const [name, spec] of Object.entries({
            background: createBackground(background),
            backgroundStroke: createBackgroundStroke(background),
        })) {
            if (spec) {
                this.#backgroundViews.push(
                    new UnitView(spec, this.context, this, this, name)
                );
            }
        }

        this.#child = await this.context.createOrImportView(
            childSpec,
            this,
            this,
            this.getNextAutoName("legend"),
            undefined,
            {
                // Generated legend internals use `width`/`height` expressions
                // for pixel-aware helper transforms and scales. Force local
                // layout params so authored specs that intentionally overload
                // these names, such as SampleView's sample-facet `height`, do
                // not leak into packLegendLabels or gradient scales. This should
                // become unnecessary once unit coordinate space has been
                // migrated to pixel space.
                layoutSizeParams: "force",
            }
        );

        markViewAsNonAddressable(this.#child, { skipSubtree: true });
        markViewAsChrome(this.#child, { skipSubtree: true });

        if (this.#binding) {
            (this.#type === "gradient" ? bindGradientLegend : bindLegend)(
                this,
                this.#binding,
                this.getDescendants().filter(
                    (view) => view instanceof UnitView
                ),
                this.#format
            );
        }

        this.#labelViews = [];
        for (const view of this.getDescendants()) {
            if (
                view instanceof UnitView &&
                (view.name === "labels" || view.name === "gradientLabels")
            ) {
                this.#labelViews.push(view);
            }
        }

        if (this.#labelViews.length > 0) {
            this.registerDisposer(
                this._addBroadcastHandler("subtreeDataReady", () =>
                    this.#ensureLabelObservers()
                )
            );
        }

        this.#stackedParallelSize = this.getStackedParallelSize();
    }

    /**
     * @returns {IterableIterator<import("./view.js").default>}
     */
    *[Symbol.iterator]() {
        yield* this.#backgroundViews;
        if (this.#child) {
            yield this.#child;
        }
    }

    getSize() {
        if (!this.isActive()) {
            return new FlexDimensions({ px: 0, grow: 0 }, { px: 0, grow: 0 });
        }

        const contentHorizontal = isHorizontalLegend(this.legendProps);
        const perpendicularSize = { px: this.getPerpendicularSize() };
        const parallelSize = this.#hasFlexibleParallelSize()
            ? this.#getFlexibleStackedParallelSize()
            : { px: this.getStackedParallelSize() };

        return (
            contentHorizontal
                ? new FlexDimensions(parallelSize, perpendicularSize)
                : new FlexDimensions(perpendicularSize, parallelSize)
        ).addPadding(this.getPadding());
    }

    /**
     * @returns {import("./layout/flexLayout.js").SizeDef}
     */
    #getFlexibleStackedParallelSize() {
        if (!this.#child) {
            return { grow: 1, minPx: MIN_GRADIENT_LEGEND_LENGTH };
        }

        // The generated content includes the title and gradient body minimum.
        // This view adds its own padding to the resulting size.
        const childSize = this.#child.getSize();
        return isHorizontalLegend(this.legendProps)
            ? childSize.width
            : childSize.height;
    }

    #hasFlexibleParallelSize() {
        // An adaptive ramp can fill the region only when its axis is parallel
        // to the region. Otherwise it would make the chrome thickness flexible.
        return (
            this.#hasAdaptiveGradientLength() &&
            isHorizontalLegend(this.legendProps) ==
                hasHorizontalRegionAxis(this.legendProps)
        );
    }

    #hasAdaptiveGradientLength() {
        return (
            this.#type == "gradient" &&
            this.legendProps.gradientLength === undefined
        );
    }

    getPerpendicularSize() {
        return this.#binding?.select.type === "interval" &&
            this.legendProps.selectionLabel !== false
            ? isHorizontalLegend(this.legendProps)
                ? this.#effectiveExtent + 20
                : Math.max(110, this.#effectiveExtent)
            : this.#effectiveExtent;
    }

    getOffset() {
        return this.legendProps.offset ?? 0;
    }

    /**
     * @param {() => boolean} predicate
     */
    setActivePredicate(predicate) {
        this.#activePredicate = predicate;
    }

    /*
     * Keep active visibility separate from configured visibility. View data
     * initialization uses isConfiguredVisible(), so reactive legend.disable
     * must not make the legend subtree look unconfigured. Otherwise a legend
     * that starts hidden would not initialize its marks and could not reappear.
     */
    isActive() {
        return super.isConfiguredVisible() && this.#activePredicate();
    }

    getStackedParallelSize() {
        const measuredLabels =
            this.#measuredLabels ?? getMeasuredLabels(this.#labelViews);

        return (
            getStackedLegendParallelSize(
                this.legendProps,
                this.#type,
                measuredLabels,
                this.context
            ) +
            (this.#binding?.select.type === "interval" &&
            this.legendProps.selectionLabel !== false &&
            !isHorizontalLegend(this.legendProps)
                ? 20
                : 0)
        );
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

    #ensureLabelObservers() {
        for (const labelsView of this.#labelViews) {
            const readout = labelsView.getDataReadout();
            if (!readout || this.#observedReadouts.has(readout)) {
                continue;
            }

            this.#observedReadouts.add(readout);
            this.registerDisposer(
                readout.observe(() => this.#scheduleAutoExtentMeasurement())
            );

            if (readout.completed) {
                this.#scheduleAutoExtentMeasurement();
            }
        }
    }

    #updateAutoExtent() {
        const measuredLabels = getMeasuredLabels(this.#labelViews);
        if (measuredLabels === undefined) {
            return;
        }

        const previousStackedParallelSize = this.#stackedParallelSize;
        this.#measuredLabels = measuredLabels;

        const nextExtent = getLegendExtent(
            this.legendProps,
            this.#type,
            measuredLabels,
            this.context
        );
        const willGrow =
            nextExtent >= this.#effectiveExtent + AUTO_EXTENT_GROW_THRESHOLD_PX;
        const nextStackedParallelSize = this.getStackedParallelSize();
        const willResizeStack =
            Math.abs(nextStackedParallelSize - previousStackedParallelSize) >=
            AUTO_EXTENT_GROW_THRESHOLD_PX;

        if (!willGrow && !willResizeStack) {
            return;
        }

        if (willGrow) {
            this.#effectiveExtent = nextExtent;
        }
        this.#stackedParallelSize = nextStackedParallelSize;
        refreshMeasurements();
        this.context.requestLayoutReflow();
    }

    /**
     * Defers legend data updates that only serve layout packing. Scale-backed
     * legend marks keep using the live scale while callers run smooth layout
     * transitions.
     *
     * TODO: Prefer optimizing layout and render batching to support partial
     * updates, so transition callers do not need to suppress legend dataflow.
     *
     * @returns {() => void}
     */
    suspendLayoutDataUpdates() {
        /** @type {Set<{suspendRangeUpdates: () => () => void}>} */
        const dataSources = new Set();
        for (const descendant of this.getDescendants()) {
            const dataSource = descendant.getDataSource();
            if (dataSource && "suspendRangeUpdates" in dataSource) {
                dataSources.add(
                    /** @type {{suspendRangeUpdates: () => () => void}} */ (
                        dataSource
                    )
                );
            }
        }

        const releases = Array.from(dataSources).map((dataSource) =>
            dataSource.suspendRangeUpdates()
        );

        return () => {
            for (const release of releases) {
                release();
            }
        };
    }

    isPickingSupported() {
        return !!this.#binding;
    }

    /** Legend chrome is owned and painted here rather than by a parent grid. */
    getParentGridChromePolicy() {
        return { axes: false, background: false };
    }

    /**
     * @param {import("./renderingContext/viewRenderingContext.js").default} context
     * @param {import("./layout/rectangle.js").default} coords
     * @param {import("../types/rendering.js").RenderingOptions} [options]
     */
    arrange(context, coords, options = {}) {
        super.arrange(context, coords, options);

        if (!this.isActive()) {
            return;
        }

        context.pushView(this, coords);
        for (const background of this.#backgroundViews) {
            background.arrange(context, coords, options);
        }
        this.#child?.arrange(
            context,
            coords.shrink(this.getPadding()),
            options
        );
        context.popView(this);
    }

    /**
     * @param {import("../utils/interaction.js").default} event
     */
    propagateInteraction(event) {
        propagateInteraction(this, event, () =>
            this.#child?.propagateInteraction(event)
        );
    }
}

/**
 * @typedef {object} MeasuredLabels
 * @prop {number} maxWidth
 * @prop {number} maxX
 * @prop {number} maxY
 * @prop {number} bottom
 * @prop {number} extra
 */

/**
 * @param {UnitView[]} labelViews
 * @returns {MeasuredLabels | undefined}
 */
function getMeasuredLabels(labelViews) {
    let maxWidth = 0;
    let maxX = 0;
    let maxY = 0;
    let bottom = 0,
        extra = 0;
    let completed = false;

    for (const labelsView of labelViews) {
        const readout = labelsView.getDataReadout();
        if (!readout?.completed) {
            return undefined;
        }

        completed = true;
        readout.visitData((datum) => {
            maxWidth = Math.max(
                maxWidth,
                Number(datum[LABEL_WIDTH_FIELD]) || 0
            );
            maxX = Math.max(
                maxX,
                (Number(datum.labelX) || 0) +
                    (Number(datum[LABEL_WIDTH_FIELD]) || 0)
            );
            extra = Math.max(extra, labelSpan(datum.label, 1));
            if (datum.entryHeight !== undefined)
                bottom = Math.max(
                    bottom,
                    Number(datum.entryY) + Number(datum.entryHeight)
                );
            maxY = Math.max(maxY, Number(datum.labelY) || 0);
        });
    }

    return completed
        ? {
              maxWidth: Math.ceil(maxWidth),
              maxX: Math.ceil(maxX),
              maxY: Math.ceil(maxY),
              bottom,
              extra,
          }
        : undefined;
}

/**
 * @param {LegendConfig} legend
 * @param {"symbol" | "gradient"} type
 * @param {MeasuredLabels} measuredLabels
 * @param {import("../types/viewContext.js").default} context
 */
function getLegendExtent(legend, type, measuredLabels, context) {
    const horizontal = isHorizontalLegend(legend);
    const sideTitle = isSideTitle(legend);
    const minimum = getMinimumLegendExtent(type, legend);
    const labelOffset = legend.labelOffset ?? 4;
    const bodyExtent = horizontal
        ? type == "gradient"
            ? minimum + measuredLabels.extra * (legend.labelFontSize ?? 10)
            : packedHeight(measuredLabels, legend)
        : type == "gradient"
          ? (legend.gradientThickness ?? DEFAULT_GRADIENT_THICKNESS) +
            getGradientBorderOutset(legend) +
            DEFAULT_GRADIENT_TICK_SIZE +
            labelOffset +
            measuredLabels.maxWidth
          : measuredLabels.maxX ||
            Math.sqrt(legend.symbolSize ?? 100) +
                (legend.symbolStrokeWidth ?? 1.5) +
                labelOffset +
                measuredLabels.maxWidth;
    const titleExtent = legend.title
        ? horizontal
            ? getTitleHeight(legend) +
              (sideTitle ? 0 : (legend.titlePadding ?? 5))
            : getTitleWidth(legend, context) +
              (sideTitle ? (legend.titlePadding ?? 5) : 0)
        : 0;
    const combined =
        horizontal !== sideTitle
            ? bodyExtent + titleExtent
            : Math.max(bodyExtent, titleExtent);

    return Math.ceil(
        horizontal
            ? Math.max(minimum, combined)
            : Math.max(minimum, combined, titleExtent)
    );
}

/**
 * @param {"symbol" | "gradient"} type
 * @param {LegendConfig} legend
 */
function getMinimumLegendExtent(type, legend) {
    return type == "gradient" && isHorizontalLegend(legend)
        ? (legend.labelFontSize ?? 10) +
              (legend.labelOffset ?? 4) +
              DEFAULT_GRADIENT_TICK_SIZE +
              (legend.gradientThickness ?? DEFAULT_GRADIENT_THICKNESS) +
              getGradientBorderOutset(legend) +
              2
        : 0;
}

/**
 * @param {LegendConfig} legend
 * @param {"symbol" | "gradient"} type
 * @param {MeasuredLabels | undefined} measuredLabels
 * @param {import("../types/viewContext.js").default} context
 */
function getStackedLegendParallelSize(legend, type, measuredLabels, context) {
    const sideTitle = isSideTitle(legend);
    const horizontal = isHorizontalLegend(legend);
    const adjacent = horizontal === sideTitle;
    const titleExtent = legend.title
        ? (horizontal
              ? getTitleWidth(legend, context)
              : getTitleHeight(legend)) +
          (adjacent ? (legend.titlePadding ?? 5) : 0)
        : 0;
    const combine = (/** @type {number} */ bodyExtent) =>
        adjacent
            ? Math.ceil(titleExtent + bodyExtent)
            : Math.ceil(Math.max(titleExtent, bodyExtent));

    if (type == "gradient") {
        return combine(
            (legend.gradientLength ?? DEFAULT_GRADIENT_LEGEND_LENGTH) +
                getGradientBorderOutset(legend)
        );
    } else if (measuredLabels) {
        const bodyExtent = horizontal
            ? measuredLabels.maxX
            : packedHeight(measuredLabels, legend);

        return combine(bodyExtent);
    } else {
        return combine(
            Math.sqrt(legend.symbolSize ?? 100) +
                (legend.symbolStrokeWidth ?? 1.5)
        );
    }
}

/**
 * @param {LegendConfig} legend
 * @param {import("../types/viewContext.js").default} context
 */
function getTitleWidth(legend, context) {
    if (!legend.title) {
        return 0;
    }

    const measurement = requestFont(context.textMetrics, {
        font: legend.titleFont,
        fontStyle: legend.titleFontStyle,
        fontWeight: legend.titleFontWeight,
    });
    const fontSize = legend.titleFontSize ?? 11;
    const text = truncateText(
        legend.title,
        legend.titleLimit,
        (text, size) => measurement.measureWidth(text, size),
        fontSize,
        "..."
    );

    return measureText(measurement, text, fontSize).width;
}

/** @param {LegendConfig} legend */
function getTitleHeight(legend) {
    const size = legend.titleFontSize ?? 11;
    return size + labelSpan(legend.title, size);
}

/** Preserve existing single-line allocation even for oversized symbols.
 * @param {MeasuredLabels} labels @param {LegendConfig} legend */
function packedHeight(labels, legend) {
    return labels.extra
        ? labels.bottom
        : labels.maxY + (legend.labelFontSize ?? 10) / 2;
}

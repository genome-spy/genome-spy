import {
    truncateText,
    DEFAULT_ELLIPSIS,
} from "../data/columnar/kernels/truncateText.js";
import { refreshMeasurements } from "./layout/measure.js";
import ContainerView from "./containerView.js";
import UnitView from "./unitView.js";
import { isString } from "vega-util";
import { isExprRef } from "../paramRuntime/exprRef.js";
import {
    getProjectedTextExtent,
    measureText,
    requestFont,
} from "../fonts/textMetrics.js";
import Padding from "./layout/padding.js";
import { markViewAsChrome, markViewAsNonAddressable } from "./viewSelectors.js";
import {
    getConfiguredStyleConfig,
    getConfiguredTitleConfig,
} from "../config/titleConfig.js";

/** @type {Record<import("../spec/title.js").TitleAnchor, number>} */
const ANCHORS = {
    start: 0,
    middle: 0.5,
    end: 1,
};

/** @type {Record<import("../spec/title.js").TitleAnchor, import("../spec/font.js").Align>} */
const ANCHOR_TO_ALIGN = {
    start: "left",
    middle: "center",
    end: "right",
};

const DEFAULT_TITLE_STYLE = "group-title";
const DEFAULT_SUBTITLE_STYLE = "group-subtitle";

/**
 * @param {import("../spec/config.js").StyleConfig} styleConfig
 * @returns {Partial<import("../spec/title.js").Title>}
 */
function subtitleStyleToTitleConfig(styleConfig) {
    return pickDefined({
        subtitleColor: styleConfig.color,
        subtitleFont: styleConfig.font,
        subtitleFontSize: styleConfig.fontSize,
        subtitleFontStyle: styleConfig.fontStyle,
        subtitleFontWeight: styleConfig.fontWeight,
    });
}

/**
 * @param {import("../spec/config.js").TitleConfig} titleConfig
 * @returns {Partial<import("../spec/title.js").Title>}
 */
function pickSubtitleTitleConfig(titleConfig) {
    return pickDefined({
        subtitleColor: titleConfig.subtitleColor,
        subtitleFont: titleConfig.subtitleFont,
        subtitleFontSize: titleConfig.subtitleFontSize,
        subtitleFontStyle: titleConfig.subtitleFontStyle,
        subtitleFontWeight: titleConfig.subtitleFontWeight,
        subtitlePadding: titleConfig.subtitlePadding,
    });
}

/**
 * @param {Partial<import("../spec/title.js").Title>} config
 */
function pickDefined(config) {
    return Object.fromEntries(
        Object.entries(config).filter(([, value]) => value !== undefined)
    );
}

/**
 * @param {import("../spec/title.js").Title} spec
 */
export function getTitleOrientMetadata(spec) {
    /** @type {Partial<import("../spec/title.js").Title>} */
    let orientConfig = {};
    let xy = { x: 0, y: 0 };

    const anchorPos = ANCHORS[spec.anchor ?? "middle"];

    switch (spec.orient) {
        case "top":
            xy = { x: anchorPos, y: 1 };
            orientConfig = { baseline: "alphabetic", angle: 0 };
            break;
        case "right":
            xy = { x: 1, y: 1 - anchorPos };
            orientConfig = { baseline: "alphabetic", angle: 90 };
            break;
        case "bottom":
            xy = { x: anchorPos, y: 0 };
            orientConfig = { baseline: "top", angle: 0 };
            break;
        case "left":
            xy = { x: 0, y: anchorPos };
            orientConfig = { baseline: "alphabetic", angle: -90 };
            break;
        default:
    }

    return { orientConfig, xy };
}

/**
 * @param {string | import("../spec/title.js").Title} title
 * @param {import("../spec/config.js").GenomeSpyConfig[]} [configScopes]
 * @param {Partial<import("../spec/title.js").Title>} [defaults]
 * @returns {import("../spec/title.js").Title}
 */
export function resolveTitleSpec(title, configScopes = [], defaults = {}) {
    if (!title) {
        return;
    }

    /** @type {import("../spec/title.js").Title} */
    const titleSpec = isString(title) ? { text: title } : title;

    if (!titleSpec.text) {
        return;
    }

    const titleConfig = getConfiguredTitleConfig(configScopes);
    const styleConfig = /** @type {import("../spec/config.js").TitleConfig} */ (
        getConfiguredStyleConfig(
            configScopes,
            titleSpec.style ?? DEFAULT_TITLE_STYLE
        )
    );
    const subtitleStyleConfig = subtitleStyleToTitleConfig(
        getConfiguredStyleConfig(configScopes, DEFAULT_SUBTITLE_STYLE)
    );

    /** @type {import("../spec/title.js").Title} */
    const preliminarySpec = {
        ...titleConfig,
        ...defaults,
        ...styleConfig,
        ...subtitleStyleConfig,
        ...pickSubtitleTitleConfig(titleConfig),
        ...titleSpec,
    };

    if (preliminarySpec.orient == "none") {
        return;
    }

    if (preliminarySpec.frame === "margin") {
        const { angle, offset, reserve, orient, limit } = preliminarySpec;
        if (angle || offset < 0 || reserve === false || limit < 0) {
            throw new Error(
                "Margin titles require zero rotation, reserved space and nonnegative offset and limit."
            );
        }
        return {
            ...preliminarySpec,
            angle: 0,
            align:
                preliminarySpec.align ??
                (orient === "left" || orient === "right"
                    ? orient
                    : ANCHOR_TO_ALIGN[preliminarySpec.anchor ?? "middle"]),
        };
    }

    const { orientConfig } = getTitleOrientMetadata(preliminarySpec);

    return {
        ...titleConfig,
        ...orientConfig,
        ...defaults,
        ...styleConfig,
        ...subtitleStyleConfig,
        ...pickSubtitleTitleConfig(titleConfig),
        ...titleSpec,
    };
}

/**
 * @param {import("../spec/title.js").Title} spec
 * @param {{ textMetrics: import("../fonts/textMetrics.js").TextMetricsProvider }} context
 * @returns {{ xOffset: number, yOffset: number }}
 */
export function getTitleOffsets(spec, context) {
    const subtitleSpacing = spec.subtitle
        ? getSubtitleTextPerpendicularExtent(spec, context) +
          (spec.subtitlePadding ?? 0)
        : 0;
    const distance =
        spec.offset +
        (isTitleOutsideSubtitle(spec.orient) ? subtitleSpacing : 0);

    return getOrientOffset(spec.orient, distance);
}

/**
 * @param {import("../spec/title.js").Title} spec
 * @param {{ textMetrics: import("../fonts/textMetrics.js").TextMetricsProvider }} context
 * @returns {{ xOffset: number, yOffset: number }}
 */
function getSubtitleOffsets(spec, context) {
    const spacing =
        getTitleTextPerpendicularExtent(spec, context) +
        (spec.subtitlePadding ?? 0);
    const distance =
        spec.offset + (isTitleOutsideSubtitle(spec.orient) ? 0 : spacing);

    return getOrientOffset(spec.orient, distance);
}

/**
 * @param {import("../spec/title.js").TitleOrient} orient
 */
function isTitleOutsideSubtitle(orient) {
    switch (orient) {
        case "top":
        case "left":
            return true;
        case "right":
        case "bottom":
            return false;
        default:
            return false;
    }
}

/**
 * @param {import("../spec/title.js").TitleOrient} orient
 * @param {number} distance
 * @returns {{ xOffset: number, yOffset: number }}
 */
function getOrientOffset(orient, distance) {
    const offsets = { xOffset: 0, yOffset: 0 };
    switch (orient) {
        case "top":
            offsets.yOffset = -distance;
            break;
        case "right":
            offsets.xOffset = distance;
            break;
        case "bottom":
            offsets.yOffset = distance;
            break;
        case "left":
            offsets.xOffset = -distance;
            break;
        default:
    }
    return offsets;
}

/**
 * @param {import("../spec/title.js").Title | undefined} spec
 * @param {{ textMetrics: import("../fonts/textMetrics.js").TextMetricsProvider }} context
 */
function requestTitleFont(spec, context) {
    return requestFont(context.textMetrics, spec ?? {});
}

/**
 * @param {import("../spec/title.js").Title} spec
 * @param {{ textMetrics: import("../fonts/textMetrics.js").TextMetricsProvider }} context
 */
function requestSubtitleFont(spec, context) {
    return requestFont(context.textMetrics, getSubtitleFontConfig(spec));
}

/**
 * Requests title fonts so asynchronous font loading is registered before
 * layout uses title metrics.
 *
 * @param {import("../spec/title.js").Title} spec
 * @param {{ textMetrics: import("../fonts/textMetrics.js").TextMetricsProvider }} context
 */
function requestTitleFonts(spec, context) {
    requestTitleFont(spec, context);
    if (spec.subtitle) {
        requestSubtitleFont(spec, context);
    }
}

/**
 * @param {import("../spec/title.js").Title} spec
 * @param {{ textMetrics: import("../fonts/textMetrics.js").TextMetricsProvider }} context
 * @param {number} [extentFraction] Use half the extent for text centered on both local axes.
 * @returns {Padding}
 */
export function getTitleOverhang(spec, context, extentFraction = 1) {
    if (
        !spec ||
        spec.reserve === false ||
        spec.orient == "none" ||
        spec.offset < 0
    ) {
        return Padding.zero();
    }

    const extent = getTitlePerpendicularExtent(spec, context);
    const reserved = Math.ceil(
        extent * extentFraction + Math.max(spec.offset ?? 0, 0)
    );

    switch (spec.orient) {
        case "top":
            return new Padding(reserved, 0, 0, 0);
        case "right":
            return new Padding(0, reserved, 0, 0);
        case "bottom":
            return new Padding(0, 0, reserved, 0);
        case "left":
            return new Padding(0, 0, 0, reserved);
        default:
            return Padding.zero();
    }
}

/**
 * @param {import("../spec/title.js").Title} spec
 * @param {{ textMetrics: import("../fonts/textMetrics.js").TextMetricsProvider }} context
 */
function getTitlePerpendicularExtent(spec, context) {
    const titleExtent = getTitleTextPerpendicularExtent(spec, context);
    if (!spec.subtitle) {
        return titleExtent;
    }

    const subtitleExtent = getSubtitleTextPerpendicularExtent(spec, context);

    return titleExtent + (spec.subtitlePadding ?? 0) + subtitleExtent;
}

/**
 * @param {import("../spec/title.js").Title} spec
 * @param {{ textMetrics: import("../fonts/textMetrics.js").TextMetricsProvider }} context
 */
function getTitleTextPerpendicularExtent(spec, context) {
    const measurement = requestTitleFont(spec, context);
    const fontSize = getFontSize(spec.fontSize, 12);

    return getTextPerpendicularExtent(spec, spec.text, measurement, fontSize);
}

/**
 * @param {import("../spec/title.js").Title} spec
 * @param {{ textMetrics: import("../fonts/textMetrics.js").TextMetricsProvider }} context
 */
function getSubtitleTextPerpendicularExtent(spec, context) {
    const measurement = requestSubtitleFont(spec, context);
    const fontSize = getFontSize(spec.subtitleFontSize, 11);

    return getTextPerpendicularExtent(
        spec,
        spec.subtitle,
        measurement,
        fontSize
    );
}

/**
 * @param {number | import("../spec/parameter.js").ExprRef | undefined} fontSize
 * @param {number} fallback
 */
function getFontSize(fontSize, fallback) {
    return isExprRef(fontSize) ? fallback : (fontSize ?? fallback);
}

/**
 * @param {import("../spec/title.js").Title} spec
 * @param {string | import("../spec/parameter.js").ExprRef} text
 * @param {import("../fonts/textMetrics.js").FontMeasurement} measurement
 * @param {number} fontSize
 */
function getTextPerpendicularExtent(spec, text, measurement, fontSize) {
    const angle = isExprRef(spec.angle) ? 0 : (spec.angle ?? 0);
    const direction =
        spec.orient == "top" || spec.orient == "bottom"
            ? "vertical"
            : "horizontal";

    return getProjectedTextExtent(
        measureTextValue(text, measurement, fontSize),
        angle,
        direction
    );
}

/**
 * @param {import("../spec/title.js").Title} spec
 * @returns {import("../fonts/textMetrics.js").FontConfig}
 */
function getSubtitleFontConfig(spec) {
    return {
        font: spec.subtitleFont,
        fontStyle: spec.subtitleFontStyle,
        fontWeight: spec.subtitleFontWeight,
    };
}

/**
 * @param {string | import("../spec/parameter.js").ExprRef} text
 * @param {import("../fonts/textMetrics.js").FontMeasurement} measurement
 * @param {number} fontSize
 */
function measureTextValue(text, measurement, fontSize) {
    const value = typeof text == "string" ? text : String(text.expr);
    return measureText(measurement, value, fontSize);
}

/**
 * @param {import("../spec/title.js").Title} spec
 * @param {{ x: number, y: number }} xy
 * @param {{ xOffset: number, yOffset: number }} offsets
 * @param {boolean} subtitle
 * @returns {import("../spec/mark.js").TextProps}
 */
export function createTitleTextMark(spec, xy, offsets, subtitle) {
    return {
        type: "text",
        tooltip: null,
        clip: false,

        ...xy,
        ...offsets,

        text: subtitle ? spec.subtitle : spec.text,

        align: spec.align ?? ANCHOR_TO_ALIGN[spec.anchor ?? "middle"],
        angle: spec.angle,
        baseline: spec.baseline,
        dx: spec.dx,
        dy: spec.dy,
        color: subtitle ? spec.subtitleColor : spec.color,
        font: subtitle ? spec.subtitleFont : spec.font,
        size: subtitle ? spec.subtitleFontSize : spec.fontSize,
        fontStyle: subtitle ? spec.subtitleFontStyle : spec.fontStyle,
        fontWeight: subtitle ? spec.subtitleFontWeight : spec.fontWeight,
    };
}

/**
 * @param {import("../spec/title.js").Title} titleSpec
 * @param {{ textMetrics: import("../fonts/textMetrics.js").TextMetricsProvider }} context
 * @returns {import("../spec/view.js").UnitSpec[]}
 */
function createTitleUnitSpecs(titleSpec, context) {
    const { xy } = getTitleOrientMetadata(titleSpec);
    if (titleSpec.frame === "margin") {
        const { align, baseline } = titleSpec;
        const position = {
            x: align === "left" ? 0 : align === "right" ? 1 : 0.5,
            y: baseline === "top" ? 1 : baseline === "middle" ? 0.5 : 0,
        };
        return (titleSpec.subtitle ? ["title", "subtitle"] : ["title"]).map(
            (name) => {
                const mark = createTitleTextMark(
                    titleSpec,
                    position,
                    { xOffset: 0, yOffset: 0 },
                    name === "subtitle"
                );
                delete mark.text;
                return {
                    name,
                    data: { values: [{ label: "" }] },
                    mark,
                    encoding: { text: { field: "label" } },
                };
            }
        );
    }
    const specs = [
        {
            name: "title",
            data: { values: [{}] },
            mark: createTitleTextMark(
                titleSpec,
                xy,
                getTitleOffsets(titleSpec, context),
                false
            ),
        },
    ];

    if (titleSpec.subtitle) {
        specs.push({
            name: "subtitle",
            data: { values: [{}] },
            mark: createTitleTextMark(
                titleSpec,
                xy,
                getSubtitleOffsets(titleSpec, context),
                true
            ),
        });
    }

    return specs;
}

/**
 * Resolves a title frame from plot and guide bounds, preserving the plot's
 * parallel anchor range when a reserved title uses the group frame.
 *
 * @param {import("./layout/rectangle.js").default} viewportCoords
 * @param {import("./layout/rectangle.js").default} guideCoords
 * @param {import("../spec/title.js").Title} titleSpec
 * @param {import("./layout/rectangle.js").default} [outer]
 */
export function getTitleCoords(viewportCoords, guideCoords, titleSpec, outer) {
    if (titleSpec.frame === "margin") {
        const gap = titleSpec.offset ?? 0;
        // Use relative offsets to preserve the live scroll translation.
        const { orient } = titleSpec;
        if (orient === "left" || orient === "right") {
            const x = orient === "left" ? outer.x : guideCoords.x2 + gap;
            const end = orient === "left" ? guideCoords.x - gap : outer.x2;
            return viewportCoords
                .translate(x - viewportCoords.x, 0)
                .modify({ width: Math.max(0, end - x) });
        }
        const y = orient === "top" ? outer.y : guideCoords.y2 + gap;
        const end = orient === "top" ? guideCoords.y - gap : outer.y2;
        return viewportCoords
            .translate(0, y - viewportCoords.y)
            .modify({ height: Math.max(0, end - y) });
    }
    const frame = titleSpec.frame ?? "group";
    if (titleSpec.reserve === false) {
        return frame == "bounds" ? guideCoords : viewportCoords;
    } else if (frame == "bounds") {
        return guideCoords;
    }

    switch (titleSpec.orient) {
        case "top":
        case "bottom":
            return viewportCoords.withVerticalSpan(guideCoords);
        case "left":
        case "right":
            return guideCoords.withVerticalSpan(viewportCoords);
        default:
            return viewportCoords;
    }
}

/**
 * Generated chrome view for view titles.
 *
 * @extends {ContainerView<import("../spec/view.js").LayerSpec>}
 */
export default class TitleView extends ContainerView {
    /** @type {UnitView[]} */
    #children;

    /** @type {import("../spec/title.js").Title} */
    titleSpec;

    /**
     * @param {string | import("../spec/title.js").Title} title
     * @param {import("../spec/config.js").GenomeSpyConfig[]} configScopes
     * @param {import("../types/viewContext.js").default} context
     * @param {ContainerView} layoutParent
     * @param {import("./view.js").default} dataParent
     * @param {string} name
     * @param {import("./view.js").ViewOptions} [options]
     * @returns {TitleView | undefined}
     */
    static create(
        title,
        configScopes,
        context,
        layoutParent,
        dataParent,
        name,
        options
    ) {
        const titleSpec = resolveTitleSpec(title, configScopes);
        return titleSpec
            ? new TitleView(
                  titleSpec,
                  context,
                  layoutParent,
                  dataParent,
                  name,
                  options
              )
            : undefined;
    }

    /**
     * @param {import("../spec/title.js").Title} titleSpec
     * @param {import("../types/viewContext.js").default} context
     * @param {ContainerView} layoutParent
     * @param {import("./view.js").default} dataParent
     * @param {string} name
     * @param {import("./view.js").ViewOptions} [options]
     */
    constructor(titleSpec, context, layoutParent, dataParent, name, options) {
        requestTitleFonts(titleSpec, context);

        const childSpecs = createTitleUnitSpecs(titleSpec, context);
        const spec = /** @type {import("../spec/view.js").LayerSpec} */ ({
            layer: [],
        });
        // Layout expressions refer to the labeled plot, never the text box.
        const margin = titleSpec.frame === "margin";
        if (margin) options = { ...options, layoutSizeParams: "inherit" };
        super(spec, context, layoutParent, dataParent, name, options);
        this.titleSpec = titleSpec;
        if (margin) {
            for (const value of [
                titleSpec.text,
                titleSpec.subtitle,
                titleSpec.fontSize,
                titleSpec.subtitleFontSize,
            ]) {
                if (isExprRef(value)) {
                    this.paramRuntime.watchExpression(value, () => {
                        refreshMeasurements();
                        context.requestLayoutReflow();
                    });
                }
            }
        }
        markViewAsNonAddressable(this, { skipSubtree: true });
        markViewAsChrome(this, { skipSubtree: true });

        this.#children = childSpecs.map(
            (unitSpec, index) =>
                new UnitView(
                    unitSpec,
                    context,
                    this,
                    dataParent,
                    name + "-" + (unitSpec.name ?? index),
                    margin ? { layoutSizeParams: "inherit" } : undefined
                )
        );
    }

    /**
     * @returns {IterableIterator<UnitView>}
     */
    *[Symbol.iterator]() {
        yield* this.#children;
    }

    /** @param {number} [width] */
    #measureBlock(width = Infinity) {
        const spec = this.titleSpec;
        const limit = Math.min(spec.limit ?? Infinity, width);
        const lines = this.#children.map((child, i) => {
            const font = i
                ? requestSubtitleFont(spec, this.context)
                : requestTitleFont(spec, this.context);
            const size = i ? spec.subtitleFontSize : spec.fontSize;
            const source = i ? spec.subtitle : spec.text;
            const pixels = isExprRef(size)
                ? +this.paramRuntime.evaluateAndGet(size)
                : (size ?? (i ? 11 : 12));
            const value = isExprRef(source)
                ? this.paramRuntime.evaluateAndGet(source)
                : source;
            const label = truncateText(
                String(value ?? ""),
                limit,
                font.measureWidth.bind(font),
                pixels,
                DEFAULT_ELLIPSIS
            );
            return { child, label, ...measureText(font, label, pixels) };
        });
        return {
            lines,
            width: Math.max(...lines.map((line) => line.width)),
            height:
                lines[0].height +
                (lines[1] ? lines[1].height + (spec.subtitlePadding ?? 0) : 0),
        };
    }

    getOverhang() {
        if (this.titleSpec.frame === "margin") {
            const { orient, offset } = this.titleSpec;
            const block = this.#measureBlock();
            const size =
                orient === "left" || orient === "right"
                    ? block.width
                    : block.height;
            return Padding.createFromRecord({
                [orient]: Math.ceil(size + (offset ?? 0)),
            });
        }
        return getTitleOverhang(this.titleSpec, this.context);
    }

    /**
     * @param {import("./renderingContext/viewRenderingContext.js").default} context
     * @param {import("./layout/rectangle.js").default} coords
     * @param {import("../types/rendering.js").RenderingOptions} [options]
     */
    arrange(context, coords, options = {}) {
        if (!this.isConfiguredVisible()) {
            return;
        }
        if (this.titleSpec.frame === "margin") {
            const { orient, anchor, subtitlePadding } = this.titleSpec;
            const block = this.#measureBlock(coords.width);
            const [heading, subtitle] = block.lines;
            if (subtitle && block.height > coords.height) {
                subtitle.label = "";
                block.height = heading.height;
                block.width = heading.width;
            }
            if (heading.height > coords.height) {
                heading.label = "";
                block.width = block.height = 0;
            }
            const pos = ANCHORS[anchor ?? "middle"];
            const x = orient === "left" ? 0 : orient === "right" ? 1 : pos;
            const y =
                orient === "top"
                    ? 0
                    : orient === "bottom"
                      ? 1
                      : orient === "left"
                        ? 1 - pos
                        : pos;
            const bounds = coords
                .translate(
                    x * (coords.width - block.width),
                    y * (coords.height - block.height)
                )
                .modify({ width: block.width, height: block.height });
            super.arrange(context, bounds, options);
            context.pushView(this, bounds);
            let top = 0;
            for (const { child, label, height } of block.lines) {
                const source =
                    /** @type {import("../data/sources/inlineSource.js").default} */ (
                        child.getDataSource()
                    );
                source?.updateDynamicData(label ? [{ label }] : []);
                child.arrange(
                    context,
                    bounds.translate(0, top).modify({ height }),
                    options
                );
                top += height + (subtitlePadding ?? 0);
            }
            context.popView(this);
            return;
        }
        super.arrange(context, coords, options);

        context.pushView(this, coords);
        for (const child of this.#children) {
            child.arrange(context, coords, options);
        }
        context.popView(this);
    }
}

import { truncateText } from "../fonts/truncateText.js";
import { requestReflow } from "./layout/measure.js";
import ContainerView from "./containerView.js";
import UnitView from "./unitView.js";
import { isString } from "vega-util";
import { activateExprRefProps, isExprRef } from "../paramRuntime/exprRef.js";
import {
    LINE_ADVANCE,
    labelSpan,
    firstLineOffset,
    getProjectedTextExtent,
    measureText,
} from "../fonts/textMetrics.js";
import Padding from "./layout/padding.js";
import { markViewAsChrome, markViewAsNonAddressable } from "./viewSelectors.js";
import {
    getConfiguredStyleConfig,
    getConfiguredTitleConfig,
} from "../config/titleConfig.js";

/** @typedef {import("../spec/title.js").Title} Title */
/** @typedef {{ textMetrics: import("../fonts/textMetrics.js").TextMetricsProvider }} FontContext */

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
 * @returns {Partial<Title>}
 */
function subtitleStyleToTitleConfig(styleConfig) {
    return pickDefined({
        subtitleColor: styleConfig.color,
        subtitleFont: styleConfig.font,
        subtitleFontSize: styleConfig.fontSize,
        subtitleLineHeight: styleConfig.lineHeight,
        subtitleFontStyle: styleConfig.fontStyle,
        subtitleFontWeight: styleConfig.fontWeight,
    });
}

/**
 * @param {import("../spec/config.js").TitleConfig} titleConfig
 * @returns {Partial<Title>}
 */
function pickSubtitleTitleConfig(titleConfig) {
    return pickDefined({
        subtitleColor: titleConfig.subtitleColor,
        subtitleFont: titleConfig.subtitleFont,
        subtitleFontSize: titleConfig.subtitleFontSize,
        subtitleLineHeight: titleConfig.subtitleLineHeight,
        subtitleFontStyle: titleConfig.subtitleFontStyle,
        subtitleFontWeight: titleConfig.subtitleFontWeight,
        subtitlePadding: titleConfig.subtitlePadding,
    });
}

/**
 * @param {Partial<Title>} config
 */
function pickDefined(config) {
    return Object.fromEntries(
        Object.entries(config).filter(([, value]) => value !== undefined)
    );
}

/**
 * @param {Title} spec
 */
export function getTitleAnchor(spec) {
    const pos = ANCHORS[spec.anchor ?? "middle"];
    switch (spec.orient) {
        case "top":
            return { x: pos, y: 1 };
        case "right":
            return { x: 1, y: 1 - pos };
        case "bottom":
            return { x: pos, y: 0 };
        case "left":
            return { x: 0, y: pos };
        default:
            return { x: 0, y: 0 };
    }
}

/**
 * @param {string | Title} title
 * @param {import("../spec/config.js").GenomeSpyConfig[]} [configScopes]
 * @param {Partial<Title>} [defaults]
 * @returns {Title}
 */
export function resolveTitleSpec(title, configScopes = [], defaults = {}) {
    if (!title) {
        return;
    }

    /** @type {Title} */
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

    const overrides = {
        ...defaults,
        ...styleConfig,
        ...subtitleStyleConfig,
        ...pickSubtitleTitleConfig(titleConfig),
        ...titleSpec,
    };
    const resolved = { ...titleConfig, ...overrides };

    if (resolved.orient == "none") {
        return;
    }

    if (resolved.frame === "margin") {
        const { angle, offset, reserve, orient, limit } = resolved;
        if (angle || offset < 0 || reserve === false || limit < 0) {
            throw new Error(
                "Margin titles require zero rotation, reserved space and nonnegative offset and limit."
            );
        }
        resolved.angle = 0;
        resolved.align ??=
            orient === "left" || orient === "right"
                ? orient
                : ANCHOR_TO_ALIGN[resolved.anchor ?? "middle"];
        return resolved;
    }

    const { orient } = resolved;
    if (!orient) return resolved;
    return {
        ...titleConfig,
        angle: orient === "left" ? -90 : orient === "right" ? 90 : 0,
        baseline: orient === "bottom" ? "top" : "alphabetic",
        ...overrides,
    };
}

/** @param {Title} spec */
function isSideTitle(spec) {
    return spec.orient === "left" || spec.orient === "right";
}

/**
 * @param {Title} spec
 * @param {boolean} subtitle
 */
function blockStyle(spec, subtitle) {
    return {
        text: subtitle ? spec.subtitle : spec.text,
        size: subtitle ? spec.subtitleFontSize : spec.fontSize,
        lineHeight:
            (subtitle ? spec.subtitleLineHeight : spec.lineHeight) ??
            LINE_ADVANCE,
        color: subtitle ? spec.subtitleColor : spec.color,
        font: subtitle ? spec.subtitleFont : spec.font,
        fontStyle: subtitle ? spec.subtitleFontStyle : spec.fontStyle,
        fontWeight: subtitle ? spec.subtitleFontWeight : spec.fontWeight,
    };
}

/**
 * Measure the full block, fitting individual margin lines to the available width.
 * @param {Title} spec
 * @param {FontContext} context
 * @param {boolean} subtitle
 * @param {number} [width]
 */
function measureBlock(spec, context, subtitle, width = Infinity) {
    const style = blockStyle(spec, subtitle);
    const font = context.textMetrics.requestFont(style);
    const size = isExprRef(style.size) ? undefined : style.size;
    const pixels = size ?? (subtitle ? 11 : 12);
    const text = isExprRef(style.text)
        ? style.text.expr
        : String(style.text ?? "");
    const limit = Math.min(spec.limit ?? Infinity, width);
    const label =
        spec.frame === "margin" && Number.isFinite(limit)
            ? truncateText(text, limit, font.measureWidth.bind(font), pixels)
            : text;
    const lineHeight = isExprRef(style.lineHeight)
        ? undefined
        : style.lineHeight;
    return { label, ...measureText(font, label, pixels, lineHeight) };
}

/**
 * @param {Title} spec
 * @param {FontContext} context
 * @param {boolean} subtitle
 */
function blockExtent(spec, context, subtitle) {
    return getProjectedTextExtent(
        measureBlock(spec, context, subtitle),
        isExprRef(spec.angle) ? 0 : (spec.angle ?? 0),
        isSideTitle(spec) ? "horizontal" : "vertical"
    );
}

/** @template {Title} T @param {import("./view.js").default} view @param {T} spec */
export function activateTitleLayout(view, spec) {
    // Paint stays reactive on the marks without invalidating layout.
    const { color, subtitleColor, ...layout } = spec;
    return Object.assign(
        activateExprRefProps(
            view.paramRuntime,
            layout,
            () => requestReflow(view),
            (dispose) => view.registerDisposer(dispose)
        ),
        { color, subtitleColor }
    );
}

/** Project the extra lines that would otherwise grow into the plot.
 * @param {Title} spec @param {boolean} subtitle */
function inwardSpan(spec, subtitle) {
    if (spec.reserve === false || spec.offset < 0) return 0;
    const { text, size, lineHeight } = blockStyle(spec, subtitle);
    const span = labelSpan(
        text,
        Number(size),
        isExprRef(lineHeight) ? undefined : lineHeight
    );
    if (!span) return 0;
    const angle = (Number(spec.angle ?? 0) * Math.PI) / 180;
    const direction = isSideTitle(spec) ? -Math.sin(angle) : Math.cos(angle);
    const inward =
        spec.orient === "top" || spec.orient === "left"
            ? direction
            : -direction;
    const first = firstLineOffset(spec.baseline, span);
    return Math.max(first * inward, (first + span) * inward);
}

/**
 * Only the outer line needs to clear the other line and the gap between them.
 * @param {Title} spec
 * @param {FontContext} context
 * @param {boolean} [subtitle]
 */
export function getTitleOffsets(spec, context, subtitle = false) {
    const { orient } = spec;
    if (!orient || orient === "none") return { xOffset: 0, yOffset: 0 };
    const before = orient === "top" || orient === "left";
    let distance = spec.offset + inwardSpan(spec, subtitle);
    if (spec.subtitle && before !== subtitle) {
        distance +=
            blockExtent(spec, context, !subtitle) + (spec.subtitlePadding ?? 0);
    }
    const offset = before ? -distance : distance;
    return isSideTitle(spec)
        ? { xOffset: offset, yOffset: 0 }
        : { xOffset: 0, yOffset: offset };
}

/**
 * @param {Title} spec
 * @param {FontContext} context
 * @param {number} [extentFraction] Use half the extent for centered facet headers.
 */
export function getTitleOverhang(spec, context, extentFraction = 1) {
    if (
        !spec ||
        !spec.orient ||
        spec.reserve === false ||
        spec.orient === "none" ||
        spec.offset < 0
    ) {
        return Padding.zero();
    }
    let extent = blockExtent(spec, context, false);
    if (spec.subtitle) {
        const second = blockExtent(spec, context, true);
        // Side margins stack vertically, so both lines share the same width.
        extent =
            spec.frame === "margin" && isSideTitle(spec)
                ? Math.max(extent, second)
                : extent + (spec.subtitlePadding ?? 0) + second;
    }
    return Padding.createFromRecord({
        [spec.orient]: Math.ceil(
            extent * extentFraction +
                (spec.offset ?? 0) +
                (extentFraction < 1 ? inwardSpan(spec, false) : 0)
        ),
    });
}

/**
 * @param {Title} spec
 * @param {{ x: number, y: number }} xy
 * @param {boolean} subtitle
 * @returns {import("../spec/mark.js").TextProps}
 */
export function createTitleTextMark(spec, xy, subtitle) {
    return {
        type: "text",
        tooltip: null,
        clip: false,

        ...xy,

        ...blockStyle(spec, subtitle),
        align: spec.align ?? ANCHOR_TO_ALIGN[spec.anchor ?? "middle"],
        angle: spec.angle,
        baseline: spec.baseline,
        dx: spec.dx,
        dy: spec.dy,
    };
}

/**
 * @param {Title} spec
 * @returns {import("../spec/view.js").UnitSpec[]}
 */
function createTitleUnitSpecs(spec) {
    const { align, baseline } = spec;
    const margin = spec.frame === "margin";
    const xy = margin
        ? {
              x: align === "left" ? 0 : align === "right" ? 1 : 0.5,
              y: baseline === "top" ? 1 : baseline === "middle" ? 0.5 : 0,
          }
        : getTitleAnchor(spec);

    const names = spec.subtitle ? ["title", "subtitle"] : ["title"];
    return names.map((name) => {
        const subtitle = name === "subtitle";
        const mark = createTitleTextMark(spec, xy, subtitle);
        if (!margin) return { name, data: { values: [{}] }, mark };

        // Publish the fitted string only after the plot width is known.
        delete mark.text;
        return {
            name,
            data: { values: [{ label: "" }] },
            mark,
            encoding: { text: { field: "label" } },
        };
    });
}

/**
 * Resolves a title frame from plot and guide bounds, preserving the plot's
 * parallel anchor range when a reserved title uses the group frame.
 *
 * @param {import("./layout/rectangle.js").default} viewportCoords
 * @param {import("./layout/rectangle.js").default} guideCoords
 * @param {Title} titleSpec
 * @param {import("./layout/rectangle.js").default} [outer]
 */
export function getTitleCoords(viewportCoords, guideCoords, titleSpec, outer) {
    if (titleSpec.frame === "margin") {
        const gap = titleSpec.offset ?? 0;
        // Use relative offsets to preserve the live scroll translation.
        const { orient } = titleSpec;
        if (isSideTitle(titleSpec)) {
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
    if (titleSpec.frame === "bounds") return guideCoords;
    if (
        titleSpec.reserve === false ||
        !titleSpec.orient ||
        titleSpec.orient === "none"
    )
        return viewportCoords;
    return isSideTitle(titleSpec)
        ? guideCoords.withVerticalSpan(viewportCoords)
        : viewportCoords.withVerticalSpan(guideCoords);
}

/**
 * Generated chrome view for view titles.
 *
 * @extends {ContainerView<import("../spec/view.js").LayerSpec>}
 */
export default class TitleView extends ContainerView {
    /** @type {UnitView[]} */
    #children;

    /** @type {Title} */
    titleSpec;

    /**
     * @param {string | Title} title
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
     * @param {Title} titleSpec
     * @param {import("../types/viewContext.js").default} context
     * @param {ContainerView} layoutParent
     * @param {import("./view.js").default} dataParent
     * @param {string} name
     * @param {import("./view.js").ViewOptions} [options]
     */
    constructor(titleSpec, context, layoutParent, dataParent, name, options) {
        const childSpecs = createTitleUnitSpecs(titleSpec);
        const spec = /** @type {import("../spec/view.js").LayerSpec} */ ({
            layer: [],
        });
        // Layout expressions refer to the labeled plot, never the text box.
        super(spec, context, layoutParent, dataParent, name, {
            ...options,
            layoutSizeParams: "inherit",
        });
        this.titleSpec = titleSpec;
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
                    { layoutSizeParams: "inherit" }
                )
        );
    }

    /**
     * @returns {IterableIterator<UnitView>}
     */
    *[Symbol.iterator]() {
        yield* this.#children;
    }

    configurePostScaleParams() {
        super.configurePostScaleParams();
        this.titleSpec = activateTitleLayout(this, this.titleSpec);
    }

    getOverhang() {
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
        const spec = this.titleSpec;
        let lines;
        if (spec.frame === "margin") {
            let width = 0;
            let height = 0;
            lines = this.#children.map((_, i) => {
                if (i && (!height || !spec.subtitle)) return;
                const line = measureBlock(
                    spec,
                    this.context,
                    i === 1,
                    coords.width
                );
                const top = i ? height + (spec.subtitlePadding ?? 0) : 0;
                if (top + line.height > coords.height) return;
                width = Math.max(width, line.width);
                height = top + line.height;
                return { ...line, top };
            });
            const xy = getTitleAnchor(spec);
            coords = coords
                .translate(
                    xy.x * (coords.width - width),
                    (1 - xy.y) * (coords.height - height)
                )
                .modify({ width, height });
        }
        super.arrange(context, coords, options);
        context.pushView(this, coords);
        for (const [i, child] of this.#children.entries()) {
            let bounds;
            if (lines) {
                const line = lines[i];
                if (!line?.label) continue;
                const source =
                    /** @type {import("../data/sources/inlineSource.js").default} */ (
                        child.getDataSource()
                    );
                // Initial loading can replace data published by an earlier layout.
                if (source && child.getDataReadout().completed) {
                    const [current] = child.getDataReadout().getData();
                    if (current?.label !== line.label)
                        source.updateDynamicData([{ label: line.label }]);
                }
                bounds = coords
                    .translate(0, line.top)
                    .modify({ height: line.height });
            } else {
                const { xOffset, yOffset } = getTitleOffsets(
                    spec,
                    this.context,
                    i === 1
                );
                bounds = coords.translate(xOffset, yOffset);
            }
            child.arrange(context, bounds, options);
        }
        context.popView(this);
    }
}

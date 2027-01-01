import { truncateText } from "../fonts/truncateText.js";
import { requestReflow } from "./layout/measure.js";
import ContainerView from "./containerView.js";
import UnitView from "./unitView.js";
import { isString } from "vega-util";
import {
    activateExprRefProps,
    isExprRef,
    withoutExprRef,
} from "../paramRuntime/exprRef.js";
import {
    LINE_ADVANCE,
    labelSpan,
    firstLineOffset,
    getProjectedTextExtent,
    measureText,
    textLines,
} from "../fonts/textMetrics.js";
import Padding from "./layout/padding.js";
import { markViewAsChrome, markViewAsNonAddressable } from "./viewSelectors.js";
import {
    getConfiguredStyleConfig,
    getConfiguredTitle,
} from "../config/styleUtils.js";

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

const DEFAULT_SUBTITLE_STYLE = "group-subtitle";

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
    if (title == null) {
        return;
    }

    /** @type {Title} */
    const titleSpec = isString(title) ? { text: title } : title;

    const resolved = getConfiguredTitle(configScopes, titleSpec, defaults);
    if (
        (!hasText(resolved.text) && !hasText(resolved.subtitle)) ||
        resolved.orient == "none"
    ) {
        return;
    }

    if (hasText(resolved.subtitle)) {
        const style = getConfiguredStyleConfig(
            configScopes,
            DEFAULT_SUBTITLE_STYLE
        );
        resolved.subtitleColor ??= style.color;
        resolved.subtitleFont ??= style.font;
        resolved.subtitleFontSize ??= style.fontSize;
        resolved.subtitleLineHeight ??= style.lineHeight;
        resolved.subtitleFontStyle ??= style.fontStyle;
        resolved.subtitleFontWeight ??= style.fontWeight;
    }

    const angle = resolved.angle ?? 0;
    if (
        fitsTitleBlock(resolved) &&
        angle !== 0 &&
        angle !== -90 &&
        angle !== 90
    ) {
        throw new Error(
            "Fitted titles require a constant angle of 0, -90 or 90 degrees."
        );
    }

    if (resolved.frame === "margin") {
        const { offset, reserve, orient, limit } = resolved;
        if (offset < 0 || reserve === false || limit < 0) {
            throw new Error(
                "Margin titles require reserved space and nonnegative offset and limit."
            );
        }
        resolved.angle ??= 0;
        resolved.align ??=
            !resolved.angle && (orient === "left" || orient === "right")
                ? orient
                : ANCHOR_TO_ALIGN[resolved.anchor ?? "middle"];
        return resolved;
    }

    const { orient } = resolved;
    if (!orient) return resolved;
    return {
        angle: orient === "left" ? -90 : orient === "right" ? 90 : 0,
        baseline: orient === "bottom" ? "top" : "alphabetic",
        ...resolved,
    };
}

/**
 * Zero and false are valid labels from styles or expressions.
 * @param {unknown} text
 */
function hasText(text) {
    return text != null && text !== "";
}

/** @param {Title} spec */
function isSideTitle(spec) {
    return spec.orient === "left" || spec.orient === "right";
}

/** @param {Title} spec */
function fitsTitleBlock(spec) {
    return (
        spec.frame === "margin" ||
        !!spec.background ||
        spec.subtitleLayout === "inline"
    );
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
 * Fit individual lines before measuring the block.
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
    const source = isExprRef(style.text)
        ? style.text.expr
        : String(style.text ?? "");
    const text =
        spec.subtitleLayout === "inline"
            ? (textLines(source)?.join(" ") ?? source)
            : source;
    const label = Number.isFinite(width)
        ? truncateText(text, width, font.measureWidth.bind(font), pixels)
        : text;
    const lineHeight = isExprRef(style.lineHeight)
        ? undefined
        : style.lineHeight;
    return {
        label,
        truncated: label !== text,
        ...measureText(font, label, pixels, lineHeight),
    };
}

/**
 * Fit in reading order, then project the result onto the screen axes.
 * @param {Title} spec
 * @param {FontContext} context
 * @param {number} [widthAvailable]
 * @param {number} [heightAvailable]
 */
function fitBlock(
    spec,
    context,
    widthAvailable = Infinity,
    heightAvailable = Infinity
) {
    const inline = spec.subtitleLayout === "inline";
    const maxWidth = Math.min(
        spec.limit ?? Infinity,
        spec.angle ? heightAvailable : widthAvailable
    );
    const maxHeight = spec.angle ? widthAvailable : heightAvailable;
    let width = 0;
    let height = 0;
    let truncated = false;
    const lines = [spec.text, spec.subtitle].map((text, i) => {
        if (!hasText(text)) return;
        // Give a nonempty heading priority even when it cannot fit.
        if (i && hasText(spec.text) && !height) return;
        if (inline && truncated) return;

        const gap = height ? (spec.subtitlePadding ?? 0) : 0;
        const left = inline ? width + gap : 0;
        const top = inline ? 0 : height + gap;
        const line = measureBlock(spec, context, i === 1, maxWidth - left);
        if (!line.label.trim() || top + line.height > maxHeight) return;

        truncated = line.truncated;
        width = Math.max(width, left + line.width);
        height = Math.max(height, top + line.height);
        return { ...line, top, left };
    });

    return spec.angle
        ? { width: height, height: width, lines }
        : { width, height, lines };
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
    /** @template {Record<string, any>} P @param {P} props */
    const activate = (props) =>
        activateExprRefProps(
            view.paramRuntime,
            props,
            () => requestReflow(view),
            (dispose) => view.registerDisposer(dispose)
        );

    // Paint stays reactive on the marks without invalidating layout.
    const { color, subtitleColor, ...layout } = spec;
    if (layout.background) {
        const { padding, strokeWidth, ...paint } = layout.background;
        const geometry = activate({ padding, strokeWidth });
        layout.background = Object.assign(geometry, paint);
    }
    return Object.assign(activate(layout), { color, subtitleColor });
}

/** @param {Title} spec */
function borderWidth(spec) {
    return withoutExprRef(spec.background?.strokeWidth) ?? 0;
}

/** @param {Title} spec */
function titleInsets(spec) {
    if (!spec.background) return Padding.zero();
    const padding = withoutExprRef(spec.background.padding);
    return Padding.createFromConfig(padding).expand(borderWidth(spec));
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
    if (before !== subtitle && hasText(subtitle ? spec.text : spec.subtitle)) {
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

    const hasHeading = hasText(spec.text);
    const hasSubtitle = hasText(spec.subtitle);
    if (!hasHeading && !hasSubtitle) return Padding.zero();

    let extent;
    if (fitsTitleBlock(spec)) {
        const block = fitBlock(spec, context);
        if (!block.height) return Padding.zero();
        extent = isSideTitle(spec) ? block.width : block.height;
    } else {
        extent = blockExtent(spec, context, !hasHeading);
        if (hasHeading && hasSubtitle) {
            extent +=
                (spec.subtitlePadding ?? 0) + blockExtent(spec, context, true);
        }
    }
    const insets = titleInsets(spec);
    extent += isSideTitle(spec) ? insets.width : insets.height;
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
    const fitted = fitsTitleBlock(spec);
    const inline = spec.subtitleLayout === "inline";
    let xy = getTitleAnchor(spec);
    if (fitted) {
        if (spec.background || inline) spec = { ...spec, dx: 0, dy: 0 };
        if (inline) spec = { ...spec, align: "left", baseline: "alphabetic" };
        else if (spec.background || spec.angle)
            spec = { ...spec, baseline: "middle" };

        const { baseline, align = ANCHOR_TO_ALIGN[spec.anchor ?? "middle"] } =
            spec;
        const x = align === "left" ? 0 : align === "right" ? 1 : 0.5;
        // A shared alphabetic origin roughly one fifth of the line above its bottom.
        const y = inline
            ? 0.2
            : baseline === "top"
              ? 1
              : baseline === "middle"
                ? 0.5
                : 0;
        if (spec.angle === -90) xy = { x: 1 - y, y: x };
        else if (spec.angle === 90) xy = { x: y, y: 1 - x };
        else xy = { x, y };
    }

    const names = hasText(spec.subtitle) ? ["title", "subtitle"] : ["title"];
    return names.map((name) => {
        const subtitle = name === "subtitle";
        const mark = createTitleTextMark(spec, xy, subtitle);
        if (!fitted) return { name, data: { values: [{}] }, mark };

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

    /** @type {UnitView | undefined} */
    #background;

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
        const bg = titleSpec.background;
        if (bg) {
            // Layout and the rectangle must agree on the effective border.
            bg.strokeWidth = bg.stroke ? (bg.strokeWidth ?? 1) : 0;
        }

        // Layout expressions refer to the labeled plot, never the text box.
        super({ layer: [] }, context, layoutParent, dataParent, name, {
            ...options,
            layoutSizeParams: "inherit",
        });
        this.titleSpec = titleSpec;
        markViewAsNonAddressable(this, { skipSubtree: true });
        markViewAsChrome(this, { skipSubtree: true });

        /** @param {import("../spec/view.js").UnitSpec} unitSpec */
        const createChild = (unitSpec) =>
            new UnitView(
                unitSpec,
                context,
                this,
                dataParent,
                name + "-" + unitSpec.name,
                { layoutSizeParams: "inherit" }
            );

        if (bg) {
            this.#background = createChild({
                name: "background",
                data: { values: [{}] },
                mark: {
                    type: "rect",
                    clip: false,
                    tooltip: null,
                    fill: bg.fill,
                    fillOpacity: bg.fill ? (bg.fillOpacity ?? 1) : 0,
                    stroke: bg.stroke,
                    strokeWidth: bg.strokeWidth,
                    strokeOpacity: bg.strokeOpacity ?? 1,
                    cornerRadius: bg.cornerRadius ?? 0,
                },
            });
        }
        this.#children = createTitleUnitSpecs(titleSpec).map(createChild);
    }

    /**
     * @returns {IterableIterator<UnitView>}
     */
    *[Symbol.iterator]() {
        if (this.#background) yield this.#background;
        yield* this.#children;
    }

    configurePostScaleParams() {
        super.configurePostScaleParams();
        this.titleSpec = activateTitleLayout(this, this.titleSpec);
    }

    /** Fitted placement already describes the title itself, not its reference frame. */
    get isFitted() {
        return fitsTitleBlock(this.titleSpec);
    }

    getOverhang() {
        return getTitleOverhang(this.titleSpec, this.context);
    }

    /** @param {import("./layout/rectangle.js").default} coords */
    #fitTitle(coords) {
        const spec = this.titleSpec;
        const side = isSideTitle(spec);
        const margin = spec.frame === "margin";
        const inset = titleInsets(spec);
        const { dx = 0, dy = 0 } =
            spec.background || spec.subtitleLayout === "inline" ? spec : {};

        // A translation along the edge reduces the available span. Centered
        // text needs the same room on both sides of its shifted anchor.
        const xy = getTitleAnchor(spec);
        const anchor = side ? 1 - xy.y : xy.x;
        const shift = side ? dy : dx;
        const loss =
            anchor === 0.5
                ? 2 * Math.abs(shift)
                : Math.max(0, anchor === 0 ? shift : -shift);
        const span = (side ? coords.height : coords.width) - loss;
        const depth = margin ? coords[side ? "width" : "height"] : Infinity;
        const maxWidth = (side ? depth : span) - inset.width;
        const maxHeight = (side ? span : depth) - inset.height;

        let { width, height, lines } = fitBlock(
            spec,
            this.context,
            maxWidth,
            maxHeight
        );
        if (!height) return;

        width += inset.width;
        height += inset.height;
        let x = xy.x * (coords.width - width) + dx;
        let y = (1 - xy.y) * (coords.height - height) + dy;
        if (!margin) {
            // Negative offsets inset the box. Positive gaps put it outside.
            const { offset, orient, reserve } = spec;
            const inside = offset < 0 || (reserve === false && offset === 0);
            const gap = inside ? offset : offset + (side ? width : height);
            if (side) x += orient === "left" ? -gap : gap;
            else y += orient === "top" ? -gap : gap;
        }

        // Extending the background along the frame leaves the text in place.
        let box = coords.translate(x, y).modify({ width, height });
        const content = box.shrink(inset);
        if (spec.background?.extent === "full") {
            box = side
                ? box.withVerticalSpan(coords)
                : coords.withVerticalSpan(box);
        }
        return { box, content, lines };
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
        const fitted = this.isFitted ? this.#fitTitle(coords) : undefined;
        if (this.isFitted && !fitted) return;
        const frame = fitted?.box ?? coords;
        super.arrange(context, frame, options);
        context.pushView(this, frame);
        if (this.#background) {
            // The inset already centers the stroke. Keep the whole title block
            // on these coordinates without the GPU's extra half-pixel shift.
            options = { ...options, skipPixelOffset: true };
            const half = Padding.createUniformPadding(borderWidth(spec) / 2);
            this.#background.arrange(context, frame.shrink(half), options);
        }
        for (const [i, child] of this.#children.entries()) {
            let bounds;
            if (fitted) {
                const line = fitted.lines[i];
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
                const { content } = fitted;
                const inline = spec.subtitleLayout === "inline";
                const w = inline
                    ? line.width
                    : spec.angle
                      ? content.height
                      : content.width;
                const h = inline
                    ? spec.angle
                        ? content.width
                        : content.height
                    : line.height;
                const { left, top } = line;
                if (spec.angle === -90) {
                    bounds = content
                        .translate(top, content.height - left - w)
                        .modify({ width: h, height: w });
                } else if (spec.angle === 90) {
                    bounds = content
                        .translate(content.width - top - h, left)
                        .modify({ width: h, height: w });
                } else {
                    bounds = content
                        .translate(left, top)
                        .modify({ width: w, height: h });
                }
            } else {
                if (!hasText(i ? spec.subtitle : spec.text)) continue;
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

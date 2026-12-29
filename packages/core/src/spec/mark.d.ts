import { ArrowDirection, Scalar } from "./channel.js";
import { ExprRef } from "./parameter.js";
import { Align, Baseline, FontStyle, FontWeight } from "./font.js";
import { Tooltip } from "./tooltip.js";

export type MarkType =
    | "rect"
    | "raster"
    | "point"
    | "rule"
    | "tick"
    | "text"
    | "link"
    | "arrow"
    | "ribbon";

export interface MarkPropsBase {
    type: MarkType;

    /**
     * Named style reference(s) resolved from `config.style`.
     * If an array is provided, later styles override earlier ones.
     */
    style?: string | string[];

    /**
     * Mouse cursor shown while the pointer is over the mark.
     * Mark cursor takes precedence over enclosing view cursors.
     *
     * __Default value:__ browser default
     */
    cursor?: string | ExprRef;

    // Channels.

    /**
     * Position on the x axis.
     */
    x?: number | ExprRef;

    /**
     * Position on the y axis.
     */
    y?: number | ExprRef;

    /**
     * Color of the mark. Affects either `fill` or `stroke`, depending on the `filled` property.
     */
    color?: string | ExprRef;

    /**
     * Opacity of the mark. Affects `fillOpacity` or `strokeOpacity`, depending on the `filled` property.
     */
    opacity?: number | ExprRef;

    /**
     * Controls whether the mark is clipped to the UnitView's rectangle. The
     * values `"x"` and `"y"` clip only in the corresponding screen-space
     * direction. Inherited clipping from parent containers still applies unless
     * `"never"` is used.
     *
     * __Default value:__ `true` when either positional scale is zoomable;
     * otherwise `false`
     */
    clip?: boolean | "x" | "y" | "never";

    /**
     * Clamps projected anchors or range endpoints to the view before constructing
     * mark geometry. `true` clamps both axes; `"x"` or `"y"` selects one axis.
     * Position offsets are included. For rectangles, clamping keeps outlines
     * around the visible part of a group during zooming. With `clip: false`,
     * full strokes remain visible at the boundary; symbols, arrowheads, and
     * text glyphs can extend beyond it.
     *
     * Rectangles and explicit text ranges collapsed on a clamped axis are hidden.
     * Rules and ticks intersect the selected bounds without changing direction;
     * excluded or collapsed segments are hidden. Zero-length rules are hidden
     * even when `clamp` is false. Links and arrows with
     * coincident endpoints are hidden.
     * Shared scales and their inversion are unchanged.
     *
     * __Default value:__ `false`
     */
    clamp?: boolean | "x" | "y";

    /**
     * Offset of the `x` coordinate in logical pixels.
     *
     * **Default value:** `0`
     */
    xOffset?: number | ExprRef;

    /**
     * Offset of the `y` coordinate in logical pixels.
     *
     * **Default value:** `0`
     */
    yOffset?: number | ExprRef;

    /**
     * Offset of the `x2` coordinate in logical pixels. When `x2` is implicit,
     * it inherits `xOffset` unless this property is specified.
     *
     * **Default value:** inherited from `xOffset` for an implicit `x2`,
     * otherwise `0`
     */
    x2Offset?: number | ExprRef;

    /**
     * Offset of the `y2` coordinate in logical pixels. When `y2` is implicit,
     * it inherits `yOffset` unless this property is specified.
     *
     * **Default value:** inherited from `yOffset` for an implicit `y2`,
     * otherwise `0`
     */
    y2Offset?: number | ExprRef;

    /**
     * Whether the x channel should build an index for efficient subset rendering.
     * If omitted, GenomeSpy enables indexing automatically for positional x encodings.
     *
     * @internal
     */
    buildIndex?: boolean;

    /**
     * Hide point-like mark instances whose anchor falls outside the inherited
     * visible range in the given screen-space direction.
     *
     * @internal
     */
    cullByVisibleRange?: boolean | "x" | "y";

    /**
     * Tooltip handler. If `false`, no tooltip is shown but the mark remains
     * available for renderer picking and mark interactions. If `null`, no
     * tooltip is shown and the mark is excluded from picking unless its view
     * declares a point selection; a point selection overrides this picking
     * opt-out. If string, specifies the
     * [tooltip handler](https://genomespy.app/docs/api/embed-options/#custom-tooltip-handlers)
     * to use.
     *
     * Raster marks with scaled colors show cell tooltips by default. Packed
     * RGBA images (`color.scale: null`) need an explicit handler for tooltips.
     * For raster marks, `null` always disables picking. The handler receives
     * the hovered cell's raw fields and tile attributes.
     */
    tooltip?: Tooltip;
}

export interface SizeProps {
    /**
     * Stroke width of `"link"` and `"rule"` marks in pixels, the area of the
     * bounding square of `"point"` mark, or the font size of `"text"` mark.
     */
    size?: number | ExprRef;
}

export interface ArrowRelativeSize {
    /**
     * Fraction of the perpendicular band or view span.
     */
    band: number;

    /**
     * Channel whose band or view span is used. If omitted or `"auto"`,
     * GenomeSpy infers the perpendicular channel from the axis-aligned arrow
     * endpoints. Band-relative size is not supported for diagonal arrows.
     */
    channel?: "x" | "y" | "auto";
}

export type ArrowSize = number | ArrowRelativeSize | ExprRef;

export interface FillAndStrokeProps {
    /**
     * The stroke width in pixels.
     */
    strokeWidth?: number | ExprRef;

    /**
     * Whether the `color` represents the `fill` color (`true`) or the `stroke` color (`false`).
     */
    filled?: boolean;

    /**
     * The fill color.
     */
    fill?: string | ExprRef;

    /**
     * The fill opacity. Value between `0` and `1`.
     */
    fillOpacity?: number | ExprRef;

    /**
     * The stroke color
     */
    stroke?: string | ExprRef;

    /**
     * The stroke opacity. Value between `0` and `1`.
     */
    strokeOpacity?: number | ExprRef;
}

export interface ShadowProps {
    /**
     * The color of the drop shadow. Any valid CSS color string is allowed.
     *
     * **Default value:** `"black"`
     */
    shadowColor?: string | ExprRef;

    /**
     * The opacity of the drop shadow. Value between `0` (fully transparent) and `1` (fully opaque).
     *
     * **Default value:** `0` (disabled)
     */
    shadowOpacity?: number | ExprRef;

    /**
     * The horizontal offset of the drop shadow in pixels. Positive values move the shadow to the right.
     *
     * **Default value:** `0`
     */
    shadowOffsetX?: number | ExprRef;

    /**
     * The vertical offset of the drop shadow in pixels. Positive values move the shadow downward.
     *
     * **Default value:** `0`
     */
    shadowOffsetY?: number | ExprRef;

    /**
     * The blur radius of the drop shadow in pixels. Higher values produce a more diffuse shadow.
     *
     * **Default value:** `0`
     */
    shadowBlur?: number | ExprRef;
}

export interface SecondaryPositionProps {
    /**
     * The secondary position on the x axis.
     */
    x2?: number | ExprRef;

    /**
     * The secondary position on the y axis.
     */
    y2?: number | ExprRef;
}

export interface AngleProps {
    /**
     * The rotation angle in degrees.
     *
     * **Default value:** `0`
     */
    angle?: number | ExprRef;
}

export interface MinPickingSizeProps {
    /**
     * The minimum picking size invisibly increases the stroke width or point diameter
     * of marks when pointing them with the mouse cursor, making it easier to select them.
     * The valus is the minimum size in pixels.
     *
     * **Default value:** `3.0` for `"link"` and `2.0` for `"point"`
     */
    minPickingSize?: number | ExprRef;
}

/**
 * Specifies how mark should be faded at the viewport edges.
 * This is mainly used to make axis labels pretty.
 */
export interface ViewportEdgeFadeProps {
    viewportEdgeFadeWidthTop?: number | ExprRef;
    viewportEdgeFadeWidthRight?: number | ExprRef;
    viewportEdgeFadeWidthBottom?: number | ExprRef;
    viewportEdgeFadeWidthLeft?: number | ExprRef;

    viewportEdgeFadeDistanceTop?: number | ExprRef;
    viewportEdgeFadeDistanceRight?: number | ExprRef;
    viewportEdgeFadeDistanceBottom?: number | ExprRef;
    viewportEdgeFadeDistanceLeft?: number | ExprRef;
}

export interface RectProps
    extends
        MarkPropsBase,
        SecondaryPositionProps,
        FillAndStrokeProps,
        ShadowProps {
    type: "rect";

    /**
     * Clamps the minimum size-dependent opacity. The property does not affect the
     * `opacity` channel. Valid values are between `0` and `1`.
     *
     * When a rectangle would be smaller than what is specified in `minHeight` and
     * `minWidth`, it is faded out proportionally. Example: a rectangle would be
     * rendered as one pixel wide, but `minWidth` clamps it to five pixels. The
     * rectangle is actually rendered as five pixels wide, but its opacity is
     * multiplied by 0.2. With this setting, you can limit the factor to, for
     * example, 0.5 to keep the rectangles more clearly visible.
     *
     * **Default value:** `0`
     */
    // TODO: Rename to minCompensatedOpacity or something like that
    minOpacity?: number | ExprRef;

    /**
     * The minimum width of a rectangle in pixels. The property clamps rectangles'
     * widths when the viewport is zoomed out.
     *
     * This property also reduces flickering of very narrow rectangles when zooming.
     * The value should generally be at least one.
     *
     * **Default value:** `1`
     */
    minWidth?: number | ExprRef;

    /**
     * The minimum height of a rectangle in pixels. The property clamps rectangles' heights.
     *
     * **Default value:** `0`
     */
    minHeight?: number | ExprRef;

    /**
     * Radius of the rounded corners.
     *
     * **Default value:** `0`
     */
    cornerRadius?: number | ExprRef;

    /**
     * Radius of the top left rounded corner. Has higher precedence than `cornerRadius`.
     *
     * **Default value:** (None)
     */
    cornerRadiusTopLeft?: number | ExprRef;

    /**
     * Radius of the top right rounded corner. Has higher precedence than `cornerRadius`.
     *
     * **Default value:** (None)
     */
    cornerRadiusTopRight?: number | ExprRef;

    /**
     * Radius of the bottom left rounded corner. Has higher precedence than `cornerRadius`.
     *
     * **Default value:** (None)
     */
    cornerRadiusBottomLeft?: number | ExprRef;

    /**
     * Radius of the bottom right rounded corner. Has higher precedence than `cornerRadius`.
     *
     * **Default value:** (None)
     */
    cornerRadiusBottomRight?: number | ExprRef;

    /**
     * A hatch pattern drawn inside the mark using the stroke width, color, and opacity.
     * The pattern is aligned in screen space and scaled by the stroke width.
     *
     * **Default value:** `"none"`
     */
    hatch?:
        | "none"
        | "diagonal"
        | "antiDiagonal"
        | "cross"
        | "vertical"
        | "horizontal"
        | "grid"
        | "dots"
        | "rings"
        | "ringsLarge"
        | ExprRef;
}

export interface ArrowProps
    extends MarkPropsBase, SecondaryPositionProps, FillAndStrokeProps {
    type: "arrow";

    /**
     * Direction of the arrowhead. `"forward"` places the arrowhead at the
     * secondary endpoint (`x2`, `y2`). `"reverse"` places it at the primary
     * endpoint (`x`, `y`). `"both"` places equivalent heads at both endpoints
     * and suppresses `headSpacing` and `startNotch` for that arrow. `"none"`
     * draws a flat-ended stem with no arrowheads or notch. With `stem: false`,
     * `"none"` draws nothing. For data-driven direction, use the `direction`
     * encoding channel.
     *
     * __Default value:__ `"forward"`
     */
    direction?: ArrowDirection | ExprRef;

    /**
     * Angle in degrees between the arrow axis and an outer edge of the
     * arrowhead. Smaller values produce longer, narrower heads. Larger values
     * produce shorter, blunter heads. Values are clamped to `[1, 90]`.
     *
     * __Default value:__ `45`
     */
    headAngle?: number | ExprRef;

    /**
     * Angle in degrees between the arrow axis and the arrowhead notch edge.
     * `90` places the notch point at the tip, producing a triangular head when
     * `headAngle` is less than `90`. Applies to `"triangle"` heads. `"open"`
     * heads use `headAngle` for the notch edge as well. Values are clamped to
     * `[1, 90]`.
     *
     * __Default value:__ `90`
     */
    headNotchAngle?: number | ExprRef;

    /**
     * Shape of the arrowhead. `"triangle"` draws a filled head. `"open"`
     * draws an open head whose thickness matches the resolved `size`, even
     * when `stem` is `false`.
     *
     * __Default value:__ `"triangle"`
     */
    headShape?: "triangle" | "open" | ExprRef;

    /**
     * Arrow stem thickness in pixels, or as a fraction of the perpendicular
     * band or view span for axis-aligned arrows.
     *
     * Numeric values are pixels. `{ "band": 0.8 }` resolves to 80% of the
     * perpendicular band width, or 80% of the perpendicular view span when no
     * band scale is available. Use `channel` to explicitly select the
     * reference channel. Band-relative size is not supported for diagonal
     * arrows.
     *
     * __Default value:__ `8`
     */
    size?: ArrowSize;

    /**
     * Minimum resolved arrow stem thickness in pixels. Applies to numeric,
     * band-relative, and encoded `size` values.
     *
     * __Default value:__ `1`
     */
    minSize?: number | ExprRef;

    /**
     * Whether to draw the arrow stem. When `false`, the resolved `size` still
     * controls open-head thickness. `minStemLength` has no effect when the stem
     * is hidden.
     *
     * __Default value:__ `true`
     */
    stem?: boolean | ExprRef;

    /**
     * Width of the arrowhead as a multiplier of resolved `size`. Values above
     * `1` make the arrowhead wider than the stem.
     *
     * __Default value:__ `3`
     */
    headWidth?: number | ExprRef;

    /**
     * Whether to draw a notch at the start of the arrow. The start notch uses
     * the same slope as the arrowhead edge. It is suppressed when `direction`
     * resolves to `"both"` or `"none"`.
     *
     * __Default value:__ `false`
     */
    startNotch?: boolean | ExprRef;

    /**
     * Minimum visible length of the arrow stem in pixels. When a non-repeated
     * arrow is too short for the configured shape and minimum stem length, the
     * affected notch or head angle is made blunter toward 90 degrees. For
     * `"inside"` placement, this applies to `"triangle"` heads and is measured
     * from the start of the stem to where the stem meets the head notch edge.
     * For `"outside"` placement, this applies when `startNotch` is `true` and
     * is measured from the start notch to the head start. Has no effect when
     * `stem` is `false`.
     *
     * __Default value:__ `0`
     */
    minStemLength?: number | ExprRef;

    /**
     * Spacing between repeated arrowheads as a multiplier of resolved `size`.
     * The effective spacing is at least the rendered arrowhead footprint,
     * including stroke. If `null`, arrowheads are not repeated. Repetition is
     * suppressed when `direction` resolves to `"both"` or `"none"`.
     *
     * __Default value:__ `null`
     */
    headSpacing?: number | null | ExprRef;

    /**
     * Where to anchor repeated heads. "endpoint" starts at the arrow tip.
     * "viewport" aligns head centers to a fixed pixel grid along the arrow
     * relative to the plot's top-left corner. Only complete heads are drawn.
     *
     * __Default value:__ "endpoint"
     */
    headAnchor?: "endpoint" | "viewport" | ExprRef;

    /**
     * Placement of the arrowhead relative to the encoded segment.
     * `"inside"` keeps the whole arrowhead within the encoded segment.
     * `"outside"` places the arrowhead beyond the encoded segment so that the
     * head starts at the segment endpoint.
     *
     * __Default value:__ `"inside"`
     */
    headPlacement?: "inside" | "outside" | ExprRef;
}

export interface StrokeStyleProps {
    /**
     * The minimum stroke length in pixels. Use this property to ensure that
     * very short strokes remain visible even when the user zooms out.
     *
     * **Default value:** `0`
     */
    minLength?: number | ExprRef;

    /**
     * An array of alternating stroke and gap lengths or `null` for solid strokes.
     *
     * **Default value:** `null`
     */
    strokeDash?: number[] | null;

    /**
     * An offset for the stroke dash pattern.
     *
     * **Default value:** `0`
     */
    strokeDashOffset?: number;

    /**
     * The style of stroke ends. Available choices: `"butt"`, `"round`", and `"square"`.
     *
     * **Default value:** `"butt"`
     */
    strokeCap?: "butt" | "square" | "round" | ExprRef;
}

export type StrokeAlign = "inside" | "center" | "outside";

export interface RuleProps
    extends
        MarkPropsBase,
        SecondaryPositionProps,
        SizeProps,
        StrokeStyleProps,
        FillAndStrokeProps {
    type: "rule";

    /**
     * Position of the full-width stroke band relative to the nominal body.
     * Inside strokes extend inward by `strokeWidth`, centered strokes extend
     * half inward and half outward, and outside strokes extend entirely outward.
     * The nominal body is unchanged. Canvas uses an outside-style approximation
     * for all alignments.
     *
     * __Default value:__ `"outside"`
     */
    strokeAlign?: StrokeAlign | ExprRef;
}

export interface TickProps extends MarkPropsBase, StrokeStyleProps {
    type: "tick";

    /**
     * The orientation of the tick mark.
     *
     * GenomeSpy infers the orientation when exactly one of `x` and `y` is
     * `nominal` or `ordinal`. The tick spans that channel's band. Specify
     * `orient` explicitly in other cases, including to span an `index` or
     * `locus` band.
     *
     * **Default value:** inferred
     */
    orient?: "vertical" | "horizontal";

    /**
     * The thickness of the tick mark in pixels.
     * Equivalent to the `size` of the underlying rule mark.
     *
     * **Default value:** `1`
     */
    thickness?: number;
}

export interface TextProps
    extends
        MarkPropsBase,
        SecondaryPositionProps,
        AngleProps,
        ViewportEdgeFadeProps,
        SizeProps,
        Pick<FillAndStrokeProps, "fill" | "fillOpacity"> {
    type: "text";

    /**
     * The text to display. Line breaks in strings, field values and expression
     * results start new lines. Blank lines count toward the block height.
     * For numeric values, set the text channel's `format` to a
     * [d3-format specifier](https://github.com/d3/d3-format#locale_format).
     *
     * __Default value:__ `""`
     */
    text?: Scalar | ExprRef;

    /**
     * The font size in pixels.
     *
     * **Default value:** `11`
     */
    size?: number | ExprRef;

    /**
     * The font typeface. GenomeSpy uses [SDF](https://github.com/Chlumsky/msdfgen)
     * versions of [Google Fonts](https://fonts.google.com/). Check their
     * availability at the [A-Frame
     * Fonts](https://github.com/etiennepinchon/aframe-fonts/tree/master/fonts)
     * repository. System fonts are **not** supported.
     *
     * **Default value:** `"Lato"`
     */
    font?: string;

    /**
     * The font style. Valid values: `"normal"` and `"italic"`.
     *
     * **Default value:** `"normal"`
     */
    fontStyle?: FontStyle;

    /**
     * The font weight. The following strings and numbers are valid values:
     * `"thin"` (`100`), `"light"` (`300`), `"regular"` (`400`),
     * `"normal"` (`400`), `"medium"` (`500`), `"bold"` (`700`),
     * `"black"` (`900`)
     *
     * **Default value:** `"regular"`
     */
    fontWeight?: FontWeight;

    /**
     * Aligns each line horizontally relative to the anchor point.
     * One of `"left"`, `"center"` or `"right"`.
     *
     * __Default value:__ `"center"`
     */
    align?: Align;

    /**
     * Anchors the text block vertically at its `"top"`, `"middle"` or `"bottom"`.
     * `"alphabetic"` (also called `"baseline"`) anchors the last line at its
     * alphabetic baseline.
     *
     * __Default value:__ `"middle"`
     */
    baseline?: Baseline;

    /**
     * Distance between consecutive baselines as a positive multiple of the
     * font size. For example, `1.5` at 20 px puts baselines 30 px apart.
     * Changing the spacing leaves line breaks unchanged.
     *
     * __Default value:__ `1.2`
     */
    lineHeight?: number | ExprRef;

    /**
     * The horizontal offset between the text and its anchor point, in pixels.
     * Applied after the rotation by `angle`.
     */
    dx?: number;

    /**
     * The vertical offset between the text and its anchor point, in pixels.
     * Applied after the rotation by `angle`.
     */
    dy?: number;

    /**
     * If true, sets the secondary positional channel that allows the text to be squeezed
     * (see the `squeeze` property).
     * Can be used when:
     * 1) `"band"`, `"index"`, or `"locus"` scale is being used and
     * 2) only the primary positional channel is specified.
     *
     * Expressions are evaluated when the mark is initialized and cannot change
     * reactively.
     *
     * **Default value:** `false`
     */
    fitToBand?: boolean | ExprRef;

    /**
     * The horizontal padding, in pixels, when the `x2` channel is used for ranged text.
     *
     * **Default value:** `0`
     */
    paddingX?: number | ExprRef;

    /**
     * The vertical padding, in pixels, when the `y2` channel is used for ranged text.
     *
     * **Default value:** `0`
     */
    paddingY?: number | ExprRef;

    /**
     * If true, the text is kept inside the viewport when the range of `x` and `x2`
     * intersect the viewport.
     */
    flushX?: boolean | ExprRef;

    /**
     * If true, the text is kept inside the viewport when the range of `y` and `y2`
     * intersect the viewport.
     */
    flushY?: boolean | ExprRef;

    /**
     * Scales the entire text block to fit the range defined by `x2` or `y2`.
     * If false, hides text that does not fit.
     *
     * __Default value:__ `true`
     */
    squeeze?: boolean | ExprRef;

    /**
     * Stretches glyphs to fill their cells in a
     * [sequence logo](https://en.wikipedia.org/wiki/Sequence_logo).
     * Requires single-line text.
     *
     * __Default value:__ `false`
     */
    logoLetters?: boolean | ExprRef;
}

export interface SemanticZoomFractions {
    /** Baseline fraction of points to display at the initial zoom. */
    base: number | ExprRef;

    /**
     * Fraction of points eligible for display through a matching active
     * appearance selection. A value of `1` admits matching points at any zoom.
     */
    selected: number | ExprRef;
}

export interface PointProps
    extends
        MarkPropsBase,
        FillAndStrokeProps,
        AngleProps,
        SizeProps,
        MinPickingSizeProps {
    type: "point";

    /**
     * One of `"circle"`, `"square"`, `"cross"`, `"x"`, `"+"`, `"diamond"`, `"triangle-up"`,
     * `"triangle-down"`, `"triangle-right"`, `"triangle-left"`, `"tick-up"`,
     * `"tick-down"`, `"tick-right"`, or `"tick-left"`. The `"x"` and `"+"`
     * shapes are stroke-only and use `strokeWidth` for their line thickness.
     *
     * **Default value:** `"circle"`
     */
    shape?: string | ExprRef;

    /**
     * Place the point border inside, centered on, or outside its fill contour.
     * Defaults to center. Stroke-only `x` and `+` shapes ignore alignment.
     */
    strokeAlign?: StrokeAlign | ExprRef;

    /**
     * The legacy value `true` maps to inside and `false` maps to center.
     * An explicit or configured `strokeAlign` takes precedence.
     *
     * @deprecated Use `strokeAlign` instead.
     */
    inwardStroke?: boolean | ExprRef;

    /**
     * Horizontal offset in pixels.
     *
     * **Default value:** `0`
     *
     * @deprecated Use `xOffset` instead.
     */
    dx?: number | ExprRef;

    /**
     * Vertical offset in pixels.
     *
     * **Default value:** `0`
     *
     * @deprecated Use `yOffset` instead. Note that positive `yOffset` values
     * move down, while positive `dy` values move up.
     */
    dy?: number | ExprRef;

    /**
     * Additional padding used by sample facets.
     *
     * **Default value:** `0.1`
     *
     * @internal
     */
    sampleFacetPadding?: number;

    /**
     * Gradient strength controls the amount of the gradient eye-candy effect in the fill color.
     * Valid values are between `0` and `1`.
     *
     * **Default value:** `0`
     */
    fillGradientStrength?: number | ExprRef;

    /**
     * The semantic score used by semantic zooming in the point mark.
     * This is primarily intended for internal use.
     *
     * **Default value:** `0`
     *
     * @internal
     */
    semanticScore?: number | ExprRef;

    /**
     * Fraction of points to display at the initial zoom, ranked by semantic
     * score. A number or expression sets the baseline fraction and admits
     * points that match an active appearance selection. The object form lets
     * you set separate baseline and selected fractions.
     *
     * __Default value:__ `0.02`
     */
    semanticZoomFraction?: number | ExprRef | SemanticZoomFractions;

    /**
     * Enables geometric zooming. The value is the base two logarithmic zoom level where the maximum
     * point size is reached.
     *
     * **Default value:** `0`
     *
     * @deprecated This property will be removed in GenomeSpy v2.0. Use an
     * expression-valued `size` instead.
     */
    geometricZoomBound?: number;
}

/** A filled connection between two directed intervals. */
export interface RibbonProps
    extends MarkPropsBase, SecondaryPositionProps, FillAndStrokeProps {
    type: "ribbon";

    /**
     * Vertical ribbons connect two horizontal intervals. Horizontal ribbons
     * connect two vertical intervals.
     *
     * __Default value:__ `"vertical"`
     */
    orient?: "vertical" | "horizontal";

    /**
     * Use curved sides that meet the intervals at right angles (`"diagonal"`)
     * or straight sides (`"line"`).
     *
     * __Default value:__ `"diagonal"`
     */
    linkShape?: "diagonal" | "line" | ExprRef;
}

export interface LinkProps
    extends
        MarkPropsBase,
        SecondaryPositionProps,
        SizeProps,
        MinPickingSizeProps {
    type: "link";

    /**
     * The shape of the link path.
     *
     * The `"arc"` shape draws a circular arc between the two points. The apex of the
     * arc resides on the left side of the line that connects the two points.
     * The `"dome"` shape draws a vertical or horizontal arc with a specific height.
     * The primary positional channel determines the apex of the arc and the secondary
     * determines the endpoint placement.
     * The `"diagonal"` shape draws an "S"-shaped curve between the two points.
     * The `"orthogonal"` shape draws two straight legs joined at a right angle,
     * with butt caps and a miter join. Coincident endpoints draw nothing.
     * The `"line"` shape draws a straight line between the two points. See an
     * [example](#different-link-shapes-and-orientations) of the different shapes below.
     *
     * **Default value:** `"arc"`
     */
    linkShape?: "arc" | "diagonal" | "line" | "dome" | "orthogonal" | ExprRef;

    /**
     * The orientation of the link path. Either `"vertical"` or `"horizontal"`.
     * Applies to dome, diagonal, and orthogonal links. Orthogonal links place
     * the elbow at the source position along the orientation axis:
     * horizontal uses `(x, y2)`; vertical uses `(x2, y)`.
     * With parent-to-child tree edges, the turn stays at the parent's merge height.
     *
     * **Default value:** `"vertical"`
     */
    orient?: "vertical" | "horizontal" | ExprRef;

    /**
     * Whether the apex of the `"dome"` shape is clamped to the viewport edge. When over a
     * half of the dome is located outside the viewport, clamping allows for more accurate
     * reading of the value encoded by the apex' position.
     *
     * **Default value:** `false`
     */
    clampApex?: boolean | ExprRef;

    /**
     * The number of segments in the bézier curve. Affects the rendering quality and performance.
     * Use a higher value for a smoother curve.
     *
     * **Default value:** `101`
     */
    segments?: number | ExprRef;

    /**
     * Scaling factor for the `"arc`" shape's height. The default value `1.0` produces roughly circular arcs.
     *
     * **Default value:** `1.0`
     */
    arcHeightFactor?: number | ExprRef;

    /**
     * The minimum height of an `"arc"` shape. Makes very short links more clearly visible.
     *
     * **Default value:** `1.5`
     */
    minArcHeight?: number | ExprRef;

    /**
     * The maximum length of `"arc"` shape's chord in pixels. The chord is the line segment
     * between the two points that define the arc. Limiting the chord length serves two purposes
     * when zooming in close enough:
     * 1) it prevents the arc from becoming a straight line and
     * 2) it mitigates the limited precision of floating point numbers in arc rendering.
     *
     * **Default value:** `50000`
     */
    maxChordLength?: number | ExprRef;

    /**
     * The fading distance range for `"arc"` and `"dome"` shapes, in logical screen pixels.
     * Opacity fades smoothly from one to zero between these perpendicular distances from
     * the line joining the rendered endpoints. For domes, this is the baseline rather than
     * the apex position, regardless of orientation, direction, or the scale used for height.
     * Both `false` and `[0, 0]` disable fading.
     *
     * **Default value:** `false`
     */
    arcFadingDistance?: [number, number] | false | ExprRef;

    /**
     * Shows foreground arcs in full by disabling distance fading during the second
     * visual pass of an active conditional `order` encoding. Configure selected
     * links with the higher order value to draw them unfaded above other links.
     * Reversing the order values instead exempts the unselected links.
     *
     * Has no effect without active conditional ordering, including when all
     * selections are empty. Picking always uses normal fading.
     *
     * __Default value:__ `false`
     */
    noFadingOnSecondPass?: boolean | ExprRef;

    /**
     * Alias for `noFadingOnSecondPass`, used only when that property is unspecified.
     * Requires active conditional ordering; selections in color or size encodings
     * alone no longer suppress fading.
     *
     * @deprecated Use `noFadingOnSecondPass`.
     */
    noFadingOnPointSelection?: boolean | ExprRef;
}

/**
 * Draws regular grids of cells. A grid dimension on one axis and a band field
 * on the other draw one strip per record. Put the grid dimension on x for
 * horizontal strips or on y for vertical strips. Use categorical selections
 * on the band axis.
 * Categorical cell colors use an ordinal scale with an explicit domain.
 * To draw an image, use `color: { field: "pixels", scale: null }` and
 * store one packed unsigned RGBA8 value (`0xAABBGGRR`) per cell in
 * `fields.pixels`. Use a row-major `Uint32Array` or array of integers
 * with straight alpha. Set alpha to 255 for opaque RGB pixels.
 * Cartesian positional interval selections test overlap with each cell's extent. Gradient
 * legend intervals test each cell's raw color value.
 */
export interface RasterProps extends MarkPropsBase {
    type: "raster";
}

export type MarkProps =
    | RectProps
    | RasterProps
    | ArrowProps
    | TextProps
    | RuleProps
    | TickProps
    | RibbonProps
    | LinkProps
    | PointProps;

import { Align, Baseline, FontStyle, FontWeight } from "./font.js";
import { ZIndexProps } from "./decoration.js";
import { ExprRef } from "./parameter.js";

export interface GenomeAxis extends Axis {
    /**
     * A boolean flag indicating if chromosome boundary ticks should be included as part of the genome axis.
     *
     * __Default value:__ `true`
     */
    chromTicks?: boolean;

    /**
     * The size in pixels of chromosome boundary ticks.
     *
     * __Default value:__ `18`
     * @minimum 0
     */
    chromTickSize?: number;

    /**
     * The width, in pixels, of chromosome boundary ticks.
     *
     * __Default value:__ `1`
     * @minimum 0
     */
    chromTickWidth?: number;

    /**
     * The color of chromosome boundary ticks.
     *
     * __Default value:__ `"#989898"`
     */
    chromTickColor?: string | ExprRef;

    /**
     * An array of alternating [stroke, space] lengths for dashed chromosome boundary ticks.
     *
     * __Default value:__ `[4, 2]`
     */
    chromTickDash?: number[];

    /**
     * The pixel offset at which to start drawing with the chromosome tick dash array.
     *
     * __Default value:__ `1`
     */
    chromTickDashOffset?: number;

    /**
     * A boolean flag indicating if chromosome name labels should be included as part of the genome axis.
     *
     * __Default value:__ `true`
     */
    chromLabels?: boolean;

    /**
     * The font of chromosome name labels.
     */
    chromLabelFont?: string;

    /**
     * Font size of chromosome name labels, in pixels.
     *
     * __Default value:__ `13`
     * @minimum 0
     */
    chromLabelFontSize?: number;

    /**
     * Font weight of chromosome name labels.
     *
     * __Default value:__ `"normal"`
     */
    chromLabelFontWeight?: FontWeight;

    /**
     * Font style of chromosome name labels.
     *
     * __Default value:__ `"normal"`
     */
    chromLabelFontStyle?: FontStyle;

    /**
     * Text color of chromosome name labels.
     *
     * __Default value:__ `"black"`
     */
    chromLabelColor?: string | ExprRef;

    /**
     * The padding, in pixels, between chromosome boundary ticks and chromosome name labels.
     *
     * __Default value:__ `7`
     */
    chromLabelPadding?: number;

    /**
     * Horizontal text alignment of chromosome name labels.
     *
     * __Default value:__ `"left"`
     */
    chromLabelAlign?: Align;
    // TODO: chromLabelPerpendicularPadding

    /**
     * A boolean flag indicating if chromosome grid lines should be included as part of the axis.
     *
     * __Default value:__ `false`
     */
    chromGrid?: boolean;

    /**
     * Color of grid lines.
     *
     * __Default value:__ `lightgray`
     */
    chromGridColor?: string | ExprRef;

    /**
     * The stroke cap for the chromosome grid line's ending style. One of `"butt"`, `"round"` or `"square"`.
     *
     * __Default value:__ `"butt"`
     */
    chromGridCap?: "butt" | "round" | "square";

    /**
     * An array of alternating [stroke, space] lengths for dashed chromosome grid mark lines.
     */

    chromGridDash?: number[];

    /**
     * The pixel offset at which to start drawing with the chromosome grid mark dash array.
     */
    chromGridDashOffset?: number;

    /**
     * The opacity of the chromosome grid lines.
     *
     * __Default value:__ `1`
     */
    chromGridOpacity?: number;

    /**
     * Width of the chromosome grid lines.
     *
     * __Default value:__ `1`
     */
    chromGridWidth?: number;

    /**
     * Fill color of odd chromosomes.
     *
     * __Default value:__ (none)
     */
    chromGridFillOdd?: string | ExprRef;

    /**
     * Fill color of odd chromosomes.
     *
     * __Default value:__ (none)
     */
    chromGridFillEven?: string | ExprRef;
}

/*!
 * Adapted from
 * https://github.com/vega/vega/blob/master/packages/vega-typings/types/spec/axis.d.ts
 *
 * Copyright (c) 2015-2018, University of Washington Interactive Data Lab
 * All rights reserved.
 *
 * BSD-3-Clause License: https://github.com/vega/vega/blob/master/LICENSE
 */

export type AxisOrient = "top" | "bottom" | "left" | "right";

export type AxisPlacement = "outside" | "inside";

export interface Axis extends BaseAxis, ZIndexProps {
    /**
     * Named style reference(s) resolved from `config.style`.
     * If an array is provided, later styles override earlier ones. Set to
     * `null` to reset inherited axis styles.
     */
    style?: string | string[] | null;

    /**
     * The orientation of the axis. One of `"top"`, `"bottom"`, `"left"` or `"right"`. The orientation can be used to further specialize the axis type (e.g., a y axis oriented for the right edge of the chart).
     *
     * __Default value:__ `"bottom"` for x-axes and `"left"` for y-axes.
     */
    orient?: AxisOrient;

    /**
     * Placement of the axis relative to the plotting area. Outside axes reserve layout space outside the plot. Inside axes are mirrored into the plot and do not reserve external layout space.
     *
     * __Default value:__ `"outside"`.
     */
    placement?: AxisPlacement;

    /**
     * The format specifier pattern for axis labels.
     * Must be a legal [d3-format](https://github.com/d3/d3-format#locale_format) specifier.
     */
    format?: string;

    /**
     * A title for the axis. By default, the title is derived from the encoding title,
     * field, or expression. Set to `null` to remove it.
     */
    title?: string | null;

    /**
     * Fitting mode for the axis title. `"point"` anchors the title at the
     * center of the axis without constraining its length. `"range"` constrains
     * the title to the axis span using
     * [ranged text](https://genomespy.app/docs/grammar/mark/text/#ranged-text),
     * allowing it to be squeezed to fit and kept visible inside scrollable
     * viewports.
     *
     * __Default value:__ `"point"`
     */
    titleFit?: "point" | "range";

    /**
     * The orthogonal offset in pixels by which to displace the axis from its position along the edge of the chart.
     */
    offset?: number;

    /**
     * A desired number of ticks, for axes visualizing quantitative scales.
     * The resulting number may be different so that values are "nice"
     * (multiples of `2`, `5`, `10`) and lie within the underlying scale's
     * range.
     *
     * An expression reference can use `axisLength` for the current length of
     * the axis in pixels. For example, `{ "expr": "ceil(axisLength / 40)" }`
     * requests one tick per 40 pixels.
     *
     * __Default value:__ an expression based on `axisLength`
     *
     * @minimum 0
     */
    tickCount?: number | ExprRef;

    /**
     * The minimum desired step between axis ticks, in terms of scale domain values. For example, a value of `1` indicates that ticks should not be less than 1 unit apart. If `tickMinStep` is specified, the `tickCount` value will be adjusted, if necessary, to enforce the minimum step value.
     */
    tickMinStep?: number;

    /**
     * Explicitly set the visible axis tick and label values. During automatic
     * overlap removal, these labels are reduced against each other but take
     * precedence over automatically generated labels.
     */
    values?: any[];

    /**
     * Additional tick and label values to include alongside automatically
     * generated ticks on continuous scales. Values outside the visible scale
     * range are omitted and duplicates are removed. During automatic overlap
     * removal, these labels are reduced against other explicitly specified
     * labels but take precedence over automatically generated labels.
     *
     * This property is ignored on discrete scales and when `values` is set.
     */
    extraValues?: number[];

    /**
     * Add ticks at both ends of the current continuous scale domain without
     * changing the domain. Set to `"only"` to show only the endpoints, omitting
     * generated ticks and `extraValues`. They update with the scale and take the same label
     * priority as `extraValues`. Use `labelFlush: true` to align their labels
     * inward along the axis.
     *
     * Ignored on discrete scales and when `values` is set.
     *
     * __Default value:__ `false`
     */
    tickEndpoints?: boolean | "only";

    /**
     * Z-order of the axis relative to the view content.
     *
     * Values greater than `0` render after the view marks. Values less than or
     * equal to `0` render before the marks.
     *
     * __Default value:__ `0`, or `10` when the view content is clipped or
     * scrollable.
     */
    zindex?: number;
}

export interface BaseAxis {
    /**
     * The minimum extent in pixels that axis ticks and labels should use. This determines a minimum offset value for axis titles.
     *
     * __Default value:__ `30` for y-axis; `undefined` for x-axis.
     */
    minExtent?: number;

    /**
     * The maximum extent in pixels that axis ticks and labels should use. This determines a maximum offset value for axis titles.
     *
     * __Default value:__ `undefined`.
     */
    maxExtent?: number;

    // ---------- Title ----------
    /**
     * The padding, in pixels, between title and axis.
     */
    titlePadding?: number;

    /**
     * Color of the title, can be in hex color code or regular color name.
     */
    titleColor?: string | ExprRef;

    /**
     * Font of the title. (e.g., `"Helvetica Neue"`).
     */
    titleFont?: string;

    /**
     * Font size of the title.
     *
     * @minimum 0
     */
    titleFontSize?: number;

    /**
     * Font style of the title.
     */
    titleFontStyle?: FontStyle;

    /**
     * Font weight of the title.
     * This can be either a string (e.g `"bold"`, `"normal"`) or a number (`100`, `200`, `300`, ..., `900` where `"normal"` = `400` and `"bold"` = `700`).
     */
    titleFontWeight?: FontWeight;

    /**
     * Opacity of the axis title.
     */
    titleOpacity?: number;

    // ---------- Domain ----------
    /**
     * A boolean flag indicating if the domain (the axis baseline) should be included as part of the axis.
     *
     * __Default value:__ `true`
     */
    domain?: boolean;

    /**
     * The stroke cap for the domain line's ending style. One of `"butt"`, `"round"` or `"square"`.
     *
     * __Default value:__ `"butt"`
     */
    domainCap?: "butt" | "round" | "square";

    /**
     * An array of alternating [stroke, space] lengths for dashed domain lines.
     */
    domainDash?: number[];

    /**
     * The pixel offset at which to start drawing with the domain dash array.
     */
    domainDashOffset?: number;

    /**
     * Color of axis domain line.
     *
     * __Default value:__ `"gray"`.
     */
    domainColor?: string | ExprRef;

    /**
     * Stroke width of axis domain line
     *
     * __Default value:__ `1`
     */
    domainWidth?: number;

    // ---------- Ticks ----------
    /**
     * Boolean value that determines whether the axis should include ticks.
     *
     * __Default value:__ `true`
     */
    ticks?: boolean;

    /** Show unlabeled subdivisions on index and locus scales. Defaults to false. */
    minorTicks?: boolean;

    /**
     * Requested number of equal intervals per major step on index and locus scales.
     * Uses the largest divisor up to this number to keep positions integral.
     * Omit for automatic spacing. Applies to minor ticks and minor grid lines.
     * @minimum 2
     * @maximum 100
     * @multipleOf 1
     */
    minorTickDivisions?: number;

    /**
     * Minor tick length in pixels. Defaults to half of `tickSize`.
     * @minimum 0
     */
    minorTickSize?: number;

    /**
     * Minor tick width in pixels. Defaults to `tickWidth`.
     * @minimum 0
     */
    minorTickWidth?: number;

    /** Minor tick color. Defaults to `tickColor`. */
    minorTickColor?: string | ExprRef;

    /**
     * The stroke cap for the tick lines' ending style. One of `"butt"`, `"round"` or `"square"`.
     *
     * __Default value:__ `"butt"`
     */
    tickCap?: "butt" | "round" | "square";

    /**
     * The color of the axis's tick.
     *
     * __Default value:__ `"gray"`
     */
    tickColor?: string | ExprRef;

    /**
     * An array of alternating [stroke, space] lengths for dashed tick mark lines.
     */
    tickDash?: number[];

    /**
     * The pixel offset at which to start drawing with the tick mark dash array.
     */
    tickDashOffset?: number;

    /**
     * The size in pixels of axis ticks.
     *
     * __Default value:__ `5`
     * @minimum 0
     */
    tickSize?: number;

    /**
     * The width, in pixels, of ticks.
     *
     * __Default value:__ `1`
     * @minimum 0
     */
    tickWidth?: number;

    // ---------- Labels ----------
    /**
     * A boolean flag indicating if labels should be included as part of the axis.
     *
     * __Default value:__ `true`.
     */
    labels?: boolean;

    /**
     * Horizontal text alignment of axis tick labels, overriding the default setting for the current axis orientation.
     */
    labelAlign?: Align;

    /**
     * The rotation angle of the axis labels.
     *
     * __Default value:__ `-90` for nominal and ordinal fields; `0` otherwise.
     *
     * @minimum -360
     * @maximum 360
     */
    labelAngle?: number;

    /**
     * Indicates whether labels near the beginning or end of the axis should be
     * aligned flush with the scale range. A number specifies the endpoint
     * distance threshold in pixels. `true` uses a threshold of one pixel.
     *
     * Flushing is supported for quantitative, index, and locus axes. By
     * default, it is enabled for non-zoomable x axes of these types. On a
     * zoomable x axis with a configured bounded zoom extent, ticks matching
     * the extent boundaries are flushed while they remain visible. Other
     * zoomable ticks and y-axis ticks are not flushed by default. Flushing
     * supports label angles that are multiples of 90 degrees. The automatic
     * behavior is disabled at other angles.
     */
    labelFlush?: boolean | number;

    /**
     * The number of pixels by which to move flush-adjusted labels outward from
     * the axis range.
     *
     * __Default value:__ `0`
     */
    labelFlushOffset?: number;

    /**
     * The strategy for removing overlapping axis labels. `true` uses the
     * `"parity"` strategy. `"parity"` removes every other label until the
     * remaining labels no longer overlap. `"greedy"` keeps each label that
     * does not overlap the previously retained label. `false` disables overlap
     * removal.
     *
     * By default, overlap removal uses `"parity"` for linear-like continuous
     * scales and `"greedy"` for logarithmic and symlog scales. It is disabled
     * for discrete scales. Overlap removal supports label angles that are
     * multiples of 90 degrees. The automatic behavior is disabled at other
     * angles.
     */
    labelOverlap?: boolean | "parity" | "greedy";

    /**
     * Shrink each tick label uniformly to fit its band, accounting for label
     * rotation. Supported only for band scales. Enables ranged text fitting
     * and bypasses `labelOverlap`, including an explicitly configured strategy.
     * Labels stay aligned with their bands at viewport edges.
     * Very small labels fade out using the text mark's normal fitting behavior.
     *
     * __Default value:__ `false`
     */
    labelSqueeze?: boolean;

    /**
     * The minimum separation, in pixels, between retained axis labels.
     *
     * __Default value:__ `2`
     * @minimum 0
     */
    labelSeparation?: number;

    /**
     * Vertical text baseline of axis tick labels, overriding the default setting for the current axis orientation.
     * One of `"alphabetic"` (default), `"top"`, `"middle"`, `"bottom"`.
     */
    labelBaseline?: Baseline;

    /**
     * The color of the tick label, can be in hex color code or regular color name.
     */
    labelColor?: string | ExprRef;

    /**
     * The font of the tick label.
     */
    labelFont?: string;

    /**
     * The font size of the label, in pixels.
     *
     * @minimum 0
     */
    labelFontSize?: number;

    /**
     * Font style of the title.
     */
    labelFontStyle?: FontStyle;

    /**
     * Font weight of axis tick labels.
     */
    labelFontWeight?: FontWeight;

    /**
     * Maximum text width of axis tick labels in pixels. Labels that exceed this
     * width are shortened with an ellipsis before layout. Set `0` to disable
     * truncation.
     *
     * __Default value:__ `180`
     */
    labelLimit?: number;

    /**
     * The padding, in pixels, between axis and text labels.
     *
     * __Default value:__ `2`
     */

    labelPadding?: number;

    /**
     * A boolean flag indicating if grid lines should be included as part of the axis.
     *
     * __Default value:__ `false`
     */
    grid?: boolean;

    /** Show grid lines at minor positions on index and locus scales, independently of `grid` and `minorTicks`. Defaults to false. */
    minorGrid?: boolean;

    /** Minor grid line color. Defaults to `gridColor`. */
    minorGridColor?: string | ExprRef;

    /**
     * Minor grid line width in pixels. Defaults to `gridWidth`.
     * @minimum 0
     */
    minorGridWidth?: number;

    /**
     * Minor grid line opacity. Defaults to half of `gridOpacity`.
     * @minimum 0
     * @maximum 1
     */
    minorGridOpacity?: number;

    /**
     * Draw grid lines and chromosome fills in each plot ("view") or across
     * an aligned stack including its gaps ("container"). A container grid
     * requires a shared x axis in vconcat or a shared y axis in hconcat.
     * Share that axis through nested stacks too.
     *
     * __Default value:__ "view"
     */
    gridExtent?: "view" | "container";

    /**
     * Color of grid lines.
     *
     * __Default value:__ `lightgray`
     */
    gridColor?: string | ExprRef;

    /**
     * The stroke cap for the grid line's ending style. One of `"butt"`, `"round"` or `"square"`.
     *
     * __Default value:__ `"butt"`
     */
    gridCap?: "butt" | "round" | "square";

    /**
     * An array of alternating [stroke, space] lengths for dashed grid mark lines.
     */

    gridDash?: number[];

    /**
     * The pixel offset at which to start drawing with the grid mark dash array.
     */
    gridDashOffset?: number;

    /**
     * The opacity of the grid lines.
     *
     * __Default value:__ `1`
     */
    gridOpacity?: number;

    /**
     * Width of the grid lines.
     *
     * __Default value:__ `1`
     */
    gridWidth?: number;
}

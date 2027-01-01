/*!
 * Adapted from
 * https://github.com/vega/vega/blob/main/packages/vega-typings/types/spec/title.d.ts
 *
 * Copyright (c) 2015-2018, University of Washington Interactive Data Lab
 * All rights reserved.
 *
 * BSD-3-Clause License: https://github.com/vega/vega-lite/blob/master/LICENSE
 */

import { Align, Baseline, FontStyle, FontWeight } from "./font.js";
import { ExprRef } from "./parameter.js";
import { ZIndexProps } from "./decoration.js";
import { RectProps } from "./mark.js";
import { PaddingConfig } from "./view.js";

/** A single rectangle behind the heading and subtitle. */
export interface TitleBackground extends Pick<
    RectProps,
    | "fill"
    | "fillOpacity"
    | "stroke"
    | "strokeWidth"
    | "strokeOpacity"
    | "cornerRadius"
> {
    /**
     * Fit the text (`"content"`) or span the title frame along its edge (`"full"`).
     * A full band stays aligned with the frame when the text moves along the edge.
     *
     * __Default value:__ `"content"`
     */
    extent?: "content" | "full";

    /**
     * Space inside the border in pixels. An expression sets all four sides.
     *
     * __Default value:__ `0`
     */
    padding?: PaddingConfig | ExprRef;
}

export type TitleOrient = "none" | "left" | "right" | "top" | "bottom";
export type TitleAnchor = null | "start" | "middle" | "end";
export type TitleFrame = "bounds" | "group" | "margin";

export interface Title extends ZIndexProps {
    /**
     * Background shared by the heading and subtitle. Supports 0° and ±90°.
     * A stroke defaults to one pixel. Set to `null` to clear an inherited background.
     */
    background?: TitleBackground | null;

    /**
     * Text to display. If omitted, the title uses text from a named style
     * or `config.title`. An empty string clears the heading and keeps the subtitle.
     */
    text?: string | ExprRef;

    /**
     * Secondary text. An empty string clears the subtitle and its gap.
     */
    subtitle?: string | ExprRef;

    /**
     * `"stacked"` places the subtitle below the heading and preserves line
     * breaks in both. `"inline"` places both on one alphabetic baseline and
     * replaces each line break with a space. The subtitle shortens first,
     * then disappears with its gap before the heading shortens.
     *
     * __Default value:__ `"stacked"`
     */
    subtitleLayout?: "stacked" | "inline";

    /**
     * Named styles to apply after the title defaults. If neither the title
     * nor `config.title` selects a style, GenomeSpy uses `"group-title"`.
     */
    style?: string | string[];

    /**
     * Position of the whole title along the chosen edge. The start is on
     * the left above and below the plot, at the bottom on the left edge
     * and at the top on the right edge.
     *
     * __Default value:__ `"middle"`
     */
    anchor?: TitleAnchor;

    /**
     * The reference frame for the title anchor. `"group"` anchors the title
     * along the plot area. `"bounds"` anchors the title along the full bounds,
     * including axes, legends, and other reserved space.
     * `"margin"` aligns a title block to the outer edge of the
     * allocated margin. It requires a reserved title and a
     * nonnegative offset. Facet headers and dimension titles support only
     * `"group"` and `"bounds"`.
     *
     * __Default value:__ `"group"`
     */
    frame?: TitleFrame;

    /**
     * Maximum text width in pixels for inline titles, margin titles and
     * titles with a background. Stacked lines shorten independently.
     * Inline titles share one limit across both parts and the gap.
     * Text parallel to the frame edge also fits the available length.
     * Truncated text ends in an ellipsis if it fits.
     * @minimum 0
     */
    limit?: number;

    /**
     * Distance in pixels perpendicular to the plot edge, measured from the
     * outside of the box for titles with a background. Positive values move
     * the title outward and negative values move it inward. For margin
     * titles this sets the minimum gap to the guides.
     *
     * __Default value:__ `10`
     */
    offset?: number;

    /**
     * Reserve space outside the axes and legends. Set to `false` for an
     * overlay. A negative offset also suppresses reservation.
     *
     * __Default value:__ `true`
     */
    reserve?: boolean;

    /**
     * Z-order of the title relative to the view content.
     *
     * Values greater than `0` render after the view marks. Values less than or
     * equal to `0` render before the marks.
     *
     * __Default value:__ `1`
     */
    zindex?: number;

    /**
     * Side of the plot. Set to `"none"` to hide the heading and subtitle.
     *
     * __Default value:__ `"top"`
     */
    orient?: TitleOrient;

    // ---------- Shared Text Properties ----------
    /**
     * Horizontal text alignment for title text. One of `"left"`, `"center"`, or `"right"`.
     * Inline titles use `anchor` to position the pair and ignore `align`.
     */
    align?: Align;

    /**
     * Angle in degrees of title and subtitle text. Backgrounds, inline and margin
     * titles accept only constant angles of 0, -90 and 90. Margin titles
     * default to 0. Other titles default to -90 on the left, 90 on the right
     * and 0 above or below the plot.
     */
    angle?: number | ExprRef;

    /**
     * Vertical text baseline for title and subtitle text. One of `"alphabetic"` (default), `"top"`, `"middle"`, or `"bottom"`.
     * Inline titles always share an alphabetic baseline. Stacked titles with
     * a background and rotated stacked margin titles center each line
     * vertically in its measured space.
     */
    baseline?: Baseline;

    /**
     * Delta offset for title and subtitle text x-coordinate.
     * For inline titles and backgrounds, moves the whole block in screen pixels.
     */
    dx?: number;

    /**
     * Delta offset for title and subtitle text y-coordinate.
     * For inline titles and backgrounds, moves the whole block in screen pixels.
     */
    dy?: number;

    // ---------- Title Text ----------
    /**
     * Text color for title text.
     */
    color?: string | ExprRef;

    /**
     * Font name for title text.
     */
    font?: string;

    /**
     * Font size in pixels for title text.
     *
     * @minimum 0
     */
    fontSize?: number | ExprRef;

    /** Distance between title baselines in multiples of the font size. Defaults to 1.2. */
    lineHeight?: number | ExprRef;

    /**
     * Font style for title text.
     */
    fontStyle?: FontStyle;

    /**
     * Font weight for title text.
     * This can be either a string (e.g `"bold"`, `"normal"`) or a number (`100`, `200`, `300`, ..., `900` where `"normal"` = `400` and `"bold"` = `700`).
     */
    fontWeight?: FontWeight;

    // ---------- Subtitle Text ----------
    /**
     * Text color for subtitle text.
     */
    subtitleColor?: string | ExprRef;

    /**
     * Font name for subtitle text.
     */
    subtitleFont?: string;

    /**
     * Font size in pixels for subtitle text.
     *
     * @minimum 0
     */
    subtitleFontSize?: number | ExprRef;

    /** Distance between subtitle baselines in multiples of the subtitle font size. Defaults to 1.2. */
    subtitleLineHeight?: number | ExprRef;

    /**
     * Font style for subtitle text.
     */
    subtitleFontStyle?: FontStyle;

    /**
     * Font weight for subtitle text.
     * This can be either a string (e.g `"bold"`, `"normal"`) or a number (`100`, `200`, `300`, ..., `900` where `"normal"` = `400` and `"bold"` = `700`).
     */
    subtitleFontWeight?: FontWeight;

    /**
     * Gap in pixels between the heading and subtitle when both are visible.
     *
     * __Default value:__ `3`
     */
    subtitlePadding?: number;
}

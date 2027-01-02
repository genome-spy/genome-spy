/*!
 * Adapted from
 * https://github.com/vega/vega-lite/blob/master/src/scale.ts
 *
 * Copyright (c) 2015-2018, University of Washington Interactive Data Lab
 * All rights reserved.
 *
 * BSD-3-Clause License: https://github.com/vega/vega-lite/blob/master/LICENSE
 */

import { ChromosomalLocus, GenomeDefinition } from "./genome.js";
import { ExprRef } from "./parameter.js";

export type ScaleType =
    | "null"
    | "linear"
    | "log"
    | "pow"
    | "sqrt"
    | "symlog"
    | "identity"
    | "sequential"
    | "quantize"
    | "threshold"
    | "ordinal"
    | "point"
    | "band"
    | "index"
    | "locus";

export interface Scale {
    /**
     * Named styles supplying a range or scheme for color, fill or stroke.
     * The last mapping wins. A direct mapping overrides the styles.
     */
    style?: string | string[];

    /**
     * The name of the scale. Names are optional but allow the scales to be referenced and found with the API.
     */
    name?: string;

    /**
     * The type of scale. GenomeSpy follows the Vega-Lite scale model; the links below refer to the Vega-Lite documentation:
     *
     * 1) [**Continuous Scales**](https://vega.github.io/vega-lite/docs/scale.html#continuous) -- mapping continuous domains to continuous output ranges ([`"linear"`](https://vega.github.io/vega-lite/docs/scale.html#linear), [`"pow"`](https://vega.github.io/vega-lite/docs/scale.html#pow), [`"sqrt"`](https://vega.github.io/vega-lite/docs/scale.html#sqrt), [`"symlog"`](https://vega.github.io/vega-lite/docs/scale.html#symlog), [`"log"`](https://vega.github.io/vega-lite/docs/scale.html#log), [`"time"`](https://vega.github.io/vega-lite/docs/scale.html#time), [`"utc"`](https://vega.github.io/vega-lite/docs/scale.html#utc)).
     *
     * 2) [**Discrete Scales**](https://vega.github.io/vega-lite/docs/scale.html#discrete) -- mapping discrete domains to discrete ([`"ordinal"`](https://vega.github.io/vega-lite/docs/scale.html#ordinal)) or continuous ([`"band"`](https://vega.github.io/vega-lite/docs/scale.html#band) and [`"point"`](https://vega.github.io/vega-lite/docs/scale.html#point)) output ranges.
     *
     * 3) [**Discretizing Scales**](https://vega.github.io/vega-lite/docs/scale.html#discretizing) -- mapping continuous domains to discrete output ranges [`"bin-ordinal"`](https://vega.github.io/vega-lite/docs/scale.html#bin-ordinal), [`"quantile"`](https://vega.github.io/vega-lite/docs/scale.html#quantile), [`"quantize"`](https://vega.github.io/vega-lite/docs/scale.html#quantize) and [`"threshold"`](https://vega.github.io/vega-lite/docs/scale.html#threshold).
     *
     * GenomeSpy also provides [index](https://genomespy.app/docs/grammar/scale/#index-scale) and [locus](https://genomespy.app/docs/grammar/scale/#locus-scale) scales for sequence and genomic coordinates.
     *
     * __Default value:__ please see the [Vega-Lite scale type table](https://vega.github.io/vega-lite/docs/scale.html#type).
     */
    type?: ScaleType;

    /**
     * Genome assembly definition for locus scales.
     *
     * This can be:
     *
     * - A string reference to a named assembly (built-in or root-configured).
     * - An inline anonymous assembly that defines either `contigs` or `url`.
     *
     * If undefined, the default genome from the genome store is used.
     */
    assembly?: string | InlineLocusAssembly;

    /**
     * Boundaries before which to insert grouping gaps on positional band, point,
     * index, or locus scales. For band/point scales, list domain category values;
     * numeric categories are values, not ranks. Missing or first categories add
     * no gap. Index/locus cuts use numeric coordinates: 10 separates bands 9
     * and 10. `"chromosomes"` inserts gaps between the assembly's chromosomes.
     * Positions are deduplicated in domain order. An expression may return an
     * array or null.
     *
     * Constant null or an empty array completely disables grouping gaps.
     * __Default value:__ null.
     */
    gapPositions?:
        (string | number | boolean)[] | "chromosomes" | ExprRef | null;

    /**
     * Grouping gap width in CSS pixels, independent of zoom and device pixel
     * ratio. An expression may return a nonnegative number or null. Constant
     * zero or null completely disables grouping gaps.
     * With step-based sizing, gaps add to plot size while the base step stays
     * fixed. Band/point gaps do not support `round: true`. Nested categorical
     * offsets under a gapped band require an explicit offset range. On a
     * step-sized axis, gap expressions must be independent of the resulting
     * plot width or height.
     * __Default value:__ 6 when gapPositions is supplied, otherwise 0.
     */
    gapWidth?: number | ExprRef | null;

    /**
     * Customized domain values.
     *
     * For _quantitative_ fields, `domain` can take the form of a two-element array with minimum and maximum values. [Vega-Lite piecewise scales](https://vega.github.io/vega-lite/docs/scale.html#piecewise) can be created by providing a `domain` with more than two entries.
     *
     * For _ordinal_ and _nominal_ fields, `domain` can be an array that lists valid input values.
     *
     * For hand-authored locus scales, paste a one-based inclusive coordinate string
     * such as `"chr3:450,001-950,001"` directly into `domain`. For programmatic
     * use, supply an array of `{ chrom, pos }` objects with zero-based inclusive positions.
     *
     * A domain expression must return an array. Coordinate strings are literal only.
     * Array elements may also be expression references. All parameter names referenced by a scale,
     * including selection-domain parameters, resolve from the view that owns the scale resolution.
     * For a shared scale, declare controlling parameters on that owning composed view or an ancestor.
     *
     */
    domain?:
        | LocusIntervalString
        | ScalarDomain
        | ComplexDomain
        | SelectionDomainRef
        | ViewportDomainRef
        | ExprRef
        | DomainValueArray;

    /**
     * Inserts a single mid-point value into a two-element domain. The mid-point value must lie between the domain minimum and maximum values. This property can be useful for setting a midpoint for [Vega-Lite diverging color scales](https://vega.github.io/vega-lite/docs/scale.html#piecewise). The domainMid property is only intended for use with scales supporting continuous, piecewise domains.
     */
    domainMid?: number;

    /**
     * Sets the maximum value in the scale domain, overriding the `domain` property. This property is only intended for use with scales having continuous domains.
     */
    domainMax?: number;

    /**
     * Sets the minimum value in the scale domain, overriding the domain property. This property is only intended for use with scales having continuous domains.
     */
    domainMin?: number;

    /**
     * If true, reverses the order of the scale range.
     *
     * __Default value:__ `false`.
     */
    reverse?: boolean;

    /**
     * Controls whether domain updates are applied immediately or with a smooth
     * transition.
     *
     * Set this to `false` to apply domain updates immediately. The default is
     * `true`, except for domains that include `ExprRef`s, which default to
     * `false` unless overridden.
     *
     * __Default value:__ `true`, except `false` for `ExprRef`-driven domains.
     */
    domainTransition?: boolean;

    /**
     * The range of the scale. One of:
     *
     * - A string indicating a [pre-defined named scale range from Vega-Lite](https://vega.github.io/vega-lite/docs/scale.html#range-config) (e.g., example, `"symbol"`, or `"diverging"`).
     *
     * - For [Vega-Lite continuous scales](https://vega.github.io/vega-lite/docs/scale.html#continuous), two-element array indicating minimum and maximum values, or an array with more than two entries for specifying a [Vega-Lite piecewise scale](https://vega.github.io/vega-lite/docs/scale.html#piecewise). Array elements may also be expression references, which use the parameter scope of the view that owns the scale resolution.
     *
     * - For [Vega-Lite discrete](https://vega.github.io/vega-lite/docs/scale.html#discrete) and [Vega-Lite discretizing](https://vega.github.io/vega-lite/docs/scale.html#discretizing) scales, an array of desired output values. Array elements may also be expression references, which use the parameter scope of the view that owns the scale resolution.
     *
     * - For ordinal scales, an expression reference that returns a non-empty array of strings or finite numbers. The expression uses the same parameter scope as range entry expressions.
     *
     * __Notes:__
     *
     * 1) For color scales you can also specify a color [`scheme`](https://vega.github.io/vega-lite/docs/scale.html#scheme) instead of `range`.
     *
     * 2) Any directly specified `range` for `x` and `y` channels will be ignored. Range can be customized via the view's corresponding [Vega-Lite size](https://vega.github.io/vega-lite/docs/size.html) (`width` and `height`).
     */
    range?: (number | string | ExprRef)[] | string | ExprRef;

    // ordinal

    /**
     * A string indicating a color [Vega-Lite scheme](https://vega.github.io/vega-lite/docs/scale.html#scheme) name (e.g., `"category10"` or `"blues"`) or a [Vega-Lite scheme parameter object](https://vega.github.io/vega-lite/docs/scale.html#scheme-params).
     *
     * Discrete color schemes may be used with [Vega-Lite discrete](https://vega.github.io/vega-lite/docs/scale.html#discrete) or [Vega-Lite discretizing](https://vega.github.io/vega-lite/docs/scale.html#discretizing) scales. Continuous color schemes are intended for use with color scales.
     *
     * An expression reference can return the scheme name. The expression uses the parameter scope of the view that owns the scale resolution.
     *
     * For the full list of supported schemes, please refer to the [Vega Scheme](https://vega.github.io/vega/docs/schemes/#reference) reference.
     */
    scheme?: string | SchemeParams | ExprRef;

    /**
     * The alignment of the steps within the scale range.
     *
     * This value must lie in the range `[0,1]`. A value of `0.5` indicates that the steps should be centered within the range. A value of `0` or `1` may be used to shift the bands to one side, say to position them adjacent to an axis.
     *
     * __Default value:__ `0.5`
     */
    align?: number;

    /**
     * An array of bin boundaries over the scale domain. If provided, axes and legends will use the bin boundaries to inform the choice of tick marks and text labels.
     */
    bins?: number[];

    /**
     * If `true`, rounds numeric output values to integers. This can be helpful for snapping to the pixel grid.
     *
     * __Default value:__ `false`.
     */
    round?: boolean;

    /**
     * For _[Vega-Lite continuous](https://vega.github.io/vega-lite/docs/scale.html#continuous)_ scales, expands the scale domain to accommodate the specified number of pixels on each of the scale range. The scale range must represent pixels for this parameter to function as intended. Padding adjustment is performed prior to all other adjustments, including the effects of the `zero`, `nice`, `domainMin`, and `domainMax` properties.
     *
     * For _[Vega-Lite band](https://vega.github.io/vega-lite/docs/scale.html#band)_ scales, shortcut for setting `paddingInner` and `paddingOuter` to the same value.
     *
     * For _[Vega-Lite point](https://vega.github.io/vega-lite/docs/scale.html#point)_ scales, alias for `paddingOuter`.
     *
     * Band and index scales accept expressions. When any padding value is an
     * expression, explicit `paddingInner` and `paddingOuter` override `padding`.
     *
     * __Default value:__ For _continuous_ scales, derived from the [Vega-Lite scale config](https://vega.github.io/vega-lite/docs/scale.html#config)'s `continuousPadding`.
     * For _band and point_ scales, see `paddingInner` and `paddingOuter`. By default, Vega-Lite sets padding such that _width/height = number of unique values * step_.
     *
     * @minimum 0
     */
    padding?: number | ExprRef;

    /**
     * The inner padding (spacing) within each band step of band scales, as a fraction of the step size. This value must lie in the range [0,1].
     *
     * For point scale, this property is invalid as point scales do not have internal band widths (only step sizes between bands).
     *
     * Band and index scales accept expressions.
     *
     * __Default value:__ derived from the [Vega-Lite scale config](https://vega.github.io/vega-lite/docs/scale.html#config)'s `bandPaddingInner`.
     *
     * @minimum 0
     * @maximum 1
     */
    paddingInner?: number | ExprRef;

    /**
     * The outer padding (spacing) at the ends of the range of band and point scales,
     * as a fraction of the step size. This value must lie in the range [0,1].
     *
     * Band and index scales accept expressions.
     *
     * __Default value:__ derived from the [Vega-Lite scale config](https://vega.github.io/vega-lite/docs/scale.html#config)'s `bandPaddingOuter` for band scales and `pointPadding` for point scales.
     * By default, Vega-Lite sets outer padding such that _width/height = number of unique values * step_.
     *
     * @minimum 0
     * @maximum 1
     */
    paddingOuter?: number | ExprRef;

    // typical
    /**
     * If `true`, values that exceed the data domain are clamped to either the minimum or maximum range value
     *
     * __Default value:__ derived from the [Vega-Lite scale config](https://vega.github.io/vega-lite/docs/config.html#scale-config)'s `clamp` (`true` by default).
     */
    clamp?: boolean;

    /**
     * Extending the domain so that it starts and ends on nice round values. This method typically modifies the scale’s domain, and may only extend the bounds to the nearest round value. Nicing is useful if the domain is computed from data and may be irregular. For example, for a domain of _[0.201479…, 0.996679…]_, a nice domain might be _[0.2, 1.0]_.
     *
     * For quantitative scales such as linear, `nice` can be either a boolean flag or a number. If `nice` is a number, it will represent a desired tick count. This allows greater control over the step size used to extend the bounds, guaranteeing that the returned ticks will exactly cover the domain.
     *
     * __Default value:__ `true` for unbinned _quantitative_ fields; `false` otherwise.
     *
     */
    nice?: boolean | number | { interval: string; step: number };

    /**
     * The logarithm base of the `log` scale (default `10`).
     */
    base?: number;

    /**
     * The exponent of the `pow` scale.
     */
    exponent?: number;

    /**
     * A constant determining the slope of the symlog function around zero. Only used for `symlog` scales.
     *
     * __Default value:__ `1`
     */
    constant?: number;

    /**
     * If `true`, ensures that a zero baseline value is included in the scale domain.
     *
     * __Default value:__ `true` for x and y channels if the quantitative field is not binned and no custom `domain` is provided; `false` otherwise.
     *
     * __Note:__ Log scales do not support `zero`.
     */
    zero?: boolean;

    /**
     * The interpolation method for range values. By default, a general interpolator for numbers, dates, strings and colors (in HCL space) is used. For color ranges, this property allows interpolation in alternative color spaces. Legal values include `rgb`, `hsl`, `hsl-long`, `lab`, `hcl`, `hcl-long`, `cubehelix` and `cubehelix-long` ('-long' variants use longer paths in polar coordinate spaces). If object-valued, this property accepts an object with a string-valued _type_ property and an optional numeric _gamma_ property applicable to rgb and cubehelix interpolators. For more, see the [d3-interpolate documentation](https://github.com/d3/d3-interpolate).
     *
     * __Default value:__ `hcl`
     */
    interpolate?: ScaleInterpolate | ScaleInterpolateParams;

    /**
     * Enable interactive zooming and panning on a positional scale. Band and
     * point scales accept a boolean and navigate their scale viewport while
     * retaining the full categorical domain. Continuous scales also accept
     * zoom extent options.
     *
     * __Default value:__ `true` for index and locus scales; `false` otherwise.
     */
    zoom?: boolean | ZoomParams;

    /**
     * Initial and reset scale viewport for positional band or point scales,
     * expressed as a half-open rank interval. Fractional endpoints allow smooth
     * navigation. Intervals narrower than one category expand around their
     * midpoint to span one category. The categorical domain retains its
     * membership and order.
     * Categorical zoom uses boolean `zoom` and is bounded by the full domain.
     *
     * This scale viewport differs from a layout viewport, which scrolls
     * already-laid-out content using `viewportWidth` or `viewportHeight`.
     *
     * __Default value:__ `null`, fitting all categories.
     */
    viewport?: [number, number] | null;

    /**
     * The offset added to data values when formatting tick labels on index and
     * locus scales. This property does not transform data values.
     *
     * __Default value:__ `0`
     */
    numberingOffset?: number;
}

export type InlineLocusAssembly = GenomeDefinition;

export type DomainValue = number | string | boolean | ExprRef;

export type DomainValueArray = DomainValue[];

export interface SelectionDomainRef {
    /**
     * Name of an interval selection parameter that provides the domain.
     * The name resolves from the view that owns the scale resolution.
     */
    param: string;

    /**
     * Initial configured domain for the linked scale when the linked interval
     * selection is empty.
     *
     * Only supported when the linked scale is zoomable. On locus scales, spec
     * authors can paste a one-based inclusive range such as `"chr3:1-100"`.
     * For programmatic use, supply zero-based inclusive endpoint objects.
     *
     * Clearing the linked interval selection resets the domain to the normal
     * default/data-derived domain instead of restoring `initial`.
     */
    initial?: ScalarDomain | ComplexDomain | LocusIntervalString;

    /**
     * Selection interval channel to use.
     *
     * If omitted, GenomeSpy infers the channel from the scale channel when
     * possible (e.g., `x` -> `x`, `x2` -> `x`, `y` -> `y`, `y2` -> `y`).
     */
    encoding?: "x" | "y";
}

export interface ViewportDomainRef {
    /**
     * Derives the domain from data in the current positional viewport.
     *
     * The domain is updated shortly after navigation pauses. Normal
     * data-derived domain options, such as `zero` and `nice`, still apply.
     */
    source: "viewport";

    /**
     * Determines which positional values contribute to the domain.
     * `"intersect"` includes intervals that overlap the viewport. `"contain"`
     * requires both endpoints to be inside it, including its boundaries.
     * Points use inclusive boundaries in either mode. Encoded values are tested
     * before applying band placement or pixel offsets.
     *
     * __Default value:__ `"intersect"`.
     */
    mode?: "intersect" | "contain";
}

export interface SchemeParams {
    /**
     * A color scheme name or an expression reference that returns the name.
     *
     * For the full list of supported schemes, please refer to the [Vega Scheme](https://vega.github.io/vega/docs/schemes/#reference) reference.
     */
    name: string | ExprRef;

    /**
     * The extent of the color range to use. For example `[0.2, 1]` will rescale the color scheme such that color values in the range _[0, 0.2)_ are excluded from the scheme.
     */
    extent?: number[];

    /**
     * The number of colors to use in the scheme. This can be useful for scale types such as `"quantize"`, which use the length of the scale range to determine the number of discrete bins for the scale domain.
     */
    count?: number;
}

export type ScaleInterpolate =
    | "rgb"
    | "lab"
    | "hcl"
    | "hsl"
    | "hsl-long"
    | "hcl-long"
    | "cubehelix"
    | "cubehelix-long";

export interface ScaleInterpolateParams {
    type: "rgb" | "cubehelix" | "cubehelix-long";
    gamma?: number;
}

export type NumericDomain = number[];

export type ScalarDomain = NumericDomain | string[] | boolean[];

/**
 * A complex domain that needs to be converted into a scalar domain before it
 * is assigned to a scale.
 */
export type ComplexDomain = ChromosomalLocus[];

/**
 * A literal genome-browser interval for spec authors, such as `"chr3:1-100"`.
 * Positions are one-based and inclusive. For programmatic use, supply an array
 * of zero-based inclusive endpoint objects instead.
 */
export type LocusIntervalString = string;

export interface ZoomParams {
    /**
     * The boundaries that limit zoom and pan interactions on continuous scales.
     * Band and point scales use the full categorical domain as their bounds
     * and accept only a boolean `zoom` property.
     *
     * A domain array sets explicit boundaries. `"data"` derives the boundaries
     * from the data that contributes to the scale domain. For index and
     * quantitative scales, `"unbounded"` allows zooming and panning without
     * fixed boundaries. Locus scales do not support unbounded zoom.
     *
     * On locus scales, spec authors can also paste a one-based inclusive range
     * such as `"chr3:1-100"`. The keywords `"data"` and `"unbounded"` take
     * precedence over chromosome names. Use endpoint objects for chromosomes
     * with those names and for programmatic use.
     *
     * With an unbounded extent, the initial scale domain is used as the
     * reference for the `zoomLevel()` expression helper and its
     * channel-specific form, such as `zoomLevel("x")`.
     *
     * __Default value:__ The initial scale domain, except the whole genome for
     * locus scales.
     */
    extent?:
        | ScalarDomain
        | ComplexDomain
        | "data"
        | "unbounded"
        | LocusIntervalString;
}

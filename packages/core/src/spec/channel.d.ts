/*!
 * Partially based on
 * https://github.com/vega/vega-lite/blob/master/src/channeldef.ts
 *
 * Copyright (c) 2015-2018, University of Washington Interactive Data Lab
 * All rights reserved.
 *
 * BSD-3-Clause License: https://github.com/vega/vega-lite/blob/master/LICENSE
 */

import { ExprRef, CategorySelectionChannel } from "./parameter.js";
import { Scale } from "./scale.js";
import { GenomeAxis } from "./axis.js";
import { Legend } from "./legend.js";
import { Title } from "./title.js";

// TODO: Rename Scalar to PrimitiveValue
export type Scalar = string | number | boolean;
export type Value = Scalar | ExprRef | null;

export type FieldName = string;
export type Field = FieldName;

export type PrimaryPositionalChannel = "x" | "y";
export type SecondaryPositionalChannel = "x2" | "y2";

export type RibbonEndChannel = "xEnd" | "x2End" | "yEnd" | "y2End";

export type PositionalChannel =
    PrimaryPositionalChannel | SecondaryPositionalChannel | RibbonEndChannel;

export type OffsetChannel = "xOffset" | "yOffset";
export type SecondaryOffsetChannel = "x2Offset" | "y2Offset";

// Remember to updata the type guard when adding channels!
export type ChannelWithScale =
    | PositionalChannel
    | OffsetChannel
    | SecondaryOffsetChannel
    | "color"
    | "fill"
    | "stroke"
    | "opacity"
    | "fillOpacity"
    | "strokeOpacity"
    | "strokeWidth"
    | "size"
    | "shape"
    | "direction"
    | "angle"
    | "dx"
    | "dy";

export type NonPositionalChannelWithScale = Exclude<
    ChannelWithScale,
    PositionalChannel | "direction"
>;

export type ChannelWithoutScale =
    | "uniqueId"
    | "search"
    | "retain"
    | "text"
    | "tooltip"
    | "key"
    | "order"
    | "semanticScore"
    | "uniqueId"
    | "sample";

export type Channel = ChannelWithScale | ChannelWithoutScale;

/** A category field whose values are used as facet labels. */
export interface FacetFieldDef extends FieldDefBase {
    /**
     * Categories to display, including empty cells. An expression reference
     * can supply a reactive category array. Values outside the domain have no cells.
     *
     * __Default value:__ Categories found in the input data.
     */
    domain?: Scalar[] | ExprRef;

    /**
     * A shared title for this facet dimension. A string uses the regular view
     * title style; an object supports view-title placement and styling.
     * Row titles default to the left, and column titles to the top.
     * Set to `null` to hide the title.
     *
     * __Default value:__ The field name.
     */
    title?: string | Title | null;

    /**
     * Category order. An array places listed values first, followed by unlisted
     * values in domain or input order. Sorting does not add cells.
     *
     * __Default value:__ Domain order when `domain` is specified; otherwise `"ascending"`.
     */
    sort?: "ascending" | "descending" | Scalar[];

    /** Category label options. `null` hides labels and the field title, reclaiming their space. */
    header?: FacetHeader | null;
}

/**
 * Category labels use view-title placement and styling properties. Defaults
 * are 12-pixel centered text above columns and rotated -90 degrees beside rows,
 * with a 9-pixel offset and at least 18 pixels of reserved header space.
 */
export interface FacetHeader extends Pick<
    Title,
    | "style"
    | "orient"
    | "anchor"
    | "offset"
    | "reserve"
    | "zindex"
    | "align"
    | "angle"
    | "baseline"
    | "dx"
    | "dy"
    | "color"
    | "font"
    | "fontSize"
    | "lineHeight"
    | "fontStyle"
    | "fontWeight"
> {
    frame?: "group" | "bounds";

    /**
     * Whether category labels are shown. Hidden labels reserve no space.
     *
     * __Default value:__ `true`
     */
    labels?: boolean;

    /**
     * D3 number format for numeric category labels, for example `".1f"` or
     * `",.0f"`. String and boolean categories retain their original labels.
     */
    format?: string;
}

// TODO: Belongs to "guide"
export interface TitleMixins {
    /**
     * A title for the field. If `null`, the title will be removed.
     */
    title?: string | null;
}

export interface BandMixins {
    /**
     * Relative position on band scale. For example, the marks will be positioned at the beginning of the band if set to `0`, and at the middle of the band if set to `0.5`.
     *
     * @minimum 0
     * @maximum 1
     */
    // TODO: rename to bandPosition: https://github.com/vega/vega-lite/pull/7190
    // bandPosition?: number;
    band?: number;
}

export interface FormatMixins {
    /**
     * When used with the default `"number"` format type, the text formatting pattern for labels of guides (axes, legends, headers) and text marks.
     *
     * - If the format type is `"number"` (e.g., for quantitative fields), this is D3's [number format pattern](https://github.com/d3/d3-format#locale_format).
     *
     * See the [Vega-Lite format documentation](https://vega.github.io/vega-lite/docs/format.html) for more examples.
     */
    format?: string;
}

export type StringDatumDef = DatumDef & FormatMixins;

export type Type = "quantitative" | "ordinal" | "nominal" | "index" | "locus";

export type TypeForShape = "ordinal" | "nominal";

export interface TypeMixins<T extends Type> {
    type: T;
}

export interface FieldDefBase {
    /**
     * A description of the encoded field. Can be used for documentation and
     * to explain the meaning of the channel mapping.
     */
    description?: string;

    /**
     * __Required.__ A string defining the name of the field from which to pull a data value.
     *
     * __See also:__ [`field`](https://genomespy.app/docs/grammar/mark/#field) documentation.
     *
     * __Notes:__
     * 1)  Dots (`.`) and brackets (`[` and `]`) can be used to access nested objects (e.g., `"field": "foo.bar"` and `"field": "foo['bar']"`).
     * If field names contain dots or brackets but are not nested, you can use `\\` to escape dots and brackets (e.g., `"a\\.b"` and `"a\\[0\\]"`).
     * See more details about escaping in the [Vega-Lite field documentation](https://vega.github.io/vega-lite/docs/field.html).
     */
    field?: string;
}

export type FieldDef<T extends Type = Type> =
    SecondaryFieldDef | TypedFieldDef<T>;

export type TypedFieldDef<T extends Type = Type> = FieldDefBase &
    TitleMixins &
    TypeMixins<T>;

type DirectScaleDef = { scale: null; type?: Type };

type EncodingScaleDef<T extends Type> =
    | (TypeMixins<T> & ScaleMixins)
    | (Type extends T ? DirectScaleDef & Omit<ScaleMixins, "scale"> : never);

export type ScaleFieldDef<T extends Type> = FieldDefBase &
    TitleMixins &
    EncodingScaleDef<T> &
    DomainContributionMixins;

export type FieldDefWithoutScale = FieldDefBase & TitleMixins;
export type KeyDef = FieldDefWithoutScale | FieldDefWithoutScale[];
export type SearchDef = FieldDefWithoutScale | FieldDefWithoutScale[];

type RetainFieldDef = FieldDefWithoutScale & { field: string };

/** @minItems 1 */
type RetainFieldList = RetainFieldDef[];

export type RetainDef = RetainFieldDef | RetainFieldList | "*" | null;

export interface ScaleMixins {
    /**
     * An object defining properties of the channel's scale, which is the function that transforms values in the data domain (numbers, dates, strings, etc) to visual values (pixels, colors, sizes) of the encoding channels.
     *
     * If `null`, the scale will be [disabled and the data value will be directly encoded](https://genomespy.app/docs/grammar/scale/).
     *
     * __Default value:__ If undefined, default [scale properties](https://genomespy.app/docs/grammar/scale/) are applied.
     *
     * __See also:__ [`scale`](https://genomespy.app/docs/grammar/scale/) documentation.
     */
    scale?: Scale | null;

    /**
     * An alternative channel for scale resolution.
     *
     * This is mainly for internal use and allows using `color` channel to resolve `fill` and `stroke` channels under certain circumstances.
     *
     * @internal
     */
    resolutionChannel?: ChannelWithScale;
}

export interface DomainContributionMixins {
    /**
     * Whether the field or evaluated expr should be excluded from the scale's domain.
     * Prefer the view-level `domainInert` when an entire subtree should be excluded.
     *
     * **Default value:** `false`
     *
     * @internal
     */
    domainInert?: boolean;
}

export interface ValueDefBase<V extends Value = Scalar> {
    /**
     * A constant value in visual domain (e.g., `"red"` / `"#0099ff"`, values between `0` to `1` for opacity).
     */
    value: V | ExprRef;

    /**
     * A description of the encoded value. Can be used for documentation and
     * to explain the meaning of the channel mapping.
     */
    description?: string;
}

export type ValueDef<V extends Value = Scalar> = ValueDefBase<V> & TitleMixins;

export interface DatumDef<V extends Scalar | ExprRef = Scalar | ExprRef>
    extends Partial<TypeMixins<Type>>, BandMixins, ScaleMixins, TitleMixins {
    /**
     * A description of the encoded datum. Can be used for documentation and
     * to explain the meaning of the channel mapping.
     */
    description?: string;

    /**
     * A constant value in data domain.
     */
    datum?: V;
}

export interface ExprDef
    extends Partial<TypeMixins<Type>>, BandMixins, TitleMixins {
    /**
     * A description of the encoded expression. Can be used for documentation
     * and to explain the meaning of the channel mapping.
     */
    description?: string;

    /**
     *  An expression. Properties of the data can be accessed through the `datum` object.
     */
    expr: string;
}

/**
 * Field definition of a mark property, which can contain a legend.
 */
export type MarkPropFieldDef<T extends Type = Type> = ScaleFieldDef<T> &
    LegendMixins &
    FormatMixins;

export type MarkPropExprDef<T extends Type = Type> = Omit<ExprDef, "type"> &
    EncodingScaleDef<T> &
    DomainContributionMixins &
    TitleMixins &
    LegendMixins;

export type MarkPropDatumDef<T extends Type> = LegendMixins &
    ScaleDatumDef &
    TypeMixins<T>;

/**
 * An object defining properties of the legend.
 * If `null`, the legend for the encoding channel will be removed.
 *
 * __Default value:__ If undefined, default [legend properties](https://genomespy.app/docs/grammar/legend/#properties) are applied.
 *
 * __See also:__ [`legend`](https://genomespy.app/docs/grammar/legend/) documentation.
 */
export interface LegendMixins {
    /**
     * Legend properties for the encoding channel. If `null`, the legend for
     * the channel is removed. If an object is provided, a legend is created
     * even when legends are disabled by default in the config.
     *
     * __Default value:__ If undefined, configured legend defaults are applied.
     */
    legend?: Legend | null;
}

export type ConditionalTemplate =
    FieldDef<any> | DatumDef | ValueDef<any> | ExprRef | NeighborPositionDef;

export type Conditional<CD extends ConditionalTemplate> =
    ConditionalParameter<CD> | ConditionalTest<CD>;

type SelectionFieldTarget = { field: FieldName };
type CategoryProjectionTarget = CategorySelectionChannel | SelectionFieldTarget;

// Source of ParameterPredicate: https://github.com/vega/vega-lite/blob/main/src/predicate.ts
export interface ParameterPredicate {
    /**
     * Filter using a parameter name.
     */
    param: string;

    /**
     * Bind selection components to inputs of this consuming mark.
     * For example, `{ "x": "x2" }` tests the selected x interval against x2
     * alone. Use `{ "x": { "field": "rna_x" } }` to test a raw quantitative
     * field in the consuming mark's rows, independent of its position. Use
     * `"source"` to infer those fields from the single view that declares the
     * quantitative positional brush. An explicit mapping must cover every
     * selected component.
     * Category components can map to a categorical channel or directly to a
     * field, for example `{ "x": { "field": "cell_type" } }`.
     * Numeric color, fill, and stroke intervals map to unconditional quantitative
     * color inputs; omitted mappings use the same channel in this view.
     * This mapping does not change the stored selection component or values.
     */
    project?:
        | "source"
        | {
              x?: "x" | "x2" | SelectionFieldTarget;
              y?: "y" | "y2" | SelectionFieldTarget;
          }
        | { x: CategoryProjectionTarget }
        | { y: CategoryProjectionTarget }
        | { color: CategoryProjectionTarget }
        | { fill: CategoryProjectionTarget }
        | { stroke: CategoryProjectionTarget }
        | { shape: CategoryProjectionTarget };

    /**
     * For selection parameters, the predicate of empty selections returns true by default.
     * Override this behavior, by setting this property `empty: false`.
     */
    empty?: boolean;
}

/** Selection predicates may be combined under a condition's `test` property. */
export type SelectionPredicateOperand =
    | ParameterPredicate
    | {
          and: [SelectionPredicateOperand, ...SelectionPredicateOperand[]];
          or?: never;
          not?: never;
          param?: never;
      }
    | {
          or: [SelectionPredicateOperand, ...SelectionPredicateOperand[]];
          and?: never;
          not?: never;
          param?: never;
      }
    | {
          not: SelectionPredicateOperand;
          and?: never;
          or?: never;
          param?: never;
      };

/** A flat union of named selection parameters used by a conditional encoding. */
export interface SelectionUnionTest {
    param: {
        /** Names of selections joined with OR. Must contain at least one name. */
        or: [string, ...string[]];
    };

    /**
     * Whether the test matches when every selection in the group is empty.
     *
     * __Default value:__ `true`
     */
    empty?: boolean;
}

/** Reference to a named selection predicate in the consuming unit view. */
export interface NamedSelectionPredicateRef {
    ref: string;
}

/** A selection test; definitions cannot refer to other named predicates. */
export type SelectionPredicateDefinition =
    SelectionPredicateOperand | SelectionUnionTest;

/** A structured selection predicate for a conditional encoding. */
export interface TestPredicate {
    test: SelectionPredicateDefinition | NamedSelectionPredicateRef;
    empty?: never;
    param?: never;
}

/** A selection condition used by the restricted instance-order encoding. */
export type OrderCondition =
    | (ParameterPredicate & { value: number })
    | (TestPredicate & { value: number });

/**
 * Draw-order levels for instances in one logical mark. The lower level is
 * drawn first and the higher level last. Only selection conditions and finite
 * numeric values are supported.
 */
export interface OrderDef {
    /** Selection condition that determines the matching level. */
    condition?: OrderCondition;

    /** Fallback level, or the sole level when `condition` is omitted. */
    value: number;
}

export type ConditionalParameter<CD extends ConditionalTemplate> =
    ParameterPredicate & CD;

export type ConditionalTest<CD extends ConditionalTemplate> = TestPredicate &
    CD;

export interface ConditionValueDefMixins<V extends Value = Value> {
    /**
     * One or more value definition(s) with [a parameter](https://genomespy.app/docs/grammar/conditional-encoding/).
     *
     * __Note:__ A field definition's `condition` property can only contain [conditional value definitions](https://genomespy.app/docs/grammar/conditional-encoding/)
     * since GenomeSpy only allows at most one encoded field per encoding channel.
     */
    condition?: Conditional<ValueDef<V>> | Conditional<ValueDef<V>>[];
}

/**
 * A FieldDef with Condition<ValueDef>
 * {
 *   condition: {value: ...},
 *   field: ...,
 *   ...
 * }
 */
export type FieldOrDatumDefWithCondition<
    F extends FieldDef<any> | DatumDef<any> = FieldDef<any> | DatumDef<any>,
    V extends Value = Value,
> = F & ConditionValueDefMixins<V | ExprRef>;

/**
 * @minProperties 1
 */
export type ValueDefWithCondition<
    V extends Value = Value,
    T extends Type = Type,
> = Partial<ValueDef<V | ExprRef>> & {
    /**
     * A field definition or one or more value definition(s) with a parameter predicate.
     */
    condition?:
        | Conditional<MarkPropFieldDef<T>>
        | Conditional<ScaleDatumDef>
        | Conditional<MarkPropExprDef<T>>
        | Conditional<ValueDef<V | ExprRef>>
        | Conditional<ValueDef<V | ExprRef>>[];
};

export type MarkPropFieldOrDatumOrExprDef<T extends Type = Type> =
    MarkPropFieldDef<T> | MarkPropDatumDef<T> | MarkPropExprDef<T>;

export type MarkPropDef<V extends Value, T extends Type = Type> =
    | FieldOrDatumDefWithCondition<MarkPropFieldDef<T>, V>
    | FieldOrDatumDefWithCondition<ScaleDatumDef, V>
    | MarkPropExprDef<T>
    | ValueDefWithCondition<V, T>;

export type ColorDef = MarkPropDef<string | null>;

export type SecondaryFieldDef = FieldDefBase &
    TitleMixins &
    DomainContributionMixins;

export type NumericValueDef = ValueDef<number>;

export type ScaleDatumDef = ScaleMixins & DatumDef & DomainContributionMixins;

export type PositionDatumDefBase = Omit<
    ScaleDatumDef,
    "type" | "scale" | "resolutionChannel"
> &
    EncodingScaleDef<Type>;

export type PositionFieldDef = PositionFieldDefBase & PositionMixins;

export type PositionDatumDef = PositionDatumDefBase & PositionMixins;

export type PositionExprDef = Omit<ExprDef, "type"> &
    PositionMixins &
    (TypeMixins<Type> | DirectScaleDef) &
    DomainContributionMixins;

export type PositionValueDef = NumericValueDef;

export interface PositionMixins extends BandMixins {
    /**
     * An object defining properties of axis's gridlines, ticks and labels.
     * If `null`, the axis for the encoding channel will be removed.
     *
     * __Default value:__ If undefined, default [axis properties](https://genomespy.app/docs/grammar/axis/#properties) are applied.
     *
     * __See also:__ [`axis`](https://genomespy.app/docs/grammar/axis/) documentation.
     */
    axis?: GenomeAxis | null;
}

export type PositionFieldDefBase = ScaleFieldDef<Type>;

export interface ChromPosDefBase extends BandMixins {
    /**
     * A description of the encoded position. Can be used for documentation and
     * to explain the meaning of the channel mapping.
     */
    description?: string;

    /**
     * The field having the chromosome or contig.
     */
    chrom: FieldName;

    /**
     * The field having an intra-chromosomal position.
     */
    pos?: FieldName;

    /**
     * An offset or offsets that allow for adjusting the numbering base. The offset
     * is subtracted from the positions.
     *
     * GenomeSpy uses internally zero-based indexing with half-open intervals.
     * UCSC-based formats (BED, etc.) generally use this scheme. However, for example,
     * VCF files use one-based indexing and must be adjusted by setting the offset to
     * `1`.
     *
     * **Default:** `0`
     */
    offset?: number;
}

export type SecondaryChromPosDef = ChromPosDefBase &
    TitleMixins &
    PositionMixins &
    DomainContributionMixins;

export type ChromPosDef = SecondaryChromPosDef &
    TypeMixins<"locus"> &
    ScaleMixins;

/** A regular grid dimension used for positioning a raster tile. */
export type RasterDimensionDef = Omit<PositionFieldDef, "field" | "type"> & {
    dimension: string;
    type: "locus" | "index" | "quantitative";
};

/** Read the neighboring plot's primary scale without contributing a domain or axis. */
export interface NeighborScale {
    /** Use above or below for x in a vertical concat, left or right for y in a horizontal concat. */
    neighbor: "above" | "below" | "left" | "right";
}

type NeighborPositionDef = BandMixins &
    Pick<FieldDefBase, "description"> & {
        scale: NeighborScale;
        type?: Type;
    } & (
        | { field: string }
        | ChromPosDefBase
        | { datum: Scalar | ExprRef }
        | Pick<ExprDef, "expr">
    );

export type PositionDef =
    | NeighborPositionDef
    | PositionFieldDef
    | RasterDimensionDef
    | ChromPosDef
    | PositionDatumDef
    | PositionExprDef
    | PositionValueDef;

/** An interval boundary using its attachment's coordinate system. */
export type RibbonEndDef =
    | SecondaryFieldDef
    | ChromPosDefBase
    | Pick<DatumDef, "datum">
    | Pick<ExprDef, "expr">
    | PositionValueDef;

export type Position2Def =
    | NeighborPositionDef
    | (SecondaryFieldDef & BandMixins)
    | SecondaryChromPosDef
    | (ScaleDatumDef & BandMixins)
    | (ExprDef & BandMixins & DomainContributionMixins)
    | PositionValueDef;

export type NumericMarkPropDef = MarkPropDef<number>;

/**
 * A pixel-valued offset of a primary positional channel.
 */
export type OffsetDef = NumericMarkPropDef | MarkPropExprDef;

/** An offset using the primary offset channel's scale, or an unscaled pixel value. */
export type SecondaryOffsetDef =
    | (SecondaryFieldDef & BandMixins)
    | (Omit<DatumDef, "scale" | "resolutionChannel" | "type"> & BandMixins)
    | (ExprDef & BandMixins & DomainContributionMixins)
    | NumericValueDef;

export type ShapeDef = MarkPropDef<string | null, TypeForShape>;

export type ArrowDirection = "forward" | "reverse" | "both" | "none";

export type DirectionDef =
    | (ScaleFieldDef<TypeForShape> & FormatMixins)
    | (ScaleDatumDef & TypeMixins<TypeForShape>)
    | ValueDef<ArrowDirection>;

export type StringFieldDef = FieldDef<Type> & FormatMixins;

export type TextDef =
    StringFieldDef | StringDatumDef | ExprDef | ValueDef<string>; // TODO: Conditions

export type TooltipDef = TextDef | TextDef[] | null;

export type ChannelDef = Exclude<
    Encoding[keyof Encoding],
    FieldDefWithoutScale[] | TextDef[] | "*"
>;

// TODO: Does this make sense?
export type ChannelDefWithScale = ScaleMixins &
    TypeMixins<Type> &
    DomainContributionMixins &
    TitleMixins &
    Partial<FormatMixins> & {
        axis?: GenomeAxis | null;
    };

export interface XIndexDef {
    /**
     * Builds and index for efficient rendering of subsets of the data. This
     * setting is useful when rendering large amounts of data and often
     * only a small subset of the data is visible. An example of such a
     * situation is a scatter plot spanning the whole genome.
     *
     * This setting implicitly sorts the data by the field assigned
     * on the `x` channel.
     */
    buildIndex?: boolean;
}

export interface Encoding {
    /**
     * X coordinates of the marks.
     *
     * The `value` of this channel can be a number between zero and one.
     */
    x?: (PositionDef & XIndexDef) | null;

    /**
     * Y coordinates of the marks.
     *
     * The `value` of this channel can be a number between zero and one.
     */
    y?: PositionDef | null;

    /**
     * X2 coordinates of the marks.
     *
     * The `value` of this channel can be a number between zero and one.
     */
    x2?: Position2Def | null;

    /**
     * Y2 coordinates of the marks.
     *
     * The `value` of this channel can be a number between zero and one.
     */
    y2?: Position2Def | null;

    /** End of the source interval on a vertical ribbon. Uses the x scale. */
    xEnd?: RibbonEndDef | null;

    /** End of the target interval on a vertical ribbon. Uses the x2 scale. */
    x2End?: RibbonEndDef | null;

    /** End of the source interval on a horizontal ribbon. Uses the y scale. */
    yEnd?: RibbonEndDef | null;

    /** End of the target interval on a horizontal ribbon. Uses the y2 scale. */
    y2End?: RibbonEndDef | null;

    /**
     * Horizontal offset from the encoded x position, in logical pixels.
     */
    xOffset?: OffsetDef | null;

    /**
     * Vertical offset from the encoded y position, in logical pixels.
     */
    yOffset?: OffsetDef | null;

    /** Horizontal displacement of x2, using the xOffset scale for data values. */
    x2Offset?: SecondaryOffsetDef | null;

    /** Vertical displacement of y2, using the yOffset scale for data values. */
    y2Offset?: SecondaryOffsetDef | null;

    /**
     * Legacy horizontal pixel offset for point marks.
     *
     * @deprecated Use `xOffset` instead.
     */
    dx?: NumericMarkPropDef | MarkPropExprDef;

    /**
     * Legacy vertical pixel offset for point marks. Positive values move in
     * the opposite direction from `yOffset`.
     *
     * @deprecated Use `yOffset` instead.
     */
    dy?: NumericMarkPropDef | MarkPropExprDef;

    /**
     * Orders instances within this logical mark. The supported form has one
     * selection condition with a finite numeric value and a finite numeric
     * fallback. Lower levels draw first; equal or constant levels are inert.
     */
    order?: OrderDef;

    /**
     * Color of the marks – either fill or stroke color based on  the `filled` property of mark definition.
     *
     * _Note:_
     * 1) For fine-grained control over both fill and stroke colors of the marks, please use the `fill` and `stroke` channels. The `fill` or `stroke` encodings have higher precedence than `color`, thus may override the `color` encoding if conflicting encodings are specified.
     * 2) See the [GenomeSpy scale documentation](https://genomespy.app/docs/grammar/scale/) for more information about customizing color schemes.
     */
    color?: ColorDef;

    /**
     * Fill color of the marks.
     *
     * _Note:_ The `fill` encoding has higher precedence than `color`, thus may override the `color` encoding if conflicting encodings are specified.
     */
    fill?: ColorDef;

    /**
     * Stroke color of the marks.
     *
     * _Note:_ The `stroke` encoding has higher precedence than `color`, thus may override the `color` encoding if conflicting encodings are specified.
     */

    stroke?: ColorDef;

    /**
     * Opacity of the marks.
     */
    opacity?: NumericMarkPropDef;

    /**
     * Fill opacity of the marks.
     */
    fillOpacity?: NumericMarkPropDef;

    /**
     * Stroke opacity of the marks.
     */
    strokeOpacity?: NumericMarkPropDef;

    /**
     * Stroke width of the marks.
     */
    strokeWidth?: NumericMarkPropDef;

    /**
     * Size of the mark.
     * - For `"point"` – the symbol size, or pixel area of the mark.
     * - For `"text"` – the text's font size.
     * - For `"arrow"` – the stem thickness in pixels.
     */
    size?: NumericMarkPropDef;

    /**
     * Rotation angle of point and text marks.
     */
    angle?: NumericMarkPropDef;

    /**
     * Shape of the mark.
     *
     * For `point` marks the supported values include:
     * - plotting shapes: `"circle"`, `"square"`, `"cross"`, `"diamond"`, `"triangle-up"`, `"triangle-down"`, `"triangle-right"`, or `"triangle-left"`.
     * - stroke-only `"x"` and `"+"` shapes, whose line thickness is controlled by `strokeWidth`
     * - centered directional shape `"triangle"`
     */
    shape?: ShapeDef;

    /**
     * Direction of arrow marks. Encoded values are mapped with a discrete scale
     * whose range values must be `"forward"`, `"reverse"`, or `"both"`.
     * The automatic range contains only `"forward"` and `"reverse"`; use an
     * explicit value or range to select `"both"`.
     *
     * This channel is supported by arrow marks only and does not create a
     * legend.
     */
    direction?: DirectionDef;

    /**
     * Text of the `text` mark.
     */
    text?: TextDef;

    /**
     * Fields, expressions, or values shown by the default tooltip handler.
     *
     * If omitted, the default tooltip handler shows the hovered datum's
     * properties. If `null`, the default tooltip handler shows no raw datum
     * rows for this mark. Use an array to show multiple rows in a specific
     * order.
     */
    tooltip?: TooltipDef;

    /**
     * Facet identifier for interactive filtering, sorting, and grouping in the App.
     */
    sample?: FieldDefWithoutScale;

    /**
     * One or more data fields that uniquely identify rows for stable
     * point selections and bookmarking across sessions. Unlike `uniqueId` (an
     * implicit surrogate key), key fields must be stable in the source data.
     *
     * Use a single field definition for simple keys, or an array of field
     * definitions for composite keys. For composite keys, field order is
     * significant.
     */
    key?: KeyDef;

    /**
     * Fields to keep available for programmatic access after transforms.
     * Accepts a field definition, a nonempty array of field definitions or
     * `"*"` for all available fields. A child replaces the inherited setting
     * or cancels it with `null`. This channel does not add tooltip rows.
     */
    retain?: RetainDef;

    /**
     * For internal use
     * @internal
     */
    // TODO: proper type
    uniqueId?: FieldDefWithoutScale;

    /**
     * One or more fields used by the App's location/search input to match rows
     * in this view.
     *
     * Use a single field definition for simple search, or an array for
     * matching against multiple fields. A row matches when any configured
     * search field matches the entered term.
     */
    search?: SearchDef;

    semanticScore?: FieldDefWithoutScale & Partial<TypeMixins<Type>>;
}

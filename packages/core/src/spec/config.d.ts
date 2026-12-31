import { FacetHeader } from "./channel.js";
import { Axis, GenomeAxis } from "./axis.js";
import {
    ArrowProps,
    LinkProps,
    RibbonProps,
    MarkPropsBase,
    PointProps,
    RasterProps,
    RectProps,
    RuleProps,
    TickProps,
    TextProps,
} from "./mark.js";
import { Scale, SchemeParams } from "./scale.js";
import { Title } from "./title.js";
import { ViewBackgroundProps } from "./decoration.js";
import { LegendConfig } from "./legend.js";
import { ExprRef } from "./parameter.js";
import { ConcatConfig, Step, ViewSize } from "./view.js";

export type BuiltInThemeName =
    | "genomespy"
    | "vegalite"
    | "quartz"
    | "dark"
    | "fivethirtyeight"
    | "urbaninstitute";

/**
 * Neutral colors used by the default GenomeSpy theme. The root
 * `defaultThemeColors` parameter is resolved from CSS unless the root
 * specification declares it explicitly. Authored palettes may omit roles;
 * the theme uses the light defaults below for missing colors. Dark mode
 * requires a host `color-scheme` opt-in; unconfigured hosts and headless
 * rendering use the light defaults.
 */
export interface DefaultThemeColors {
    /**
     * Text, titles, rules, links, transcript arrows, and selection brush outlines.
     *
     * __Default value:__ `"black"`
     */
    foreground?: string;

    /**
     * Axis domains, ticks, and chromosome grids.
     *
     * __Default value:__ `"gray"`
     */
    stroke?: string;

    /**
     * Ordinary grid lines.
     *
     * __Default value:__ `"lightgray"`
     */
    grid?: string;

    /**
     * Chromosome boundary ticks.
     *
     * __Default value:__ `"#989898"`
     */
    chromosomeTick?: string;

    /**
     * Default legend symbol outlines.
     *
     * __Default value:__ `"#888"`
     */
    symbolStroke?: string;

    /**
     * Canvas background. `null` preserves the transparent default.
     *
     * __Default value:__ `null`
     */
    background?: string | null;
}

export interface ViewConfig extends ViewBackgroundProps {
    /**
     * The default width when the view has a continuous x scale.
     *
     * __Default value:__ `"container"`
     */
    continuousWidth?: number;

    /**
     * The default width when the view has a discrete x scale or no x scale.
     * This may be a fixed width or a step size for each discrete domain value.
     *
     * __Default value:__ `"container"`
     */
    discreteWidth?: number | Step;

    /**
     * The default height when the view has a continuous y scale.
     *
     * __Default value:__ `"container"`
     */
    continuousHeight?: number;

    /**
     * The default height when the view has a discrete y scale or no y scale.
     * This may be a fixed height or a step size for each discrete domain value.
     *
     * __Default value:__ `"container"`
     */
    discreteHeight?: number | Step;

    /**
     * Default step size for discrete view sizes.
     *
     * __Default value:__ none
     */
    step?: number | ExprRef;
}

export type MarkConfig = Partial<Omit<MarkPropsBase, "type">>;

export type PointConfig = Partial<Omit<PointProps, "type">>;

export type RectConfig = Partial<Omit<RectProps, "type">>;

export type ArrowConfig = Partial<Omit<ArrowProps, "type">>;

export type RuleConfig = Partial<Omit<RuleProps, "type">>;

export type TickConfig = Partial<Omit<TickProps, "type">>;

export type TextConfig = Partial<Omit<TextProps, "type">>;

export type RibbonConfig = Partial<Omit<RibbonProps, "type">>;
export type LinkConfig = Partial<Omit<LinkProps, "type">>;

export type AxisConfig = Partial<Axis & GenomeAxis>;

type ColorSchemeConfig = string | SchemeParams;

export interface ScaleConfig extends Partial<Scale> {
    /**
     * Default styles for color, fill and stroke scales. A matching data type
     * can override this palette. An empty list clears the inherited selector.
     */
    style?: string | string[];

    /**
     * Defaults for nominal scales.
     */
    nominal?: Partial<Scale>;

    /**
     * Defaults for ordinal scales.
     */
    ordinal?: Partial<Scale>;

    /**
     * Defaults for quantitative scales.
     */
    quantitative?: Partial<Scale>;

    /**
     * Defaults for GenomeSpy's `index` scales.
     */
    index?: Omit<Partial<Scale>, "style">;

    /**
     * Defaults for GenomeSpy's `locus` scales.
     */
    locus?: Omit<Partial<Scale>, "style">;

    /**
     * Default color scheme for nominal color scales.
     */
    nominalColorScheme?: ColorSchemeConfig;

    /**
     * Default color scheme for ordinal color scales.
     */
    ordinalColorScheme?: ColorSchemeConfig;

    /**
     * Default color scheme for quantitative color scales when no named range
     * such as `"heatmap"` or `"ramp"` applies.
     */
    quantitativeColorScheme?: ColorSchemeConfig;
}

export interface RangeConfig {
    /**
     * Named range for `shape` channels.
     */
    shape?: string[];

    /**
     * Named range for `size` channels.
     */
    size?: number[];

    /**
     * Named range for `angle` channels.
     */
    angle?: number[];

    /**
     * Named range for quantitative rect-like color encodings such as heatmaps.
     */
    heatmap?: ColorSchemeConfig;

    /**
     * Named range for quantitative ramp color encodings.
     */
    ramp?: ColorSchemeConfig;

    /**
     * Named range for diverging color encodings.
     */
    diverging?: ColorSchemeConfig;
}

export type TitleConfig = Partial<Title>;

type MergeProps<A, B> = {
    [K in keyof A | keyof B]:
        (K extends keyof A ? A[K] : never) | (K extends keyof B ? B[K] : never);
};

type CombinedStyleConfig = MergeProps<
    MergeProps<
        MergeProps<
            MergeProps<
                MergeProps<
                    MergeProps<MergeProps<MarkConfig, PointConfig>, RectConfig>,
                    ArrowConfig
                >,
                RuleConfig
            >,
            TickConfig
        >,
        TextConfig
    >,
    MergeProps<MergeProps<LinkConfig, AxisConfig>, TitleConfig>
>;

export type StyleConfig = Partial<
    MergeProps<CombinedStyleConfig, LegendConfig>
> & {
    /** Complete color range for a scale. Mutually exclusive with scheme. */
    range?: Scale["range"];

    /** Color scheme for a scale. Mutually exclusive with range. */
    scheme?: Scale["scheme"];

    /** Default width for a plot referencing this style through `view.style`. */
    width?: ViewSize;
    /** Default height for a plot referencing this style through `view.style`. */
    height?: ViewSize;
};

/**
 * Defaults for one scope. Combine configuration objects and names registered
 * with the host's `configs` option in left-to-right order.
 */
export type ConfigSpec =
    GenomeSpyConfig | string | (GenomeSpyConfig | string)[];

export interface GenomeSpyConfig {
    /**
     * Default canvas color for the whole visualization. Only the root
     * configuration sets it. An explicit root `background` takes precedence.
     * Expressions use the root parameter scope and can return `null` for
     * transparency. Use `view.fill` for individual plots.
     */
    background?: string | ExprRef;

    /**
     * Defaults for view background styling, including fill, stroke, shadow,
     * and z-order properties.
     */
    view?: ViewConfig;

    /** Default spacing and separators for `vconcat`, `hconcat` and `concat`. */
    concat?: ConcatConfig;

    /**
     * Defaults shared by all mark types.
     */
    mark?: MarkConfig;

    /**
     * Defaults for point marks.
     */
    point?: PointConfig;

    /**
     * Defaults for rect marks.
     */
    rect?: RectConfig;

    /** Defaults for raster marks. */
    raster?: Partial<Omit<RasterProps, "type">>;

    /**
     * Defaults for arrow marks.
     */
    arrow?: ArrowConfig;

    /**
     * Defaults for rule marks.
     */
    rule?: RuleConfig;

    /**
     * Defaults for tick marks.
     */
    tick?: TickConfig;

    /**
     * Defaults for text marks.
     */
    text?: TextConfig;

    /**
     * Defaults for link marks.
     */
    link?: LinkConfig;

    /** Defaults for ribbon marks. */
    ribbon?: RibbonConfig;

    /**
     * Defaults shared by all axes.
     */
    axis?: AxisConfig;

    /**
     * Defaults shared by all legends. Set `disable` to `true` to suppress
     * automatic legend creation by default.
     */
    legend?: LegendConfig;

    /**
     * Defaults for legends of track-like views that use `index` or `locus`
     * scales on the x channel.
     *
     * __Default value:__ `{ "style": "track-bottom-legend" }`
     */
    legendTrack?: LegendConfig;

    /**
     * Defaults for x axes.
     */
    axisX?: AxisConfig;

    /**
     * Defaults for y axes.
     */
    axisY?: AxisConfig;

    /**
     * Defaults for top-oriented axes.
     */
    axisTop?: AxisConfig;

    /**
     * Defaults for bottom-oriented axes.
     */
    axisBottom?: AxisConfig;

    /**
     * Defaults for left-oriented axes.
     */
    axisLeft?: AxisConfig;

    /**
     * Defaults for right-oriented axes.
     */
    axisRight?: AxisConfig;

    /**
     * Defaults for axes that visualize nominal data.
     */
    axisNominal?: AxisConfig;

    /**
     * Defaults for axes that visualize ordinal data.
     */
    axisOrdinal?: AxisConfig;

    /**
     * Defaults for axes that visualize quantitative data.
     */
    axisQuantitative?: AxisConfig;

    /**
     * Defaults for axes that visualize GenomeSpy `index` scales.
     */
    axisIndex?: AxisConfig;

    /**
     * Defaults for axes that visualize GenomeSpy `locus` scales.
     */
    axisLocus?: AxisConfig;

    /**
     * Defaults for scale behavior and scale-type-specific buckets.
     */
    scale?: ScaleConfig;

    /**
     * Named reusable ranges for channels such as `shape`, `size`, and color.
     */
    range?: RangeConfig;

    /**
     * Defaults for views that declare a title. Use `title: {}` on a view to accept all defaults.
     */
    title?: TitleConfig;

    /** Defaults for facet category labels, using view-title property names. */
    header?: FacetHeader;

    /** Defaults for row facet labels, overriding general header defaults. */
    headerRow?: FacetHeader;

    /** Defaults for column facet labels, overriding general header defaults. */
    headerColumn?: FacetHeader;

    /**
     * Named defaults for marks, guides, views and color scales. Each style can
     * reference other styles through its own `style` property. References apply
     * from left to right, followed by the style's own properties. Set `style`
     * to `null` to remove inherited references.
     */
    style?: Record<string, StyleConfig>;
}

import { Data } from "./data.js";
import { TransformParams } from "./transform.js";
import {
    Channel,
    ChannelWithScale,
    Encoding,
    FacetFieldDef,
    NonPositionalChannelWithScale,
    PrimaryPositionalChannel,
    RibbonEndChannel,
    SelectionPredicateDefinition,
} from "./channel.js";
import { MarkProps, MarkType, RuleProps } from "./mark.js";
import { ExprRef, Parameter, ParamTransition } from "./parameter.js";
import { Title } from "./title.js";
import { AxisConfig, ConfigSpec } from "./config.js";
import { ViewBackgroundProps, ZIndexProps } from "./decoration.js";
import { Scale } from "./scale.js";
import { Legend } from "./legend.js";

export interface SizeDef {
    /**
     * Size in pixels
     */
    px?: number;

    /**
     * Share of the remaining space. See [child
     * sizing](https://genomespy.app/docs/grammar/composition/concat/#child-sizing)
     * for details.
     */
    grow?: number;

    /**
     * Minimum size in pixels.
     */
    minPx?: number;

    /**
     * Maximum size in pixels.
     */
    maxPx?: number;
}

export type ViewSize = SizeDef | number | Step | ExprRef | "container";

interface ViewportAnchor {
    /**
     * Edge to keep in view when the size changes. `"start"` selects the top
     * or left edge and `"end"` selects the bottom or right edge.
     *
     * __Default value:__ `"start"`
     */
    anchor?: "start" | "end";
}

/** A viewport that follows the measured content size. */
export interface ContentViewportSizeDef extends ViewportAnchor {
    /**
     * Measure the content before applying the viewport bounds. The content
     * must have a size independent of the viewport along this axis.
     * Use only with `minPx`, `maxPx` and `anchor`.
     */
    basis: "content";

    /** Minimum viewport size in pixels. @minimum 0 */
    minPx?: number;

    /** Maximum viewport size in pixels. @minimum 0 */
    maxPx?: number;

    px?: never;
    grow?: never;
}

/** A viewport size with a scroll anchor independent of scale direction. */
export type ViewportSizeDef =
    | ((SizeDef | ExprRef) & ViewportAnchor & { basis?: never })
    | ContentViewportSizeDef;

// TODO: Perhaps this should be in "utils"
export type GeometricDimension = "width" | "height";

export interface FacetMapping {
    column?: FacetFieldDef;
    row?: FacetFieldDef;
}

/**
 * DynamicOpacity specifies a zoom-dependent behavior for view opacity.
 * The opacity is interpolated between the specified stops.
 */
export interface DynamicOpacity {
    /**
     * The positional channel whose scale domain controls the opacity.
     * If set to `"auto"`, both `x` and `y` scales may contribute.
     *
     * If omitted, `x` is used when available and `y` is used as a fallback.
     */
    channel?: PrimaryPositionalChannel | "auto";

    /**
     * Opacity stops expressed as units (base pairs, for example) per pixel.
     * The values must be positive.
     *
     * Each stop is paired with an opacity in `values` at the same index.
     * Stops can be constants or expression references.
     */
    unitsPerPixel: NumericStopDef[];

    /**
     * Opacity values that match the given `unitsPerPixel` stops.
     *
     * Values outside the stop range are clamped to the nearest stop.
     */
    values: number[];
}

export type NumericStopDef = number | ExprRef;

export type ViewOpacityDef = number | DynamicOpacity | ExprRef;

export interface Step {
    /**
     * Base step size in CSS pixels. Scale padding determines the cell width
     * within a step. Grouping gaps add their pixel widths to the plot size
     * without reducing the base step. Point steps separate point centers.
     */
    step: number | ExprRef;

    /**
     * Selects which discrete scale the step describes when a positional scale
     * has a nested offset scale. `"offset"` sizes each subgroup step;
     * `"position"` sizes each primary category step.
     * Offset-step sizing requires nonzero primary bandwidth. For a primary
     * point scale, use `"position"`.
     *
     * __Default value:__ `"offset"` when a discrete nested offset scale is
     * present, otherwise `"position"`.
     */
    for?: "position" | "offset";
}

export type Side = "top" | "right" | "bottom" | "left";

/**
 * Controls which edges reserve external overhang during layout.
 *
 * Set an edge to false to let overhanging elements overlap adjacent content.
 * The elements remain visible, and explicit view padding is still reserved.
 */
export type OverhangConfig = Partial<Record<Side, boolean>>;

export type Paddings = Partial<Record<Side, number>>;

export type PaddingConfig = Paddings | number;

export interface ViewBackground extends ViewBackgroundProps {
    /**
     * Named styles for the view background and default plot dimensions.
     * If an array is provided, later styles override earlier ones.
     *
     * __Default value:__ `"cell"`
     */
    style?: string | string[];

    /**
     * Z-order of the background fill relative to the view content.
     *
     * Values greater than `0` render after the view marks. Values less than or
     * equal to `0` render before the marks.
     *
     * __Default value:__ `0`
     */
    zindex?: number;

    /**
     * Z-order of the background stroke relative to the view content.
     *
     * Values greater than `0` render after the view marks. Values less than or
     * equal to `0` render before the marks.
     *
     * __Default value:__ `0`, or `10` when the view content is clipped or
     * scrollable.
     */
    strokeZindex?: number;
}

export interface SeparatorProps extends Omit<RuleProps, "type">, ZIndexProps {
    type?: "rule";

    /**
     * Z-order of the separator relative to the view content.
     *
     * Values greater than `0` render after the view marks. Values less than or
     * equal to `0` render before the marks.
     *
     * __Default value:__ `0`
     */
    zindex?: number;

    /**
     * Use `true` for the local grid including its plot margins or `false`
     * for the plot area alone. With `"aligned"`, rules reach the available
     * outer edges of nested rows or columns, up to reserved group guides.
     *
     * __Default value:__ `true`
     */
    includePlotMargin?: boolean | "aligned";
}

export interface ViewSpecBase extends ResolveSpec {
    /**
     * An explicit name used to address the view. It is recommended to keep
     * names unique among siblings. In the App (where view state is
     * bookmarkable), the name must be unique within its import scope for
     * views with configurable visibility, etc.
     */
    name?: string;

    /**
     * Z-order among sibling views in a composition. Higher values render
     * later. Views with equal values render in declaration order. This does
     * not affect layout order.
     *
     * __Default value:__ `0`
     */
    zindex?: number;

    /**
     * Named datasets available to this view and its descendants.
     *
     * A descendant declaration with the same name shadows this declaration.
     * Declare named data here to establish reliable lexical scope and enable
     * scoped runtime updates.
     */
    datasets?: Record<string, any[]>;

    /**
     * Mouse cursor shown while the pointer is inside the view.
     * The deepest matching cursor wins: mark cursor first, then the pointed
     * view, then ancestor views outward toward the root.
     *
     * __Default value:__ browser default
     */
    cursor?: string | ExprRef;

    /**
     * Height of the view. If a number, it is interpreted as pixels. If an
     * expression reference is provided, it must resolve to a number or
     * `"container"`.
     * Check [child sizing](https://genomespy.app/docs/grammar/composition/concat/#child-sizing)
     * for details.
     *
     * **Default value:** `"container"`
     */
    height?: ViewSize;

    /**
     * Width of the view. If a number, it is interpreted as pixels. If an
     * expression reference is provided, it must resolve to a number or
     * `"container"`.
     * Check [child sizing](https://genomespy.app/docs/grammar/composition/concat/#child-sizing)
     * for details.
     *
     * **Default:** `"container"`
     */
    width?: ViewSize;

    /**
     * Optional viewport height of the view. If the view size exceeds the viewport height,
     * it will be shown with [scrollbars](https://genomespy.app/docs/grammar/composition/concat/#scrollable-viewports).
     * Use `basis: "content"` to follow a measurable content size up to
     * `maxPx` while keeping the full content available for scrolling.
     * This property implicitly enables clipping. If an expression reference is
     * provided, it must resolve to a number or `"container"`.
     *
     * **Default:** `null` (same as `height`)
     */
    viewportHeight?: ViewportSizeDef | number | "container";

    /**
     * Optional viewport width of the view. If the view size exceeds the viewport width,
     * it will be shown with [scrollbars](https://genomespy.app/docs/grammar/composition/concat/#scrollable-viewports).
     * Use `basis: "content"` to follow a measurable content size up to
     * `maxPx` while keeping the full content available for scrolling.
     * This property implicitly enables clipping. If an expression reference is
     * provided, it must resolve to a number or `"container"`.
     *
     * **Default:** `null` (same as `width`)
     */
    viewportWidth?: ViewportSizeDef | number | "container";

    /**
     * Padding applied to the view. Accepts either a number representing pixels or an
     * object specifying separate paddings for each edge.
     *
     * Examples:
     * - `padding: 10`
     * - `padding: { top: 10, right: 20, bottom: 10, left: 20 }`
     *
     * **Default value:** `0`
     */
    padding?: PaddingConfig;

    /**
     * Controls whether external overhang on each edge reserves layout space.
     * Setting an edge to false lets axes, titles, legends, or custom view
     * overhang overlap nearby content while remaining visible.
     *
     * **Default value:** all edges reserve overhang
     */
    overhang?: OverhangConfig;

    /**
     * Dynamic variables that [parameterize](https://genomespy.app/docs/grammar/parameters/)
     * a visualization.
     */
    params?: Parameter[];

    /**
     * Configures defaults for this view subtree.
     *
     * Properties in child views override properties inherited from ancestors.
     * An array merges objects and registered configuration names from left to right.
     */
    config?: ConfigSpec;

    /**
     * Defines properties for scale resolutions used by this view subtree.
     * A scale declaration does not create an axis; declare the corresponding
     * `axes` property when an axis is needed without a positional encoding.
     *
     * Use this when a composed view shares a scale across child views and the
     * scale settings, such as the visible domain, belong to the composed view
     * rather than an individual encoding. An ancestor declaration shadows the
     * whole declaration of a descendant that targets the same resolution.
     * Declarations in separate sibling subtrees are ambiguous and cause an
     * error. Expression references in these scale properties use this view's
     * parameter scope and can access parameters declared here or on ancestors.
     */
    scales?: Partial<
        Record<Exclude<ChannelWithScale, RibbonEndChannel>, Scale>
    >;

    /**
     * Defines properties for axis resolutions used by this view subtree.
     * When a positional scale is declared at the view level, an axis can be
     * created explicitly by declaring the corresponding channel here.
     *
     * Use this when a composed view shares an axis across child views and the
     * axis settings belong to the composed view rather than an individual
     * encoding. An ancestor declaration shadows the whole declaration of a
     * descendant that targets the same resolution. Declarations in separate
     * sibling subtrees are ambiguous and cause an error.
     */
    axes?: Partial<Record<PrimaryPositionalChannel, AxisConfig>>;

    /**
     * Defines properties for legend resolutions used by this view subtree.
     *
     * Use this when a composed view shares a legend across child views and the
     * legend settings belong to the composed view rather than an individual
     * encoding. An ancestor declaration shadows the whole declaration of a
     * descendant that targets the same resolution. Declarations in separate
     * sibling subtrees are ambiguous and cause an error.
     */
    legends?: Partial<Record<NonPositionalChannelWithScale, Legend>>;

    /**
     * Specifies a [data source](https://genomespy.app/docs/grammar/data/).
     * If omitted, the data source is inherited from the parent view.
     */
    data?: Data;

    /**
     * An array of [transformations](https://genomespy.app/docs/grammar/transform/)
     * applied to the data before visual encoding.
     */
    transform?: TransformParams[];

    /**
     * Experimental placement of supported source reads and transforms.
     * `"worker"` starts a dedicated region. `"main"` resumes local processing.
     * Omission follows the primary data input. Independent sources start
     * locally unless their own view requests a worker. Workers can also
     * prepare genomic coordinates, picking IDs and sorted or grouped tables.
     * Rendering stays on the main thread.
     */
    execution?: "main" | "worker";

    /**
     * Specifies how data are [encoded](https://genomespy.app/docs/grammar/mark/#encoding)
     * using the visual channels.
     */
    encoding?: Encoding;

    /**
     * If true, this view and its descendants do not contribute to scale domains.
     * Child views inherit this flag automatically.
     *
     * **Default value:** `false`
     *
     * @internal
     */
    domainInert?: boolean;

    /**
     * View title.
     */
    title?: string | Title;

    /**
     * A description of the view. Can be used for documentation. The description
     * of the top-level view is shown in the toolbar of the [GenomeSpy
     * App](https://genomespy.app/docs/sample-collections/).
     */
    description?: string | string[];

    /**
     * The base URL for relative URL data sources and URL
     * [imports](https://genomespy.app/docs/grammar/import/#importing-from-a-url).
     * The base URLs are inherited in the view hierarchy unless overridden with
     * this property. By default, the top-level view's base URL equals to the
     * visualization specification's base URL.
     */
    baseUrl?: string;

    /**
     * The default visibility of the view. An invisible view is removed from the
     * layout and not rendered. For context, see [toggleable view
     * visibility](https://genomespy.app/docs/sample-collections/app-features/#toggleable-view-visibility).
     *
     * **Default:** `true`
     */
    visible?: boolean | ExprRef;

    /**
     * [Templates](https://genomespy.app/docs/grammar/import/#repeating-with-named-templates)
     * that can be reused within the view specification by importing them with the template key.
     */
    templates?: Record<string, ViewSpec>;
}

export interface DynamicOpacitySpec {
    /**
     * Opacity of the view and all its children.
     *
     * This can be:
     *
     * - a fixed number between `0` and `1`
     * - an expression reference (`ExprRef`)
     * - a `DynamicOpacity` definition for zoom-dependent opacity
     *
     * Dynamic opacity is useful for semantic zooming where layers are faded in
     * and out as the user zooms.
     *
     * Example:
     *
     * ```json
     * "opacity": {
     *   "unitsPerPixel": [100000, 40000],
     *   "values": [0, 1]
     * }
     * ```
     *
     * In this example, the view fades in while zooming in from 100 000 to
     * 40 000 units per pixel.
     *
     * __Default value:__ `1.0`
     */
    opacity?: ViewOpacityDef;
}

/** A static view projection. The triangle shorthand points upward. Null selects Cartesian coordinates. */
export type ViewProjection =
    | "triangle"
    | {
          type: "triangle";
          /** Whether the triangle extends up from the bottom or down from the top. */
          direction: "up" | "down";
      }
    | null;

export interface PlotAspectRatioSpec {
    /**
     * Width divided by height of the plotting area. Set `width` and omit
     * `height` to derive the height from the allocated width. A ratio of `1`
     * produces a square. Guides and padding occupy their own space.
     *
     * Supported on standalone plots and plots nested only in concatenations.
     * Use `viewportHeight` on the plot or a nested concat to scroll vertically.
     * Omit `viewportWidth` on the plot and all enclosing concats. On an
     * overlaid plot, set the ratio on the outer view.
     *
     * @exclusiveMinimum 0
     */
    aspectRatio?: number;
}

export interface UnitSpec
    extends ViewSpecBase, DynamicOpacitySpec, PlotAspectRatioSpec {
    /**
     * Define a selection test once instead of repeating it across this unit's
     * conditional encodings, including conditional draw order. Use
     * `test: { ref: "name" }` in a condition to reference it.
     *
     * Definitions are local to this unit and are not inherited. An inherited
     * encoding may reference a name if each consuming unit defines it.
     * Selection parameters and projected channels resolve in this unit.
     * Filter transforms do not use these definitions.
     */
    predicates?: Record<string, SelectionPredicateDefinition>;

    /**
     * The background of the view, including fill, stroke, and stroke width.
     */
    view?: ViewBackground;

    /**
     * The graphical mark presenting the rows.
     */
    mark: MarkType | MarkProps;

    /** Coordinate projection for this plot. Null keeps Cartesian coordinates. */
    projection?: ViewProjection;
}

export interface LayerSpec
    extends ViewSpecBase, DynamicOpacitySpec, PlotAspectRatioSpec {
    view?: ViewBackground;

    /**
     * Coordinate projection shared by the layers. A triangle projects matrix
     * positions to a midpoint and signed separation on a fixed 45° track.
     * Only x has an axis and supports navigation. Null keeps Cartesian coordinates.
     */
    projection?: ViewProjection;

    layer: (LayerSpec | UnitSpec | MultiscaleSpec | ImportSpec)[];
}

export interface MultiscaleStopsBase {
    /**
     * The metric used to evaluate zoom stops.
     *
     * __Default value:__ `"unitsPerPixel"`
     */
    metric?: "unitsPerPixel";

    /**
     * Stop values in descending order.
     */
    values: NumericStopDef[];
}

export interface FadedMultiscaleStops extends MultiscaleStopsBase {
    /**
     * Which positional channel controls the stop metric.
     *
     * - `"auto"` averages `x` and `y` when both are available.
     * - `"x"` uses only the `x` channel.
     * - `"y"` uses only the `y` channel.
     *
     * __Default value:__ `"auto"`
     */
    channel?: PrimaryPositionalChannel | "auto";

    /**
     * Relative transition width around each stop.
     *
     * For each stop value `s`, the fade transition is evaluated in the range:
     *
     * - upper edge: `s * (1 + fade)`
     * - lower edge: `s * (1 - fade)`
     *
     * __Default value:__ `0.5`
     */
    fade?: number;

    transition?: never;
}

export interface TransitionedMultiscaleStops extends MultiscaleStopsBase {
    /**
     * Positional channel that controls the stop metric.
     */
    channel: PrimaryPositionalChannel;

    /**
     * Cross-fades stages in time after a stop selects a new detail level.
     * The selected stage settles fully visible and all other stages settle
     * hidden. This differs from `fade`, which keeps adjacent stages partly
     * visible within a zoom range.
     *
     * Transitioned stops require `channel` to be either `"x"` or `"y"` and
     * cannot be combined with `fade`.
     */
    transition: ParamTransition;

    fade?: never;
}

export type MultiscaleStops =
    FadedMultiscaleStops | TransitionedMultiscaleStops;

export type MultiscaleStopsDef = NumericStopDef[] | MultiscaleStops;

export interface MultiscaleSpec
    extends ViewSpecBase, DynamicOpacitySpec, PlotAspectRatioSpec {
    view?: ViewBackground;

    /**
     * Child views ordered from zoomed-out to zoomed-in detail levels.
     */
    multiscale: (LayerSpec | UnitSpec | MultiscaleSpec | ImportSpec)[];

    /**
     * Stop definition that controls transitions between the multiscale levels.
     *
     * - `number[]` is shorthand for `{ metric: "unitsPerPixel", values: ... }`
     * - `(number | ExprRef)[]` supports mixed constants and expressions
     * - Object form allows configuring metric, channel, and fade.
     */
    stops: MultiscaleStopsDef;
}

export interface FacetSpec extends ViewSpecBase {
    /**
     * Defines the field or fields used to split data into repeated facet cells.
     *
     * A single field definition creates a wrappable series of cells. Use `row`
     * and `column` to fix the direction or create a two-dimensional facet matrix.
     */
    facet: FacetMapping | FacetFieldDef;

    /**
     * The view specification repeated for each facet cell.
     *
     * Facets currently use shared scales and axes. Independent per-facet scale
     * domains are not supported.
     * Set `viewportWidth` or `viewportHeight` on the facet container to scroll
     * the grid. Viewports inside the repeated child are not supported.
     */
    spec: LayerSpec | UnitSpec | ImportSpec;

    /**
     * Wraps a single-field facet into the specified number of columns.
     *
     * Valid only with a direct field definition such as `facet: { field: "group" }`.
     * Row/column facet mappings do not support wrapping. The count must be a positive integer.
     *
     * @minimum 1
     * @multipleOf 1
     */
    columns?: number;

    /**
     * Space in pixels between facet rows and columns, including header bands.
     * A number sets both directions. An object sets each direction separately;
     * omitted directions use the default. Zero removes the gap.
     *
     * __Default value:__ `10`
     *
     * @minimum 0
     */
    spacing?: number | FacetSpacing;
}

export interface FacetSpacing {
    /**
     * Vertical gap in pixels.
     * __Default value:__ `10`
     *
     * @minimum 0
     */
    row?: number;

    /**
     * Horizontal gap in pixels.
     * __Default value:__ `10`
     *
     * @minimum 0
     */
    column?: number;
}

export type ResolutionTarget = "scale" | "axis" | "legend";

/**
 * `"independent"` and `"shared"` behave similarly to Vega-Lite.
 * `"excluded"` behaves like `"shared"`, but is not pulled towards the root.
 * `"forced"` behaves like `"shared"`, but is forced towards the root even
 * if the parent has `"independent"` behavior.
 */
export type ResolutionBehavior =
    "independent" | "shared" | "excluded" | "forced";

/**
 * Legend resolution behavior. `"collected"` preserves the corresponding
 * scale-driven legend resolution while laying out complete legends at the
 * declaring view's composition-level collector.
 */
export type LegendResolutionBehavior = ResolutionBehavior | "collected";

type ResolutionMap<T> = Partial<Record<Channel | "default", T>>;

export interface ResolveSpec {
    /**
     * Specifies how scales, axes, and legends are
     * [resolved](https://genomespy.app/docs/grammar/composition/#scale-axis-and-legend-resolution)
     * in the view hierarchy.
     *
     * If legend resolution is not configured explicitly, it follows the
     * corresponding scale resolution.
     */
    resolve?: {
        scale?: ResolutionMap<ResolutionBehavior>;
        axis?: ResolutionMap<ResolutionBehavior>;
        legend?: ResolutionMap<LegendResolutionBehavior>;
    };
}

// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface ViewSpecExtensions {}

export type ViewSpecExtension = ViewSpecExtensions[keyof ViewSpecExtensions];

export type CoreViewSpec =
    | UnitSpec
    | LayerSpec
    | MultiscaleSpec
    | FacetSpec
    | VConcatSpec
    | HConcatSpec
    | ConcatSpec
    | SurroundSpec;

export type ContainerSpec = (CoreViewSpec | ViewSpecExtension) & ResolveSpec;

export type ViewSpec = CoreViewSpec | ViewSpecExtension;

export interface UrlImport {
    /**
     * Imports a specification from the specified URL.
     */
    url: string;

    /**
     * Turn a horizontal Cartesian unit or layered track a quarter turn
     * counterclockwise. The imported x dimension follows the parent's y scale.
     * See [vertical tracks](https://genomespy.app/docs/grammar/import/#vertical-tracks) for limits.
     */
    transpose?: boolean;
}

export interface TemplateImport {
    /**
     * Imports a specification from the current view hierarchy, searching
     * first in the current view, then ascending through ancestors.
     */
    template: string;

    /**
     * Turn a horizontal Cartesian unit or layered track a quarter turn
     * counterclockwise. The imported x dimension follows the parent's y scale.
     * See [vertical tracks](https://genomespy.app/docs/grammar/import/#vertical-tracks) for limits.
     */
    transpose?: boolean;
}

export interface GeneratorImport {
    /** Name of a view generator registered by the embedding application. */
    generator: string;

    /**
     * Options passed to the generator once when creating this instance.
     * Core passes expression references through unevaluated. Their scope
     * depends on where the generator uses them in the returned view.
     * Omit to pass an empty object.
     */
    args?: Record<string, unknown>;

    /** Turn an eligible generated track counterclockwise like a template import. */
    transpose?: boolean;
}

export interface ImportSpec {
    /**
     * The name given to the imported view. This property overrides the name
     * specified in the imported specification and defines an import scope that
     * is used for bookmarkable view visibility and parameter addressing.
     */
    name?: string;

    /**
     * Overrides the imported view's z-order among sibling views. Higher
     * values render later. This does not affect layout order.
     *
     * __Default value:__ the imported view's `zindex`, or `0`
     */
    zindex?: number;

    /**
     * Dynamic variables that parameterize a visualization. Parameters defined
     * here override the parameters defined in the imported specification.
     */
    params?: Parameter[] | Record<string, any>;

    /**
     * Overrides the visibility of the imported view.
     *
     * If not specified, the imported specification's `visible` property is used.
     */
    visible?: boolean | ExprRef;

    /**
     * Overrides matching properties in the imported root's `config` for this
     * instance. An array merges objects and registered configuration names
     * from left to right before the overrides are applied.
     */
    config?: ConfigSpec;

    /**
     * The method to import a specification.
     */
    import: UrlImport | TemplateImport | GeneratorImport;
}

export interface ConcatBase extends ViewSpecBase, ConcatConfig {}

export interface ConcatConfig {
    /**
     * The gap between the views, in pixels.
     */
    spacing?: number;

    /**
     * Draws separator rules between visible child views. The separators are
     * centered within the spacing gaps and do not affect layout.
     *
     * Set to `true` for the built-in `separator` style (a dashed gray rule).
     * A rule object can add named styles and override individual properties.
     * Use `includePlotMargin` to control whether the separators extend into the
     * plot margin.
     *
     * __Default value:__ `false`
     */
    separator?: boolean | SeparatorProps;
}

export interface MapNavigationSpec {
    /** Map pan and zoom through ordered pairs of positions in this connector. */
    mapNavigation: boolean | NavigationMapping;
}

export interface NavigationMapping {
    /**
     * Interpolation between corresponding positions. `"monotone"` uses a
     * monotone cubic curve, and `"linear"` uses straight line segments.
     *
     * __Default value:__ `"monotone"`
     */
    interpolate?: "linear" | "monotone";

    /**
     * Smoothing of pan and zoom updates in the other plot. Set to `false`
     * for immediate updates.
     *
     * __Default value:__ `{ "type": "lerp" }`
     */
    transition?: false | NavigationTransition;
}

export interface NavigationTransition {
    /** Exponential smoothing of the domain center and logarithmic span. */
    type: "lerp";

    /**
     * Time in milliseconds to halve the remaining difference from the target.
     * A single positive number applies to both panning and zooming.
     *
     * __Default value:__ `{ "center": 28, "span": 83 }`
     */
    halfLife?: number | NavigationHalfLife;
}

export interface NavigationHalfLife {
    /** Half-life of the domain center in milliseconds. Must be positive. */
    center: number;

    /** Half-life of the logarithm of the domain span in milliseconds. Must be positive. */
    span: number;
}

type MappedUnitSpec = UnitSpec & MapNavigationSpec;

export interface VConcatSpec extends ConcatBase {
    /**
     * Specifies views that will be concatenated vertically.
     */
    vconcat: (ViewSpec | MappedUnitSpec | ImportSpec)[];

    /**
     * Marks drawn across the tracks and gaps of the vertically concatenated
     * views. Positional `x` and `x2` encodings use the shared x scale, while
     * `y` and `y2` use normalized coordinates from 0 (bottom) to 1 (top).
     */
    annotate?: (UnitSpec | LayerSpec)[];
}

export interface HConcatSpec extends ConcatBase {
    /**
     * Specifies views that will be concatenated horizontally.
     */
    hconcat: (ViewSpec | MappedUnitSpec | ImportSpec)[];

    /**
     * Marks drawn across the tracks and gaps of the horizontally concatenated
     * views. Positional `y` and `y2` encodings use the shared y scale, while
     * `x` and `x2` use normalized coordinates from 0 (left) to 1 (right).
     */
    annotate?: (UnitSpec | LayerSpec)[];
}

export interface ConcatSpec extends ConcatBase {
    /**
     * Specifies views that will be concatenated into a grid that wraps when
     * the specified number of columns are used.
     */
    concat: (ViewSpec | ImportSpec)[];

    /**
     * The number of columns in the grid.
     */
    columns: number;
}

export type AnyConcatSpec = VConcatSpec | HConcatSpec | ConcatSpec;

/** Plots accepted at the center of a surround. */
export type SurroundPlotSpec =
    UnitSpec | LayerSpec | MultiscaleSpec | ImportSpec;

/** A group of tracks sharing data, encodings, and other view settings. */
export interface SurroundSideSpec extends ViewSpecBase {
    width?: never;
    height?: never;
    viewportWidth?: never;
    viewportHeight?: never;
    /**
     * Tracks ordered top-to-bottom on top/bottom, or left-to-right on left/right.
     * Tracks support unit plots, layers, multiscale layers, nested surrounds,
     * and imports resolving to these.
     */
    views: (SurroundPlotSpec | SurroundSpec)[];

    /** Gap between tracks, in pixels. __Default value:__ `10` */
    spacing?: number;
}

export type SurroundSide =
    (SurroundPlotSpec | SurroundSpec)[] | SurroundSideSpec;

/** Optional groups of plots surrounding the central plot. */
export interface SurroundSides {
    /** Plots above the center, stacked top-to-bottom and sharing its x scale. */
    top?: SurroundSide;

    /** Plots to the right, stacked left-to-right and sharing the center's y scale. */
    right?: SurroundSide;

    /** Plots below the center, stacked top-to-bottom and sharing its x scale. */
    bottom?: SurroundSide;

    /** Plots to the left, stacked left-to-right and sharing the center's y scale. */
    left?: SurroundSide;
}

/** Aligns marginal tracks to a central plot's row and column coordinates. */
export interface SurroundSpec extends ViewSpecBase {
    axes?: never;
    viewportWidth?: never;
    viewportHeight?: never;
    /**
     * Central plot. Accepts unit plots, layers, multiscale layers, and imports
     * resolving to these. Its width and height determine the aligned plot size.
     */
    spec: SurroundPlotSpec;

    /**
     * Top/bottom tracks share the center's x scale and stack vertically.
     * Left/right tracks share its y scale and stack horizontally. Tracks have
     * independent perpendicular scales by default. Specify only their thickness:
     * height on top/bottom, or width on left/right.
     * Nested surrounds align by their central plotting interval; omit its
     * aligned size. Their annotations extending along that dimension require
     * fixed or step-based thicknesses and may occupy free corners.
     */
    surround: SurroundSides;

    /** Gap between the center and each side, in pixels. __Default value:__ `10` */
    spacing?: number;
}

export type GridSpec = AnyConcatSpec | SurroundSpec;

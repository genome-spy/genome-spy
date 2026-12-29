import type {
    Series,
    TypedArray,
    SeriesLayout,
    PreparedSeries,
} from "./series.js";
export type { TypedArray } from "./series.js";

export type MarkType =
    "rect" | "point" | "rule" | "link" | "ribbon" | "arrow" | "text";
export type MarkId = number & { __brand: "MarkId" };

export type ScalarType = "f32" | "u32" | "i32";

export type ColorInterpolatorFn = (t: number) => string;
export type ColorInterpolatorFactory = (
    a: string,
    b: string
) => ColorInterpolatorFn;

/** A numeric scalar or vector for value-backed inputs. */
export type NumericValue =
    number | readonly number[] | TypedArray | Uint8ClampedArray;

export type SelectionType = "single" | "multi" | "interval";

type FieldIntervalProjection = Readonly<{
    /** Opaque identifier of the retained interval component. */
    component: string;
    /** Primary input tested by this component. */
    input: string;
    /** Optional second endpoint of the same ranged datum. */
    secondaryInput?: string;
    /** Hit-test mode for ranged data; omitted means intersects. */
    hitTest?: "intersects" | "encloses" | "endpoints";
}>;

/** Test whether the brush overlaps a raster cell's unscaled grid bounds. */
type RasterIntervalProjection = Readonly<{
    component: string;
    position: "x" | "y";
}>;

export type IntervalSelectionProjection =
    FieldIntervalProjection | RasterIntervalProjection;

export type SelectionStateReference =
    | Readonly<{
          /** Selection name declared in channel conditions. */
          selection: string;
          /** Fixed selection kind (cannot change after mark creation). */
          type: "single" | "multi";
      }>
    | Readonly<{
          /** Selection name declared in channel conditions. */
          selection: string;
          /** Fixed selection kind (cannot change after mark creation). */
          type: "interval";
          /** Retained components, independent of mark inputs. */
          components: readonly [string, ...string[]];
      }>;

export type SelectionPredicateLeaf =
    | Readonly<{ selection: string; type: "single"; empty?: boolean }>
    | Readonly<{
          selection: string;
          type: "multi";
          /** Raw scalar u32 input bound to this set; defaults to uniqueId. */
          input?: string;
          empty?: boolean;
      }>
    | Readonly<{
          selection: string;
          type: "interval";
          /** Input bindings for the retained components used by this test. */
          projections: readonly [
              IntervalSelectionProjection,
              ...IntervalSelectionProjection[],
          ];
          empty?: boolean;
      }>;

export type SelectionActivityPredicate = Readonly<{
    selectionActive: SelectionStateReference;
}>;

export type BooleanPredicate<TLeaf> =
    | TLeaf
    | Readonly<{ all: readonly BooleanPredicate<TLeaf>[] }>
    | Readonly<{ any: readonly BooleanPredicate<TLeaf>[] }>
    | Readonly<{ not: BooleanPredicate<TLeaf> }>;

export type SelectionPredicateAtom =
    SelectionPredicateLeaf | SelectionActivityPredicate;

export type SelectionPredicate = BooleanPredicate<SelectionPredicateAtom>;

/** A non-visual, per-instance scalar series available to visibility predicates. */
export type ScalarInputConfig = Readonly<{
    /** Per-instance values in mark-series order. Scalar `u32` series may use
     * `Uint8Array` or `Uint16Array` for packed storage. */
    data: TypedArray;
    /** WGSL scalar type used to pack and read the values. */
    type: ScalarType;
}>;

/** A retained scalar uniform whose value may change without recompilation. */
export type ScalarSlotConfig = Readonly<{
    /** Initial uniform value, including IEEE infinities but excluding NaN. */
    value: number;
    /** WGSL scalar type of the retained uniform. */
    type: ScalarType;
}>;

/** A scalar value read by an ordered visibility comparison. */
export type ScalarOperand =
    /** Raw input of an existing visual channel, before its scale. */
    | { channel: string }
    /** Per-instance series declared in MarkConfig.inputs. */
    | { input: string }
    /** Retained uniform declared in MarkConfig.scalarSlots. */
    | { slot: string };

/** An ordered comparison between two scalar operands of the same type. */
export type ScalarComparisonPredicate = Readonly<{
    /** Ordered comparison operator emitted into WGSL. */
    compare: "<" | "<=" | ">" | ">=";
    /** Value on the left side of the ordered comparison. */
    left: ScalarOperand;
    /** Value on the right side of the ordered comparison. */
    right: ScalarOperand;
}>;

/** An immutable selection, comparison, or Boolean visibility expression. */
export type VisibilityPredicate = BooleanPredicate<
    SelectionPredicateAtom | ScalarComparisonPredicate
>;

/** Updates one declared scalar slot without recreating renderer resources. */
export type ScalarSlotHandle = {
    /** Set the slot value using its declared scalar type. */
    set(value: number): void;
};

type Condition<TChannel> = {
    /** Selection predicate that guards the conditional branch. */
    when: SelectionPredicate;
} & (
    | {
          /** Range-space value to use when the predicate passes. */
          value: NumericValue;
          channel?: never;
      }
    | {
          /** Channel and scale to evaluate when the predicate passes. */
          channel: TChannel;
          value?: never;
      }
);

export type ChannelCondition = Condition<ConditionalChannelConfigInput> & {
    /** @internal Synthetic name assigned during normalization, e.g. `fill__cond0`. */
    channelName?: string;
};

export type ScaleSlotHandle = {
    /** Update band/index inner and outer padding without rebuilding geometry. */
    setPadding(inner: number, outer: number): void;
    /** Change a band scale's rank window without changing category IDs; null fits all. */
    setViewport(viewport: ScaleViewport | null): void;
    /** Update the domain and optional fractional gap ranks together; omit ranks for ordinary fitting. */
    setDomain(domain: number[], gapRanks?: readonly number[]): void;
    /** Update the scale range or interpolator; shape changes require mark recreation. */
    setRange(
        range: Array<number | number[] | string> | ColorInterpolatorFn
    ): void;
    /** Update cuts on a band or index scale created with grouping gaps. */
    setGapPositions(positions: readonly number[] | null): void;
    /** Update gap width in logical pixels. */
    setGapWidth(width: number | null): void;
};

export interface ScaleViewport {
    interval: [number, number];
    gapRanks?: [number, number];
}

export type ValueSlotHandle = {
    /**
     * Update a uniform-backed value. Numeric elements are consumed before a
     * successful return, including inside batchUpdates, so callers may
     * immediately reuse or mutate the input.
     */
    set(value: NumericValue): void;
};

/** Updates one semantic mark property without exposing its shader uniform. */
export type PropertySlotHandle<T> = {
    /**
     * Built-in uniform-backed properties consume encoded numeric elements
     * before a successful return, including inside batchUpdates.
     */
    set(value: T): void;
};

export type PropertySlotHandles<TProperties extends object> = {
    [TName in keyof TProperties]: PropertySlotHandle<TProperties[TName]>;
};

export type DynamicValueConfig = {
    /** Initial value for a custom program's existing extra uniform. */
    value: NumericValue;
};

/** Optional raw-uniform configuration for a custom mark program. */
export type ExtraValueMarkOptions = {
    dynamicValues?: Record<string, DynamicValueConfig>;
};

export type SelectionSlotHandle =
    | {
          type: "single";
          set(id: number): void;
      }
    | {
          type: "multi";
          set(ids: Uint32Array): void;
      }
    | {
          type: "interval";
          /** Stable retained component declaration order. */
          components: readonly string[];
          /** Replace the complete state with half-open intervals; omitted keys are inactive. */
          set(
              intervals: Readonly<
                  Partial<Record<string, readonly [number, number] | null>>
              >
          ): void;
      };

export type ChannelSlotGroup<T> = Partial<T> & {
    /**
     * Default slot for the channel, when present. Convenience methods like
     * `setDomain`, `setRange`, or `set` forward to this slot.
     */
    default?: T;
    /** Conditional slots keyed by zero-based branch index. */
    conditions?: Record<number, T>;
};

export type SeriesData = TypedArray | string | string[];

export type SeriesSlotHandle<
    TSeries extends object = Record<string, SeriesData>,
> = {
    /**
     * Replace every series-backed logical channel configured on the mark.
     * Mark definitions may preprocess logical inputs before uploading them.
     * A scalar `u32` series keeps its original array width for the handle's
     * lifetime. Create a new mark handle to switch widths.
     */
    replace(series: TSeries, count?: number): void;
};

export type MarkHandle<
    TSeries extends object = Record<string, SeriesData>,
    TProperties extends object = Record<never, never>,
> = {
    markId: MarkId;
    /**
     * Apply several retained slot mutations with one uniform upload/rebind.
     * Value slots and built-in uniform-backed property slots still consume
     * numeric inputs synchronously; batching defers uploads, not input reads.
     */
    batchUpdates(update: () => void): void;
    series: SeriesSlotHandle<TSeries>;
    scales: Record<string, ChannelSlotGroup<ScaleSlotHandle>>;
    values: Record<string, ChannelSlotGroup<ValueSlotHandle>>;
    /** Stable typed slots for renderer-provided mark properties. */
    properties: PropertySlotHandles<TProperties>;
    extraValues: Record<string, ValueSlotHandle>;
    scalarSlots: Record<string, ScalarSlotHandle>;
    selections: Record<string, SelectionSlotHandle>;
};

export type BuiltInScaleType =
    | "identity"
    | "linear"
    | "log"
    | "pow"
    | "sqrt"
    | "symlog"
    | "quantize"
    | "band"
    | "index"
    | "threshold"
    | "ordinal";

/**
 * A scale mapping owned by one renderer. Assign the same handle to the
 * `scale` property of each channel that should use the mapping.
 */
export type SharedScaleHandle = {
    /**
     * Update the mapping for every consuming channel. Omitted fields retain
     * their previous values. Updates preserve the scale type and shader layout.
     * On band scales, `domain` sets category membership and `viewport` sets
     * the displayed rank window. Use `viewport: null` to show the full domain.
     * Set `gapEnabled: true` at creation to add grouping gaps later.
     */
    update(
        values: Partial<
            Pick<
                ChannelScale,
                | "domain"
                | "range"
                | "viewport"
                | "gapPositions"
                | "gapWidth"
                | "gapDomain"
                | "paddingInner"
                | "paddingOuter"
                | "align"
            >
        >
    ): void;
    /** Release the scale after its consuming marks are destroyed. */
    destroy(): void;
};

export type ChannelScale = {
    /** Imported implementation used by shader generation and resource planning. */
    definition?: ScaleDef;

    /** Which scale function to apply before mapping to range values. */
    type: string;

    /** Domain for scale mapping; band/ordinal domains list category IDs. */
    domain?: number[];

    /** Band scales only: displayed rank window, separate from category membership. */
    viewport?: ScaleViewport | null;

    /** Range for scale mapping or a sequential interpolator (0..1 -> CSS color). */
    range?: Array<number | number[] | string> | ColorInterpolatorFn;

    /**
     * Interpolation factory for color ranges; only used for vec4 color ranges.
     * Accepts d3-interpolate factories (e.g., interpolateHcl or
     * interpolateRgb.gamma(2.2)) and other compatible interpolators.
     */
    interpolate?: ColorInterpolatorFactory;

    /** Base for log scales. */
    base?: number;

    /** Exponent for pow scales (sqrt uses 0.5). */
    exponent?: number;

    /** Constant for symlog scales. */
    constant?: number;

    /** Clamp values to the domain/range for continuous scales. */
    clamp?: boolean;

    /** Round continuous scale outputs to the nearest integer (scalar outputs only). */
    round?: boolean;

    /** Inner padding for band scales. */
    paddingInner?: number;

    /** Outer padding for band scales. */
    paddingOuter?: number;

    /** Alignment for band scales. */
    align?: number;

    /** Band position within the step (0..1). */
    band?: number;

    /** Enable grouping gaps even when initial cuts or width are zero. */
    gapEnabled?: boolean;
    /** Integer gap boundaries for an unshared channel: dense category ranks for band scales, coordinates for index scales. */
    gapPositions?: readonly number[] | null;
    /** Gap width in logical pixels. Default: 6. Zero/null disables visible gaps. */
    gapWidth?: number | null;
    /** Index scales only: fractional cut ranks at domain edges during navigation. */
    gapDomain?: readonly number[];
    /** Placement axis, inferred from x/y channel names when omitted. */
    gapAxis?: "x" | "y";
    /** Select the before side at an exclusive interval end. */
    gapBefore?: boolean;
    /** Raw endpoint channel used to orient an explicit half-open interval. */
    gapPeer?: string;
};

export type DefinedChannelScale = ChannelScale & {
    definition: ScaleDef;
};

/** Decode a u32 color series into normalized RGBA, with red in the least significant byte. */
export const rgba8Unorm: Readonly<DefinedChannelScale>;

export type ConfiguredScale<T extends string> = DefinedChannelScale & {
    type: T;
};

export type ScaleOptions = Omit<ChannelScale, "type" | "definition">;

export type LinearScaleOptions = Pick<
    ChannelScale,
    "domain" | "range" | "interpolate" | "clamp" | "round"
>;

/** Input typing rules used by channel validation and scale metadata. */
export type ScaleInputRule = "any" | "numeric" | "u32";

/** Output typing rules used by channel validation and scale metadata. */
export type ScaleOutputRule = "same" | "f32";

/** Stop-array categories used by scale resource planning. */
export type ScaleStopKind = "continuous" | "threshold" | "piecewise";

/** Resource rules used by the renderer to allocate scale buffers/textures. */
export type ScaleResourceRules = {
    /**
     * Base domain/range kind for uniform-backed domain/range arrays.
     * Use null when the scale has no uniform domain/range (e.g., ordinal uses
     * domain map + range buffers instead).
     */
    stopKind: ScaleStopKind | null;

    /** True when piecewise variants can be produced from this scale. */
    supportsPiecewise?: boolean;

    /** True when the scale needs a domain-to-index hash map buffer. */
    needsDomainMap?: boolean;

    /** True when the scale needs an ordinal range buffer. */
    needsOrdinalRange?: boolean;
};

/** Resolved resource requirements for a scale + channel pair. */
export type ScaleResourceRequirements = {
    stopKind: ScaleStopKind | null;
    needsDomainMap: boolean;
    needsOrdinalRange: boolean;
};

/** Uniform metadata for scale-specific parameters (base, exponent, padding). */
export type ScaleUniformParam = {
    prefix: string;
    defaultValue: number;
    prop?:
        | "base"
        | "exponent"
        | "constant"
        | "paddingInner"
        | "paddingOuter"
        | "align"
        | "band";
};

/** Parameters passed to scale-specific WGSL emitter functions. */
export type ScaleEmitParams = {
    /** Channel name used for function naming and uniform lookups. */
    name: string;

    /** Override for the generated function name (defaults to name). */
    functionName?: string;

    /** Scale config for custom emitters that need direct access. */
    scaleConfig?: ChannelScale;

    /** WGSL expression for the raw value (buffer read or literal/uniform). */
    rawValueExpr: string;

    /** Scalar type of the raw input when inputComponents is 1. */
    inputScalarType: ScalarType;

    /** Vector width of the raw input value. */
    inputComponents: 1 | 2 | 4;

    /** Vector width expected by the mark shader for the scaled output. */
    outputComponents: 1 | 2 | 4;

    /** Scalar type of the scaled output when outputComponents is 1. */
    outputScalarType: ScalarType;

    /** True when inputs should be clamped to the domain extent. */
    clamp: boolean;

    /** True when scalar outputs should be rounded. */
    round: boolean;

    /** Domain length for scales that use fixed-size arrays. */
    domainLength: number;

    /** Range length for scales that use fixed-size arrays. */
    rangeLength: number;

    /** True when the scale is in piecewise mode. */
    isPiecewise: boolean;

    /** Name of the domain-map buffer for sparse ordinal domains (if any). */
    domainMapName?: string | null;

    /** True when the output is read from a ramp texture. */
    useRangeTexture?: boolean;
};

/** Common parameter subset for continuous scale emitters. */
export type ContinuousEmitParams = Pick<
    ScaleEmitParams,
    | "name"
    | "functionName"
    | "rawValueExpr"
    | "inputScalarType"
    | "clamp"
    | "round"
    | "useRangeTexture"
>;

/** Mutable state used by scale pipeline steps. */
export type ScalePipelineState = {
    expr: string;
    body: string;
};

/** Pipeline step that transforms the current expression and emitted WGSL. */
export type ScalePipelineStep = (
    state: ScalePipelineState
) => ScalePipelineState;

/** Parameters for the pipeline-based WGSL emitter. */
export type ScalePipeline = {
    name: string;
    functionName?: string;
    rawValueExpr: string;
    steps: ScalePipelineStep[];
    returnType: string;
    useRangeTexture?: boolean;
};

/** Scale-specific WGSL emitter for `getScaled_*` helpers. */
export type ScaleEmitter = (params: ScaleEmitParams) => string;

/**
 * Shared scale IO contract used by validation, analysis, and codegen.
 */
export type ScaleIOContext = {
    /** Channel name used for diagnostics and uniform lookups. */
    name: string;
    /** Vector width of the raw input value before scaling. */
    inputComponents: 1 | 2 | 4;
    /** Vector width expected by the mark shader after scaling. */
    outputComponents: 1 | 2 | 4;
    /** Scalar type of the raw input when inputComponents is 1. */
    scalarType: ScalarType;
    /** Scalar type of the scaled output when outputComponents is 1. */
    outputScalarType: ScalarType;
};

/**
 * Parameters for `getScaled_*` WGSL emission.
 */
export type ScaleFunctionParams = ScaleIOContext & {
    /** Imported behavior that emits the scale's WGSL helper. */
    scaleDef: ScaleDef;
    /** Override for the generated function name (defaults to name). */
    functionName?: string;
    /** WGSL expression for the raw value (buffer read or literal/uniform). */
    rawValueExpr: string;
    /** Full scale config for detecting piecewise scales and clamp behavior. */
    scaleConfig?: ChannelScale;
    /** Storage buffer identifier for ordinal/band domain lookup, if used. */
    domainMapName?: string | null;
    /** Whether to map scale output through a color ramp texture. */
    useRangeTexture?: boolean;
};

/**
 * Context passed to scale-specific validation helpers.
 * This mirrors the channel analysis used by the shader builder.
 */
export type ScaleValidationContext = ScaleIOContext & {
    channel: LocalChannelConfigInput;
    scaleType: ChannelScale["type"];
    isPiecewise: boolean;
    needsDomainMap: boolean;
    allowsScalarToVector: boolean;
    isContinuousScale: boolean;
    rangeIsFunction: boolean;
    rangeIsColor: boolean;
};

/** Scale-specific validation result (null means OK). */
export type ScaleValidationResult = string | null;

/** Stop-array lengths for uniform-backed scales. */
export type ScaleStopLengths = {
    domainLength: number;
    rangeLength: number;
};

/** Parameters passed to scale-specific stop-length hooks. */
export type ScaleStopLengthParams = {
    name: string;
    kind: ScaleStopKind;
    scale: ChannelScale;
};

/** Parameters passed to scale-specific domain normalization hooks. */
export type ScaleDomainNormalizeParams = {
    name: string;
    scale: ChannelScale;
    domain: unknown;
    domainLength: number;
};

/** Parameters passed to scale-specific domain-map normalization hooks. */
export type ScaleDomainMapParams = {
    name: string;
    scale: ChannelScale;
    domain: ArrayLike<number>;
};

/** Result of a scale-specific domain-map normalization hook. */
export type ScaleDomainMapUpdate = {
    domainMap: number[];
    domainUniform?: number[];
};

/**
 * Scale definition contract. This combines metadata, resource requirements,
 * and the WGSL emitter used for scale-specific shader code.
 */
export type ScaleDef = {
    /** Diagnostic name; dispatch uses the definition value, not this string. */
    readonly type: string;

    input: ScaleInputRule;
    output: ScaleOutputRule;
    /** Extra uniforms required by the scale (e.g. base, exponent, padding). */
    params: ScaleUniformParam[];
    /**
     * Continuous scales map numeric inputs to numeric outputs and support clamping
     * and interpolated ranges (linear/log/pow/sqrt/symlog).
     */
    continuous: boolean;

    /** Resource hints used for allocating buffers and textures. */
    resources: ScaleResourceRules;

    /**
     * Vector output policy for the scale. "interpolated" allows vector outputs
     * only when using interpolated/color ranges.
     */
    vectorOutput?: "never" | "interpolated" | "always";

    /**
     * Whether the scale can accept u32 input even when the channel spec expects
     * f32 (useful for ordinal/band/index ids).
     */
    allowsU32InputOverride?: boolean;

    /**
     * Whether the scale can accept f32 input when the mark channel stores
     * u32 output (useful for numeric threshold encodings of enum channels).
     */
    allowsF32InputOverride?: boolean;

    /**
     * Whether the scale can accept packed u32 input (two components) while
     * producing scalar output (used by the high-precision index scale).
     */
    allowsPackedScalarInput?: boolean;

    /**
     * Optional WGSL snippet implementing the scale helpers (scaleLinear, etc).
     * This is stitched into the global shader prelude with dependencies.
     */
    wgsl?: string;

    /**
     * Optional list of scale names whose WGSL must be emitted before this scale.
     */
    wgslDeps?: ScaleDef[];

    /** Optional scale-specific validation hook. */
    validate?: (context: ScaleValidationContext) => ScaleValidationResult;

    /** Optional hook for computing stop-array lengths. */
    getStopLengths?: (
        params: ScaleStopLengthParams
    ) => ScaleStopLengths | undefined;

    /** Optional hook for normalizing continuous domain values. */
    normalizeDomain?: (
        params: ScaleDomainNormalizeParams
    ) => number[] | undefined;

    /** Optional hook for normalizing ordinal domain maps and related uniforms. */
    normalizeDomainMap?: (
        params: ScaleDomainMapParams
    ) => ScaleDomainMapUpdate | null;

    /** WGSL emitter that produces the scale function for this definition. */
    emit: ScaleEmitter;
};

export type ChannelConfigCommon = {
    /** Vector width when series data stores packed vectors (e.g., RGBA). */
    components?: 1 | 2 | 4;

    /** Vector width of series data when it differs from the output components. */
    inputComponents?: 1 | 2 | 4;

    /** Default if no series data or value is supplied. */
    default?: NumericValue;

    /** Conditional overrides applied when selection predicates match. */
    conditions?: ChannelCondition[];
} & Pick<ChannelScale, "band" | "gapAxis" | "gapBefore" | "gapPeer">;

/** Scale-capable channel config. Used by both input and resolved variants. */
export type ChannelConfigWithScale = ChannelConfigCommon & {
    /** Scale applied to raw (domain-space) values. */
    scale: ChannelScale;
};

/** Range-space config without scale. Used by both input and resolved variants. */
export type ChannelConfigWithoutScale = ChannelConfigCommon & {
    /** Range-space values; no scale transformation. */
    scale?: never;
};

/** Utility type for requiring specific keys when resolving configs. */
export type RequireKeys<T, K extends keyof T> = T & Required<Pick<T, K>>;

/** Input shape for series-backed channels; data/type may be supplied later. */
export type SeriesChannelConfigInput = {
    /** Columnar data for this channel. Scalar `u32` series may use
     * `Uint8Array` or `Uint16Array` for packed storage. */
    data?: TypedArray;

    /** Scalar element type for series data. */
    type?: ScalarType;

    /** Value is not used for series data. */
    value?: never;
};

/** Input shape for value-backed channels; value/type may be supplied later. */
export type ValueChannelConfigInput = {
    /** Uniform value in range space (used directly). */
    value?: NumericValue;

    /** Scalar element type for value data. */
    type?: ScalarType;

    /** When true, value is provided via uniforms; otherwise emitted as WGSL constants. */
    dynamic?: boolean;

    /** Series data is not used for value channels. */
    data?: never;
};

/** User-supplied configs; may be partial because defaults are filled later. */
export type ChannelConfigWithScaleInput = (
    SeriesChannelConfigInput | ValueChannelConfigInput
) &
    ChannelConfigCommon & { scale: ChannelScale | SharedScaleHandle };

/** User-supplied configs; may be partial because defaults are filled later. */
export type ChannelConfigWithoutScaleInput = (
    SeriesChannelConfigInput | ValueChannelConfigInput
) &
    ChannelConfigWithoutScale;

/** @internal Input after resolving any shared scale handle. */
export type LocalChannelConfigInput = (
    SeriesChannelConfigInput | ValueChannelConfigInput
) &
    (ChannelConfigWithScale | ChannelConfigWithoutScale);

/** Any user-facing channel config (may omit data/value until normalized). */
export type ChannelConfigInput =
    ChannelConfigWithScaleInput | ChannelConfigWithoutScaleInput;

/** Channel config allowed inside conditions (no defaults or nested conditions). */
export type ConditionalChannelConfigInput = Omit<
    ChannelConfigInput,
    "conditions" | "default"
> & {
    /** Allow conditional value channels to opt into uniform-backed updates. */
    dynamic?: boolean;
};

/** Resolved series config after normalization (data/type required). */
export type SeriesChannelConfig = RequireKeys<
    SeriesChannelConfigInput,
    "data" | "type"
>;

/** Resolved value config after normalization (value required). */
export type ValueChannelConfig = RequireKeys<ValueChannelConfigInput, "value">;

export type SeriesChannelConfigWithScale = SeriesChannelConfig &
    ChannelConfigWithScale;
export type SeriesChannelConfigWithoutScale = SeriesChannelConfig &
    ChannelConfigWithoutScale;
export type ValueChannelConfigWithScale = ValueChannelConfig &
    ChannelConfigWithScale;
export type ValueChannelConfigWithoutScale = ValueChannelConfig &
    ChannelConfigWithoutScale;

/** Internal shape after normalization: every channel is series or value. */
export type ChannelConfigResolved = (
    | SeriesChannelConfigWithScale
    | SeriesChannelConfigWithoutScale
    | ValueChannelConfigWithScale
    | ValueChannelConfigWithoutScale
) & {
    /** @internal Logical channel owning a synthetic conditional branch. */
    conditionOf?: string;
    /** @internal Shared resource resolved during channel normalization. */
    sharedScale?: SharedScaleHandle;
};

/** Public-facing channel config type (input form). */
export type ChannelConfig = ChannelConfigInput;

export type RectChannelName =
    | "opacity"
    | "uniqueId"
    | "x"
    | "x2"
    | "y"
    | "y2"
    | "xOffset"
    | "x2Offset"
    | "yOffset"
    | "y2Offset"
    | "xClampRange"
    | "yClampRange"
    | "fill"
    | "stroke"
    | "fillOpacity"
    | "strokeOpacity"
    | "strokeWidth"
    /**
     * Full-width border placement: 0 inside, 1 center (default), 2 outside.
     * Nominal bounds and corner radii stay fixed. Hatch stripe width remains
     * strokeWidth regardless of border alignment.
     */
    | "strokeAlign"
    | "cornerRadiusTopRight"
    | "cornerRadiusBottomRight"
    | "cornerRadiusTopLeft"
    | "cornerRadiusBottomLeft"
    | "minWidth"
    | "minHeight"
    | "minOpacity"
    | "shadowOffsetX"
    | "shadowOffsetY"
    | "shadowBlur"
    | "shadowOpacity"
    | "shadowColor"
    | "hatchPattern";

export type RectChannels = Partial<Record<RectChannelName, ChannelConfigInput>>;

export type PointChannelName =
    | "opacity"
    | "xClampRange"
    | "yClampRange"
    | "uniqueId"
    | "x"
    | "y"
    | "size"
    | "shape"
    | "strokeWidth"
    | "dx"
    | "dy"
    | "fill"
    | "stroke"
    | "fillOpacity"
    | "strokeOpacity"
    | "angle"
    | "gradientStrength"
    /**
     * Stroke placement: 0 inside, 1 center (default), 2 outside.
     * Path-backed points clamp stroke widths to the atlas distance range;
     * fixed analytic circles do not have this limit.
     */
    | "strokeAlign"
    /** Optional alignment override for the reserved stroke-only point symbols. */
    | "strokeOnlyAlign"
    | "minPickingSize";

export type PointChannels = Partial<
    Record<PointChannelName, ChannelConfigInput>
>;

export type BuiltinPointShape =
    | "circle"
    | "square"
    | "cross"
    | "diamond"
    | "triangle-up"
    | "triangle-right"
    | "triangle-down"
    | "triangle-left"
    | "tick-up"
    | "tick-right"
    | "tick-down"
    | "tick-left"
    | "x"
    | "+";

/** Built-in name or a closed SVG path string centered at the origin. */
export type PointShape = BuiltinPointShape | string;

export type PointMarkConfig = MarkConfig<"point"> & {
    /** Fixed shape. A fixed circle selects the analytic fast path. */
    shape?: PointShape;
    /** Finite table addressed by the numeric shape channel. */
    shapes?: readonly PointShape[];
};

export type RuleChannelName =
    | "xClampRange"
    | "yClampRange"
    | "uniqueId"
    | "x"
    | "x2"
    | "y"
    | "y2"
    | "xOffset"
    | "x2Offset"
    | "yOffset"
    | "y2Offset"
    /** Body thickness in logical pixels. Nonpositive sizes hide the rule. */
    | "size"
    /** Paint for the rule's body. */
    | "fill"
    | "fillOpacity"
    /** Paint for the rule's border. */
    | "stroke"
    | "strokeOpacity"
    /** Border width in logical pixels. Defaults to zero. */
    | "strokeWidth"
    /** Alignment: 0 inside, 1 center, 2 outside (default). */
    | "strokeAlign"
    /** Opacity of the combined fill and stroke. Defaults to 1. */
    | "opacity"
    | "minLength"
    /** Use 0 for butt (default), 1 for square, or 2 for round endpoint caps. */
    | "strokeCap"
    | "strokeDash"
    /** Dash phase in logical pixels. Negative values are allowed. Defaults to zero. */
    | "strokeDashOffset";

export type RuleChannels = Partial<Record<RuleChannelName, ChannelConfigInput>>;

export type LinkChannelName =
    | "xClampRange"
    | "yClampRange"
    | "uniqueId"
    | "x"
    | "x2"
    | "y"
    | "y2"
    | "xOffset"
    | "x2Offset"
    | "yOffset"
    | "y2Offset"
    | "size"
    | "color"
    | "opacity";

export type LinkChannels = Partial<Record<LinkChannelName, ChannelConfigInput>>;

/** Specify xEnd and x2End for vertical ribbons, or yEnd and y2End for horizontal ones.
 * The two intervals are directed. A reversed correspondence crosses once.
 * Stroke width is in logical pixels and defaults to zero. */
export type RibbonChannels = Partial<
    Record<
        | Exclude<LinkChannelName, "color" | "size">
        | "xEnd"
        | "x2End"
        | "yEnd"
        | "y2End"
        | "fill"
        | "stroke"
        | "fillOpacity"
        | "strokeOpacity"
        | "strokeWidth",
        ChannelConfigInput
    >
>;

export type RibbonMarkProperties = {
    /** Diagonal cubic sides (default) or straight segments. */
    linkShape: "diagonal" | "line";
};

export type ArrowChannelName =
    /**
     * Opacity of the whole arrow, including repeated heads. Defaults to 1.
     * Picking ignores this value.
     */
    | "opacity"
    | "xClampRange"
    | "yClampRange"
    | "uniqueId"
    | "x"
    | "x2"
    | "y"
    | "y2"
    | "xOffset"
    | "x2Offset"
    | "yOffset"
    | "y2Offset"
    | "fill"
    | "stroke"
    | "fillOpacity"
    | "strokeOpacity"
    | "strokeWidth"
    /**
     * Full-width border alignment: 0 inside, 1 center (default), 2 outside.
     * Nominal fill, open-head arm thickness and repeated-head spacing are
     * independent of the border width and alignment.
     */
    | "strokeAlign"
    | "size"
    | "direction";

export type ArrowChannels = Partial<
    Record<ArrowChannelName, ChannelConfigInput>
>;

export type TextChannelName =
    | "xClampRange"
    | "yClampRange"
    | "uniqueId"
    | "x"
    | "x2"
    | "y"
    | "y2"
    | "xOffset"
    | "x2Offset"
    | "yOffset"
    | "y2Offset"
    | "text"
    | "size"
    | "angle"
    | "dx"
    | "dy"
    | "align"
    | "baseline"
    | "fill"
    | "stroke"
    | "fillOpacity"
    | "opacity"
    | "strokeOpacity"
    | "strokeWidth"
    | "shadowColor"
    | "shadowOpacity"
    | "shadowOffsetX"
    | "shadowOffsetY"
    | "shadowBlur";

export type TextStringChannelConfigInput =
    | (Omit<SeriesChannelConfigInput, "data" | "type"> & {
          data: string[];
          type?: "u32";
      })
    | (Omit<ValueChannelConfigInput, "value" | "type"> & {
          value: string;
          type?: "u32";
      });

export type TextChannels = Omit<
    Partial<Record<TextChannelName, ChannelConfigInput>>,
    "text"
> & { text?: ChannelConfigInput | TextStringChannelConfigInput };

export type TextSeries = Record<string, TypedArray | string | string[]> & {
    text: string | string[];
};

export type TextLayout = {
    glyphIds: Uint32Array;
    stringIndex: Uint32Array;
    xOffset: Float32Array;
    yOffset?: Float32Array | null;
    textWidth: Float32Array;
    textHeight: Float32Array;
    fontSize: number;
    lineAdvance: number;
    ascent: number;
    descent: number;
};

export type TextMarkOptions = {
    /** Line advance in ems and fractional horizontal and vertical alignment within a block. */
    multiline?: { advance: number; align: number; baseline: number };
    font?: import("./fonts/trueTypeFont.js").TrueTypeFont;
    fontSize?: number;
    lineHeight?: number;
    letterSpacing?: number;
    paddingX?: number;
    paddingY?: number;
    flushX?: boolean;
    flushY?: boolean;
    squeeze?: boolean;
    logoLetters?: boolean;
    /** Logical-pixel text bounds as [x1, y1, x2, y2]. */
    viewport?: [number, number, number, number];
    /** Fade widths at the top, right, bottom, and left viewport edges. */
    viewportEdgeFadeWidth?: [number, number, number, number];
    /** Fade distances at the top, right, bottom, and left viewport edges. */
    viewportEdgeFadeDistance?: [number, number, number, number];
};

export type ArrowMarkOptions = {
    /** Arrow-head angle in degrees. */
    headAngle?: number;
    /** Arrow-head notch angle in degrees. */
    headNotchAngle?: number;
    minSize?: number;
    headWidth?: number;
    startNotch?: boolean;
    minStemLength?: number;
    headSpacing?: number | null;

    /** Align repeated head centers to the local viewport origin or start at the tip. */
    headAnchor?: "endpoint" | "viewport";
    stem?: boolean;
    headShape?: "triangle" | "open";
    headPlacement?: "inside" | "outside";
};

export type ArrowMarkProperties = Required<ArrowMarkOptions>;

export type LinkShape = "arc" | "dome" | "diagonal" | "line" | "orthogonal";

export type LinkOrient = "vertical" | "horizontal";

export type LinkMarkOptions = {
    /** Minimum picking width in logical pixels; does not affect visible width. Default: 3. */
    minPickingSize?: number;

    /** Number of curve segments used for tessellation. */
    segments?: number;

    /** Path shape. Orthogonal uses two straight legs with butt caps and a miter join. */
    linkShape?: LinkShape;

    /** Orientation for dome, diagonal, and orthogonal shapes. Orthogonal keeps the source coordinate along this axis at its elbow (horizontal: x/y2; vertical: x2/y). */
    orient?: LinkOrient;

    /** Height multiplier for arc shape. */
    arcHeightFactor?: number;

    /** Bow the arc to the right of the directed chord. The default bows left. */
    flipArc?: boolean;

    /** Minimum arc height in pixels. */
    minArcHeight?: number;

    /** Clamp very long arcs to keep endpoint precision stable when zoomed in (pixels). */
    maxChordLength?: number;

    /** Clamp arc apex to viewport bounds. */
    clampApex?: boolean;

    /** Fade arcs and domes by perpendicular distance from their endpoint baseline in logical pixels. */
    arcFadingDistance?: [number, number];

    /** Disable arc fading on renderer-generated second order partitions. Default: false. */
    noFadingOnSecondPass?: boolean;
};

export type LinkMarkProperties = Required<LinkMarkOptions>;

export type TextMarkProperties = {
    viewport: [number, number, number, number];
    viewportEdgeFadeWidth: [number, number, number, number];
    viewportEdgeFadeDistance: [number, number, number, number];
    paddingX: number;
    paddingY: number;
    flushX: boolean;
    flushY: boolean;
    squeeze: boolean;
    logoLetters: boolean;
};

export type MarkConfig<T extends MarkType = MarkType> = {
    channels: T extends "rect"
        ? RectChannels
        : T extends "point"
          ? PointChannels
          : T extends "rule"
            ? RuleChannels
            : T extends "ribbon"
              ? RibbonChannels
              : T extends "link"
                ? LinkChannels
                : T extends "arrow"
                  ? ArrowChannels
                  : T extends "text"
                    ? TextChannels
                    : Record<string, ChannelConfigInput>;

    /**
     * Number of instances to draw. If omitted, the count is inferred from
     * series buffer lengths when possible.
     */
    count?: number;

    /** Fixed placement selection mode for the retained mark. */
    placementIndex?: { source: "draw" } | { data: Uint32Array; type: "u32" };
} & (T extends "rule"
    ? {
          /**
           * Dash patterns for rule marks. Each pattern is an even-length array
           * of segment lengths expressed in stroke-width units.
           */
          dashPatterns?: number[][];
      }
    : unknown) & {
        /** Non-visual scalar series used by visibility predicates. */
        inputs?: Record<string, ScalarInputConfig>;
        /** Retained scalar uniforms used by visibility predicates. */
        scalarSlots?: Record<string, ScalarSlotConfig>;
        /** Immutable predicate controlling mark visibility and picking. */
        visibleWhen?: VisibilityPredicate;
        /** Declarative conditional draw ordering in ordinary rendering. */
        order?: MarkOrder;
    } & (T extends "link" ? LinkMarkOptions : unknown) &
    (T extends "text" ? TextMarkOptions : unknown) &
    (T extends "ribbon" ? Partial<RibbonMarkProperties> : unknown) &
    (T extends "arrow" ? ArrowMarkOptions : unknown);

export type RendererOptions = {
    alphaMode?: GPUCanvasAlphaMode;
    format?: GPUTextureFormat;
    /** Called when asynchronous renderer work requires the host to draw again. */
    onInvalidate?: () => void;
    /** Called once when the device is unexpectedly lost. No recovery is attempted. */
    onDeviceLoss?: (info: GPUDeviceLostInfo) => void;
};

export type MarkCreationOptions = {
    /** Diagnostic owner shown in WebGPU resource labels. */
    label?: string;
};

export type MarkProgramCreationContext = {
    /** Resolved diagnostic owner, including the renderer-generated fallback. */
    label: string;
};

export type GlobalUniforms = {
    width: number;
    height: number;
    dpr: number;
};

export type DrawRect = {
    x: number;
    y: number;
    width: number;
    height: number;
};

export type DrawVisibleRange = {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    cullX: boolean;
    cullY: boolean;
};

export type MarkOrder = Readonly<{
    /** Selection predicate used to partition the mark's instances. Empty selections use one draw. */
    when: SelectionPredicate;
    /** Whether matching instances are painted first or last. Defaults to last. */
    matching?: "first" | "last";
}>;

export type PlacementSetData = {
    /** Packed viewport-local normalized [x, y, width, height] rectangles. */
    rectangles: Float32Array;
};

export type PlacementSetHandle = {
    readonly placementSetId: number;
    readonly count: number;
    replace(data: PlacementSetData): void;
    destroy(): void;
};

export type DrawPlacement = {
    set: Pick<PlacementSetHandle, "placementSetId">;
    index?: number;
    clipToPlacement?: "x" | "y" | "xy";
};

export type DrawCommand = {
    /** Retained mark whose resources are reused for this occurrence. */
    mark: Pick<MarkHandle, "markId">;
    /**
     * Logical-pixel draw frame. Cartesian positions are offsets from its origin.
     * Use scissor to clip geometry to the frame.
     * Defaults to the full logical canvas.
     */
    viewport?: DrawRect;
    /**
     * Turn the completed draw inside its canvas-space viewport. Defaults to
     * "identity". Either 90-degree turn exchanges local width and height.
     * A 180-degree turn preserves both dimensions.
     * Scale ranges and visibleRange stay local. Scissors and scope bounds stay
     * in canvas coordinates. Placement rectangles and clipToPlacement axes
     * are relative to the local draw before rotation.
     */
    orientation?: "identity" | "rotate-90-ccw" | "rotate-180" | "rotate-90-cw";
    /** Logical-pixel clipping rectangle in canvas coordinates. Defaults to the full canvas. */
    scissor?: DrawRect;
    /** Optional directional culling bounds in logical pixels. Point marks use quad overlap. */
    visibleRange?: DrawVisibleRange;
    /** First logical retained instance to draw. Defaults to zero. */
    firstInstance?: number;
    /** Number of logical instances to draw. Defaults to the remaining count. */
    instanceCount?: number;
    /**
     * Hint that a large point draw has many invisible instances in its
     * requested instance range. `"scissor"` also culls to the draw's clip.
     */
    compactVisibility?: boolean | "scissor";
    placement?: DrawPlacement;
};

export type RenderScope = {
    /** Ordered retained draws and nested semantic scopes. */
    items: Iterable<RenderItem>;
    /** Logical-pixel bounds available for clipping or isolation. */
    bounds: DrawRect;
    /** Opacity applied once to the scope's combined contents. */
    opacity?: number;
    /** Diagnostic owner used to relate physical GPU passes to this scope. */
    label?: string;
};

export type RenderItem = DrawCommand | RenderScope;

export type RenderFrame = {
    /** Ordered mark occurrences. Defaults to all retained marks in creation order. */
    draws?: Iterable<DrawCommand>;
    /** Ordered draws and semantic scopes. Takes precedence over draws. */
    items?: Iterable<RenderItem>;
    /** Canvas clear color. Defaults to opaque white. */
    clearColor?: GPUColor;
};

export type DetachedTargetHandle = {
    readonly canvas: HTMLCanvasElement;
    /** Draw using this target's logical dimensions without changing live globals. */
    render(frame?: RenderFrame): void;
    /** Wait for all previously submitted work before reading the canvas. */
    onSubmittedWorkDone(): Promise<void>;
    /** Unconfigure the detached canvas. Safe to call repeatedly. */
    destroy(): void;
};

export type ProgramDrawOptions = {
    firstInstance: number;
    instanceCount: number;
    sampleCount: 1 | 4;
    placement?: {
        bindGroup: GPUBindGroup;
        count: number;
        index?: number;
        clipToPlacement?: "x" | "y" | "xy";
        clipMode?: number;
    };
};

export type RenderPassState = {
    setPipeline(pipeline: GPURenderPipeline): void;
    setBindGroup(
        index: number,
        bindGroup: GPUBindGroup,
        dynamicOffsets?: readonly number[]
    ): void;
};

export class RendererError extends Error {}

export type MarkProgram<
    TSeries extends object = Record<string, SeriesData>,
    TProperties extends object = Record<never, never>,
> = {
    /** Immutable edge-antialiasing strategy selected when the program is created. */
    readonly antialiasing?: "shader" | "multisample";
    /** Number of logical instances accepted by retained draw ranges. */
    readonly drawCount: number;
    readonly count: number;
    readonly _placementIndex?: { source: "draw" | "series" };
    /** Renderer-internal normalized conditional ordering configuration. */
    readonly _order?: MarkOrder;
    /** Renderer-internal activity cache for the order predicate. */
    readonly _orderActive?: boolean;
    /** Translate a logical draw range to GPU instance indices. */
    resolveDrawRange(
        firstInstance: number,
        instanceCount: number
    ): { firstInstance: number; instanceCount: number };
    getSlotHandles(): Omit<MarkHandle<TSeries, TProperties>, "markId">;
    replaceSeries(channels: TSeries, count?: number): void;
    debugResources(label?: string): void;
    prepareDraw(state: RenderPassState, options: ProgramDrawOptions): void;
    preparePick(state: RenderPassState, options: ProgramDrawOptions): void;
    draw(pass: GPURenderPassEncoder, options: ProgramDrawOptions): void;
    destroy(): void;
};

export type MarkDefinition<
    TConfig = MarkConfig,
    TSeries extends object = Record<string, TypedArray>,
    TProperties extends object = Record<never, never>,
> = Readonly<{
    /** Diagnostic name; dispatch uses the definition value, not this string. */
    type: string;
    /** Immutable program/resource identity used by retained integrations. */
    getProgramKey?(config: TConfig): unknown;
    createProgram(
        renderer: Renderer,
        config: TConfig,
        context: MarkProgramCreationContext
    ): MarkProgram<TSeries, TProperties>;
}>;

/** Built-in numeric marks with an independent series layout. */
export type SeriesMarkDefinition<
    TConfig,
    TSeries extends object = Record<string, TypedArray>,
    TProperties extends object = Record<never, never>,
> = MarkDefinition<TConfig, TSeries, TProperties> & {
    /** @internal */ readonly seriesLayout: (
        renderer: Renderer,
        config: TConfig
    ) => unknown;
};

type DeferredData = Omit<SeriesChannelConfigInput, "data"> & {
    data: Series;
    default?: never;
};
type DeferredOptions = Omit<ChannelConfigCommon, "conditions" | "default"> & {
    scale?: ChannelScale | SharedScaleHandle;
};
type DeferredBranch = DeferredOptions &
    (
        | RequireKeys<DeferredData, "type">
        | RequireKeys<ValueChannelConfigInput, "value">
    );
export type DeferredChannel = DeferredOptions &
    (DeferredData | (ValueChannelConfigInput & { default?: NumericValue })) & {
        conditions?: readonly Condition<DeferredBranch>[];
    };

type DeferredConfig<M extends { channels: object }> = Omit<
    M,
    "channels" | "inputs" | "placementIndex"
> & {
    channels: Partial<Record<keyof M["channels"], DeferredChannel>>;
    inputs?: Record<string, { data: Series; type: ScalarType }>;
    placementIndex?: { source: "draw" } | { data: Series; type: "u32" };
};

// Read data from each union member separately. A constant channel can omit
// the property entirely, which would hide it from keyof on the union.
type ChannelData<T> = T extends object ? T[keyof T & "data"] : never;

// If a channel can supply a series, require it in every variant. Otherwise
// ChannelSeriesKeys could omit a column that the runtime layout needs.
type RequiredSeries<T> = {
    [K in keyof T as Series extends ChannelData<T[K]> ? K : never]-?: {
        data: Series;
    };
};

// Runtime channel dictionaries can mix constants and fields. Check their
// entries here and let the layout validate the actual names and required data.
// Literal configs keep exact keys and reject ambiguous optional markers.
type CheckedConfig<
    M extends { channels: object },
    C extends DeferredConfig<M>,
> = C & {
    channels: string extends keyof C["channels"]
        ? Record<string, DeferredChannel>
        : RequiredSeries<C["channels"]> &
              Record<Exclude<keyof C["channels"], keyof M["channels"]>, never>;
};

type ChannelSeriesKeys<T> = string extends keyof T
    ? string
    : {
          [K in keyof T]: T[K] extends { data: Series }
              ? K
              : T[K] extends { conditions: readonly (infer Branch)[] }
                ? Branch extends { channel: { data: Series } }
                    ? K
                    : never
                : never;
      }[keyof T];

type SeriesKeys<C extends { channels: object }> = Extract<
    | ChannelSeriesKeys<C["channels"]>
    | (C extends { inputs: infer I } ? keyof I : never)
    | (C extends { placementIndex: { data: Series } }
          ? "__placementIndex"
          : never),
    string
>;

export type PreparedMark<K extends string, P extends object> = MarkHandle<
    Record<K, TypedArray>,
    P
> & {
    series: {
        /** Compare formats without uploading. A changed width or alias requires a new mark. */
        canReplace(packet: PreparedSeries<K>): boolean;
        replace(packet: PreparedSeries<K>): void;
    };
};

export class Renderer {
    /** Update global viewport-related uniforms (pixel size + device pixel ratio). */
    updateGlobals(globals: GlobalUniforms): void;

    /** Create a same-device canvas target with independent logical globals. */
    createDetachedTarget(
        canvas: HTMLCanvasElement,
        globals: GlobalUniforms
    ): DetachedTargetHandle;

    /**
     * Derive cloneable requirements without creating a mark or GPU resources.
     * Narrow optional series() markers first so the inferred column names
     * match the layout.
     */
    seriesLayout<
        M extends { channels: object },
        S extends object,
        P extends object,
        const C extends DeferredConfig<M>,
    >(
        definition: SeriesMarkDefinition<M, S, P>,
        config: CheckedConfig<M, C>
    ): SeriesLayout<SeriesKeys<C>>;
    /** Create the first drawable frame directly from the packed series. */
    createMark<
        M extends { channels: object },
        S extends object,
        P extends object,
        const C extends DeferredConfig<M>,
    >(
        definition: SeriesMarkDefinition<M, S, P>,
        config: CheckedConfig<M, C>,
        options: MarkCreationOptions & {
            series: PreparedSeries<NoInfer<SeriesKeys<C>>>;
        }
    ): PreparedMark<SeriesKeys<C>, P>;

    /** Create a retained mark from an explicitly imported definition. */
    createMark<TConfig, TSeries extends object, TProperties extends object>(
        definition: MarkDefinition<TConfig, TSeries, TProperties>,
        config: TConfig,
        options?: MarkCreationOptions
    ): MarkHandle<TSeries, TProperties>;

    /** Create a retained, renderer-owned placement table. */
    createPlacementSet(data: PlacementSetData): PlacementSetHandle;

    /**
     * Create a shared mapping from a built-in linear, index, or band scale
     * configuration. Use two finite numeric range endpoints and an explicit
     * domain with two finite bounds (linear/index) or unique unsigned integer
     * category IDs (band).
     * Returns `undefined` for unsupported configurations. Those scales can
     * still be supplied directly to a channel.
     */
    createSharedScale(scale: ChannelScale): SharedScaleHandle | undefined;

    /** Log the GPU resources reserved by a mark to the console. */
    debugResources(markId: MarkId, label?: string): void;

    /**
     * Render (if needed) and read a pick id at the given canvas coordinate.
     */
    pick(x: number, y: number): Promise<number | null>;

    /** Draw an ordered frame of retained mark occurrences. */
    render(frame?: RenderFrame): void;

    /** Replace the ordered draw list used by the on-demand pick pass. */
    renderPicking(frame?: RenderFrame): void;

    /** Destroy GPU resources associated with a mark. */
    destroyMark(markId: MarkId): void;

    /** Destroy every renderer-owned GPU resource. Safe to call repeatedly. */
    destroy(): void;
}

export function createRenderer(
    canvas: HTMLCanvasElement,
    options?: RendererOptions
): Promise<Renderer>;

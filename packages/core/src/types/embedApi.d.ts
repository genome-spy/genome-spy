import { ScaleResolutionApi } from "./scaleResolutionApi.js";
import { TooltipHandler } from "../tooltip/tooltipHandler.js";
import { RootSpec } from "../spec/root.js";
import { GenomeSpyConfig } from "../spec/config.js";
import { Scalar } from "../spec/channel.js";
import { IntervalSelection } from "./selectionTypes.js";
import { ImportSpec, ViewSpec } from "../spec/view.js";
import { ViewSelector } from "../view/viewUtilTypes.js";
import { TransformDataOptions } from "./transformData.js";
export type {
    AnalysisTransformParams,
    AnalysisSampleParams,
    TransformDataOptions,
} from "./transformData.js";

/**
 * Embeds GenomeSpy into the DOM
 *
 * @param el HTMLElement or a query selector
 * @param spec A spec object or an URL to a JSON spec
 * @param options Options
 */
export type EmbedFunction = (
    el: HTMLElement | string,
    spec: RootSpec | string,
    options?: EmbedOptions
) => Promise<EmbedResult>;

/**
 * One exact TrueType face available to the WebGPU renderer.
 */
export interface FontCatalogEntry {
    /** Font-family name used by the visualization specification. */
    family: string;

    /** URL of a browser-fetchable TrueType (`.ttf`) font. */
    source: string | URL;

    /**
     * CSS-like numeric font weight.
     *
     * __Default value:__ `400`
     */
    weight?: number;

    /**
     * Font style.
     *
     * __Default value:__ `"normal"`
     */
    style?: "normal" | "italic";
}

export interface EmbedOptions {
    /**
     * Configuration objects that views can select by name in `config`.
     * Registering a name does not apply its defaults. The names are local
     * to this instance and independent of built-in themes.
     */
    configs?: Record<string, GenomeSpyConfig>;

    /**
     * Trusted functions that JSON views can call by name through
     * `import.generator`. Each function validates its own options and
     * synchronously returns a serializable view specification. Any spec
     * loaded by this instance can invoke these functions.
     */
    generators?: Record<string, (args: any) => ViewSpec>;

    /**
     * Test public records limited to direct encodings and retained fields.
     * @experimental
     * @internal
     */
    experimentalEncodedPublicFields?: boolean;

    /**
     * Saved manual choices to apply once before initial layout and data loading.
     * Entries for missing, ambiguous, or expression-controlled views are skipped.
     * The last eligible entry for a view wins.
     */
    initialVisibilityOverrides?: readonly ViewVisibilityOverride[];

    /**
     * In cooperative mode, ordinary wheel input scrolls an overflowing vertical
     * viewport or the page. Ctrl+wheel retains chart navigation and authored
     * wheel selections. The embedding application provides any Ctrl-zoom hint.
     *
     * __Default value:__ `"default"`
     */
    wheelBehavior?: "default" | "cooperative";

    /**
     * Animate layout changes such as moving or hiding views. Set to `false`
     * to apply the new layout immediately. Layout transitions always respect
     * the user's reduced-motion preference.
     *
     * __Default value:__ `true`
     */
    layoutTransitions?: boolean;

    /**
     * Rendering backend. `"auto"` uses WebGL2 when available and falls back to
     * the Canvas2D compatibility renderer. `"webgpu"` enables an experimental
     * proof-of-concept renderer for a narrow subset of marks. `"canvas"` does
     * not request WebGL or WebGPU and uses software-based datum picking.
     *
     * __Default value:__ `"auto"`
     */
    renderer?: "auto" | "webgl" | "canvas" | "webgpu";

    /**
     * Additional TrueType faces for WebGPU text rendering. Entries are matched
     * exactly by family, weight, and style and take precedence over GenomeSpy's
     * temporary example-font catalog. Registering entries does not load them;
     * each URL is fetched only if the initialized visualization requests it.
     * This option has no effect with the WebGL or Canvas2D renderers.
     */
    fontCatalog?: FontCatalogEntry[];

    /**
     * A function that allows retrieval of named data. There are two ways to provide named data:
     * 1. A data provider (this)
     * 2. Explicit updates using the `updateNamedData` method (the other).
     *
     * @deprecated Declare the dataset in the owning view and provide initial
     * rows through the specification or update it through
     * `EmbedResult.datasets.set()` for a top-level declaration or
     * `ViewHandle.datasets.set()` for a nested declaration.
     */
    namedDataProvider?: (name: string) => any[];

    /**
     * Custom tooltip handlers. Use `"default"` to override the default handler
     */
    tooltipHandlers?: Record<string, TooltipHandler>;

    /**
     * Where to put the input binding elements. The default is `"default"`, which means that
     * the input binding elements are placed in the same container as the GenomeSpy instance.
     */
    inputBindingContainer?: HTMLElement | "none" | "default";

    /**
     * A suggestion for the browser on the appropriate GPU setup for the WebGL
     * environment. This setting has no effect in Canvas2D mode.
     *
     * __Default value:__ `"default"` in `@genome-spy/core` and
     * `"high-performance"` in `@genome-spy/app`
     */
    powerPreference?: "default" | "high-performance" | "low-power";

    /**
     * Global defaults applied after the default GenomeSpy theme. Themes
     * selected by `spec.theme` and then `spec.config` override these defaults.
     */
    theme?: GenomeSpyConfig;

    /**
     * Creates a fresh dedicated worker for each view requesting worker execution.
     * Import `@genome-spy/core/worker` in the worker module. The prebuilt ES
     * browser bundle supplies a default factory. Core terminates the worker
     * when the region is disposed.
     * @experimental
     */
    dataflowWorkerFactory?: () => Worker;

    /**
     * Optional hook for handling launch and runtime errors. Return true to suppress default UI.
     */
    onError?: (error: unknown, container: HTMLElement) => boolean | void;

    /**
     * Links reported errors to locations in your specification.
     *
     * Called with a data definition, encoding branch, parameter, transform,
     * expression reference, or interaction configuration from your specification.
     * Return a string identifying that object, such as the JSON Pointer `"/encoding/x"` for
     * `{ field: "position", type: "quantitative" }`. Located errors include this
     * string and a relative property path in `SpecLocation`.
     * `getSpecErrorLocation(error)` reads it from errors delivered to `onError`
     * or rejected by `embed`. Data-loading reports expose `errorLocation` for
     * located processing errors and `origin` for the data definition itself.
     *
     * Return `undefined` if the definition's location is unknown. Equivalent data
     * definitions may share one source; its reports contain one definition's origin.
     */
    getSpecOrigin?: (fragment: object) => string | undefined;
}

/** A declaration identifier and property path within that declaration. */
export interface SpecLocation {
    /** String returned by `EmbedOptions.getSpecOrigin`; Core does not interpret it. */
    readonly origin: string;
    /** Property segments relative to the declaration, e.g. `["field"]` or `["expr"]`. */
    readonly path?: readonly (string | number)[];
}

/**
 * Runtime value type covered by the default embed parameter API.
 *
 * The default type covers scalar variable parameters and interval selections.
 * Object and array variable parameters are supported at runtime, but callers
 * should provide their own generic type when accessing them:
 *
 * `const param = api.getParam<MyValue>("myParam")`
 *
 * Current limitations:
 *
 * - Parameters are addressed by name only. Independent same-name parameters
 *   throw an ambiguity error.
 * - Computed `expr` parameters are readable but cannot be written.
 * - Point selections are exposed through `ParamNamespace.getSelection()`;
 *   they are not writable through the generic parameter API.
 */
export type ParamValue = Scalar | null | undefined | IntervalSelection;

/**
 * A handle for reading, writing, and subscribing to an explicit parameter.
 */
export interface ParamApi<T = ParamValue> {
    /**
     * Returns the current parameter value.
     */
    getValue: () => T;

    /**
     * Sets the parameter value. Computed `expr` parameters throw when set.
     */
    setValue: (value: T) => void;

    /**
     * Subscribes to parameter changes. Returns an unsubscribe function.
     */
    subscribe: (listener: (value: T) => void) => () => void;
}

/** A genomic endpoint in an interval snapshot. */
export interface ComplexLocusEndpoint {
    /** Chromosome or contig name. */
    readonly chrom: string;

    /** Zero-based position inside the chromosome or contig. */
    readonly pos: number;
}

/** An endpoint in an interval snapshot, numeric or genomic. */
export type IntervalEndpoint = number | ComplexLocusEndpoint;

/** A pair of interval endpoints in numeric or genomic coordinates. */
export type ComplexInterval = readonly [IntervalEndpoint, IntervalEndpoint];

/** Complex interval values keyed by positional channel, or `null` when clear. */
export type ComplexIntervals = Partial<
    Record<
        import("../spec/parameter.js").IntervalSelectionChannel,
        ComplexInterval | null
    >
>;

/**
 * Detached value of an interval selection.
 *
 * An interval is active when at least one configured channel has a range. The
 * numeric ranges are expressed in data-domain values, not canvas coordinates.
 * `complexIntervals` uses genomic `{ chrom, pos }` endpoints for locus
 * channels, while numeric channels retain numeric endpoints.
 */
export interface IntervalSnapshot {
    /** Discriminator for interval selection snapshots. */
    type: "interval";

    /** Whether at least one interval is currently set. */
    active: boolean;

    /** Selected range for each configured positional channel, or `null`. */
    intervals: Partial<
        Record<
            import("../spec/parameter.js").IntervalSelectionChannel,
            readonly [number, number] | null
        >
    >;

    /**
     * The same ranges with locus channels converted to `{ chrom, pos }`
     * endpoints. Numeric channels remain numeric and cleared channels are null.
     */
    complexIntervals: ComplexIntervals;
}

/**
 * Detached value of a point selection.
 *
 * Each row in `data` is a shallow copy of the selected datum without
 * GenomeSpy's internal picking identifier.
 */
export interface RecordPointSnapshot {
    /** Discriminator for point selection snapshots. */
    type: "point";

    /** Membership identifies individual records. */
    membership: "records";

    /** Whether at least one row is currently selected. */
    active: boolean;

    /** Selected data rows, in selection order. */
    data: ReadonlyArray<Readonly<Record<string, unknown>>>;
}

/** Detached raw category membership; values need not occur in loaded data. */
export interface CategoryPointSnapshot {
    type: "point";
    membership: "categories";
    active: boolean;
    encodings: readonly [
        import("../spec/parameter.js").CategorySelectionChannel,
    ];
    values: readonly (readonly [Scalar])[];
}

export type PointSnapshot = RecordPointSnapshot | CategoryPointSnapshot;

/** A detached snapshot of either an interval or point selection. */
export type SelectionSnapshot = IntervalSnapshot | PointSnapshot;

/**
 * Capability for reading, replacing, and clearing a row-backed point selection.
 *
 * Point selections identify records independently of their mark type. Obtain
 * this capability through a source unit view to replace membership by key.
 *
 * `"commit"` is accepted for future gesture-based point selections, such as a
 * lasso. For the current point-selection implementation, it has the same
 * delivery behavior as `"change"`.
 */
export interface RecordPointSelectionApi {
    /** Discriminator for this selection capability. */
    readonly type: "point";

    readonly membership: "records";

    /** Returns the current detached selection snapshot. */
    getValue: () => RecordPointSnapshot;

    /**
     * Subscribes to future selection updates and returns an unsubscribe
     * function. Delivery defaults to every change; `"commit"` is accepted for
     * symmetry with interval selections and follows the point selection's
     * normal update delivery.
     */
    subscribe: (
        listener: (value: RecordPointSnapshot) => void,
        options?: { delivery?: "change" | "commit" }
    ) => () => void;

    /**
     * Replaces membership using tuples in the source unit's encoding.key order.
     * Requires ready loaded records and unique keys. Invalid, missing, or
     * ambiguous keys reject the whole write; single selections accept at most
     * one tuple. Empty input clears without requiring data or encoding.key.
     * Membership refers to the current publication; clear/reapply after updates.
     */
    setValue: (keys: readonly (readonly Scalar[])[]) => void;

    /** Clears the selection and publishes the cleared state when it changed. */
    clear: () => void;
}

/** Scoped raw category membership. Writes require neither row keys nor data readiness. */
export interface CategoryPointSelectionApi {
    readonly type: "point";
    readonly membership: "categories";
    getValue: () => CategoryPointSnapshot;
    /** Point change and commit delivery are equivalent. */
    subscribe: (
        listener: (value: CategoryPointSnapshot) => void,
        options?: { delivery?: "change" | "commit" }
    ) => () => void;
    /** Replace the complete membership with detached one-value tuples. */
    setValue: (values: readonly (readonly Scalar[])[]) => void;
    clear: () => void;
}

export type PointSelectionApi =
    RecordPointSelectionApi | CategoryPointSelectionApi;

/**
 * Capability for reading, clearing, and testing membership in an interval
 * selection.
 */
export interface IntervalSelectionApi {
    /** Discriminator for this selection capability. */
    readonly type: "interval";

    /** Returns the current detached selection snapshot. */
    getValue: () => IntervalSnapshot;

    /**
     * Subscribes to future selection updates and returns an unsubscribe
     * function. Delivery defaults to every change; `"commit"` reports a
     * completed brush or a committed programmatic update.
     */
    subscribe: (
        listener: (value: IntervalSnapshot) => void,
        options?: { delivery?: "change" | "commit" }
    ) => () => void;

    /** Clears the selection and publishes the cleared state when it changed. */
    clear: () => void;

    /**
     * Tests whether a canvas point is inside the current interval selection.
     * Coordinates are CSS pixels relative to the embedded GenomeSpy canvas.
     * Requires an unambiguous interaction host; value reads and subscriptions
     * do not depend on host geometry.
     */
    contains: (point: { x: number; y: number }) => boolean;
}

/** A public capability for either a point or interval selection. */
export type SelectionApi = PointSelectionApi | IntervalSelectionApi;

/**
 * Parameters and selections resolved from one view's lexical scope.
 *
 * A scoped namespace resolves the nearest declaration in that view and its
 * ancestors. Use `EmbedResult.params` for the authored top-level scope or a
 * `ViewHandle.params` namespace for a particular view. Handles returned from
 * this namespace are live capabilities: operations fail after finalization or,
 * for a view-scoped namespace, after that view is removed.
 */
export interface ParamNamespace {
    /**
     * Returns a handle for a parameter declared in this scope or an ancestor.
     * Use a generic type argument when the parameter contains an object or
     * array value.
     */
    get: <T = ParamValue>(name: string) => ParamApi<T>;

    /**
     * Returns a capability for a named point or interval selection.
     *
     * Throws when the name is not declared as a supported selection in this
     * scope.
     */
    getSelection: (name: string) => SelectionApi;
}

/**
 * Native input delivered before GenomeSpy handles an event. The listener is
 * synchronous; call `sourceEvent.preventDefault()` here when browser-level
 * cancellation is required. Use mark subscriptions for work that may await
 * picking.
 *
 * The point uses CSS-pixel coordinates relative to the embedded canvas. Calling
 * `preventViewDefault()` vetoes Core's default interaction while leaving
 * browser-level cancellation to `sourceEvent.preventDefault()`. Use this API
 * for input at the canvas level; use `ViewHandle.marks` for interactions tied
 * to a picked mark.
 */
export interface NativeEvent {
    /** Browser event that triggered the input. */
    readonly sourceEvent: Event;

    /** Canvas-relative CSS-pixel coordinates of the input event. */
    readonly point: { readonly x: number; readonly y: number };

    /** Prevents GenomeSpy's default handling of this input event. */
    preventViewDefault: () => void;
}

/** Event names supported by `EmbedEventApi.subscribe()`. */
export type NativeEventType =
    | "click"
    | "dblclick"
    | "contextmenu"
    | "mousedown"
    | "mouseup"
    | "mousemove"
    | "mouseenter"
    | "mouseleave"
    | "wheel";

/** Subscriptions for native input on the embedded GenomeSpy canvas. */
export interface EmbedEventApi {
    /**
     * Subscribes synchronously before Core handles the event and returns an
     * unsubscribe function.
     */
    subscribe: (
        type: NativeEventType,
        listener: (event: NativeEvent) => void
    ) => () => void;
}

/**
 * A mark hit from the current rendered scene.
 *
 * The datum is a detached shallow copy. Nested values are not cloned.
 */
export interface MarkHit {
    /** Handle for the unit view that owns the mark. */
    readonly view: ViewHandle;

    /** Picking identifier for the mark in the current rendered scene. */
    readonly uniqueId: number;

    /** Tuple for a `facet` cell in row/column order, or undefined outside one. */
    readonly facetId?: readonly Scalar[];

    /** Data row associated with the mark, without the internal picking id. */
    readonly datum: Readonly<Record<string, unknown>>;
}

/**
 * A mark interaction event scoped to a `ViewHandle` subtree.
 *
 * Mark activation performs picking at the event coordinates before invoking
 * the listener. GPU-backed picking can make delivery asynchronous, and the
 * callback is skipped when the scene or its owning view/embed is invalidated
 * before the pick completes. Marks configured with `tooltip: null` are not
 * pickable unless their view declares a point selection, which overrides that
 * opt-out; use `tooltip: false` to suppress tooltips while keeping a mark
 * interactive.
 */
export interface MarkEvent {
    /** Browser event that triggered the mark interaction. */
    readonly sourceEvent: MouseEvent;

    /** Canvas-relative CSS-pixel coordinates of the interaction. */
    readonly point: { readonly x: number; readonly y: number };

    /** Mark and datum confirmed by the renderer's picking state. */
    readonly hit: MarkHit;
}

/**
 * Mark interaction subscriptions and explicit picking for one view subtree.
 *
 * Subscriptions belong to the view handle that created them and are disposed
 * automatically when that view is removed or the embed is finalized.
 */
export interface MarksApi {
    /**
     * Subscribes to a mark event and returns an unsubscribe function.
     *
     * The event coordinates are picked before the listener is called. The
     * listener may therefore run asynchronously when the active renderer uses
     * asynchronous readback. Browser-level cancellation must happen
     * synchronously through `EmbedEventApi.subscribe()`.
     */
    subscribe: (
        type: "click" | "dblclick" | "contextmenu",
        listener: (event: MarkEvent) => void | Promise<void>
    ) => () => void;

    /**
     * Subscribes to changes in the current hovered mark and returns an
     * unsubscribe function. The listener is called once immediately with the
     * current hit, or `undefined` when no mark is hovered.
     */
    observeHover: (listener: (hit: MarkHit | undefined) => void) => () => void;

    /**
     * Explicitly queries the latest completed picking frame at a canvas point.
     *
     * This is the reliable choice for handling a native click at its exact
     * coordinates; it does not depend on a previous hover result.
     *
     * The promise resolves with `"hit"`, `"empty"`, or `"invalidated"` when
     * the scene changed or the embed was finalized before the query completed.
     * It rejects when the active renderer does not support picking.
     */
    pick: (point: {
        x: number;
        y: number;
    }) => Promise<
        | { status: "hit"; hit: MarkHit }
        | { status: "empty" }
        | { status: "invalidated" }
    >;
}

/**
 * Address of a view in the live layout hierarchy.
 *
 * Use a `ViewSelector` to resolve an authored, named view within import or
 * insertion scopes. Selectors cannot reliably identify anonymous views,
 * repeated instances, or one particular dynamically inserted instance. Use a
 * `ViewHandle` for the exact live view returned by this API, including those
 * cases. Use `"root"` to address the root view.
 */
export type ViewAddress = ViewHandle | ViewSelector | "root";

/**
 * Options for inserting a new child view or subtree.
 */
export interface InsertViewOptions {
    /**
     * Child index where the view is inserted. If omitted, the view is appended.
     */
    index?: number;

    /**
     * Optional scope name for the inserted subtree.
     *
     * The scope makes repeated instances of the same spec independently
     * addressable by selectors. It does not replace the inserted root view's
     * own `name`.
     */
    scope?: string | null;
}

/**
 * Public view kind reported by `ViewHandle`.
 */
export type ViewHandleType = "unit" | "layer" | "concat" | "grid" | "unknown";

/**
 * Last rendered layout bounds for a view, in CSS pixels.
 *
 * The coordinate space is the embedded GenomeSpy canvas. Convert these bounds
 * to DOM coordinates in the embedding application when positioning external
 * controls.
 */
export interface ViewLayoutBounds {
    /**
     * Horizontal position of the view's left edge.
     */
    x: number;

    /**
     * Vertical position of the view's top edge.
     */
    y: number;

    /**
     * View width.
     */
    width: number;

    /**
     * View height.
     */
    height: number;
}

/**
 * Options for reordering a view within its current parent container.
 */
export interface MoveViewOptions {
    /**
     * Destination child index within the target's current parent.
     *
     * The index is zero-based and is interpreted after temporarily removing
     * the target from its parent. Values from `0` through the remaining child
     * count are valid. A value equal to the remaining child count places the
     * target last. Negative values and larger values throw.
     *
     * For children `[A, B, C, D]`, moving `B` with `index: 3` results in
     * `[A, C, D, B]`.
     */
    index: number;
}

/** Format options for loading a named dataset from binary data. */
export interface BinaryDatasetFormat {
    /** Binary serialization format. */
    type: "arrow" | "parquet";
}

/** Experimental, unstable input format for `DatasetApi.setColumns()`. */
export interface ColumnarDataset {
    /**
     * Number of rows, from 0 to 4,294,967,295. Every column must have this
     * length.
     */
    readonly length: number;

    /**
     * Field names mapped to ordinary arrays or numeric typed arrays. A hole
     * in an ordinary array represents an absent field at that row.
     */
    readonly columns: Readonly<
        Record<
            string,
            | readonly unknown[]
            | Int8Array
            | Uint8Array
            | Uint8ClampedArray
            | Int16Array
            | Uint16Array
            | Int32Array
            | Uint32Array
            | Float32Array
            | Float64Array
        >
    >;
}

/**
 * Runtime updates for datasets declared by one exact owner.
 *
 * The dataset must be declared in the owner's `datasets` property.
 */
export interface DatasetApi {
    /**
     * Replaces a named dataset declared by the associated owner.
     *
     * Descendant views that resolve the declaration receive the updated data.
     */
    set: <T = unknown>(name: string, data: T[]) => void;

    /**
     * Replaces a named dataset declared by the associated owner using columns.
     * GenomeSpy snapshots the field mapping and borrows the arrays and their
     * values. Treat them and any aliases as immutable after publication,
     * including the backing buffers.
     *
     * This method and its input format are unstable and may change.
     *
     * @experimental
     * @throws A `TypeError` if the column input is invalid. The current
     * dataset and any pending load are unaffected.
     */
    setColumns: (name: string, data: ColumnarDataset) => void;

    /**
     * Decodes an in-memory binary payload and replaces a named dataset declared
     * by the associated owner.
     *
     * The built-in Arrow reader supports IPC files and streams. It copies the
     * addressed bytes and preserves string dictionaries across record batches.
     * Callers can reuse the input buffer after `load()` resolves. View data
     * readback returns logical values, including labels and nulls.
     *
     * A later `load()`, `set()`, valid `setColumns()`, or `reset()` supersedes
     * a pending load. If the current load fails to decode, the previous data
     * stays available. A successful replacement resolves after dataflow
     * propagation and render scheduling, before the next animation frame.
     */
    load: (
        name: string,
        data: ArrayBuffer | ArrayBufferView,
        format: BinaryDatasetFormat
    ) => Promise<void>;

    /**
     * Restores a named dataset declared by the associated owner to its configured
     * values.
     */
    reset: (name: string) => void;
}

/** Record readback and one-shot analysis for one unit view. */
export interface ViewDataApi {
    /**
     * Copies all loaded transformed records, or those inside the viewport or a named
     * interval brush, using structuredClone semantics and omitting picking identifiers.
     * Membership is tested before the limit; truncated means more matches exist.
     * Viewport membership uses encoded data positions, before pixel offsets or
     * occlusion. Brush membership follows existing interval-selection predicates.
     * Scoped reads require unconditional positional encodings and, for viewport reads,
     * continuous scales. Does not fetch data. Throws for unready data, containers,
     * unsupported projections, or stale handles. Scans synchronously without a
     * spatial index. Limit must be a nonnegative safe integer and bounds row count.
     */
    read: (options: {
        scope: "all" | "viewport" | { selection: string };
        limit: number;
    }) => {
        rows: Record<string, unknown>[];
        truncated: boolean;
    };

    /**
     * Designed primarily for agentic queries: return compact results without loading
     * the full raw dataset into the agent's context. The limited declarative grammar
     * has a JSON Schema at `@genome-spy/core/transform-data-schema.json` for validating
     * tool inputs.
     *
     * Runs a one-shot pipeline on a complete scoped snapshot of current transformed
     * records. Rejects input overflow; truncated reports additional output rows.
     * Uses an isolated flow without changing live data, parameters, or GPU buffers.
     * Expressions do not inherit view parameters. Runs synchronously; row limits
     * do not bound execution time. Does not fetch data or establish source coverage.
     */
    transform: (options: TransformDataOptions) => {
        rows: Record<string, unknown>[];
        truncated: boolean;
    };
}

// Design intent: "Opaque" below means that callers cannot access the internal
// View representation; it does not mean that this is an inert address.
// ViewHandle is a capability-bearing reference. Operations scoped to one view
// belong here under resource namespaces, while hierarchy-wide lookup and
// structural mutations remain on ViewApi.

/**
 * Live handle to a view in the embedded GenomeSpy instance.
 *
 * The exposed hierarchy matches the layout tree derived from the
 * visualization spec: unit views and container views are represented as view
 * handles, and child order is the layout order declared by the spec.
 * GenomeSpy may add an implicit root layout container, for example when a
 * root unit view needs space for axes, titles, or other guides.
 *
 * Handles are opaque public references to one concrete view instance. They do
 * not expose internal `View` objects, are not bookmark or serialization
 * formats, and should not be reused after `isAlive()` becomes false. Methods
 * on a stale handle also fail rather than silently operating on another view.
 */
export interface ViewHandle {
    /**
     * Runtime-stable id for this handle.
     *
     * The id is stable only for the current embedded instance. It is not a
     * bookmark or serialization format.
     */
    readonly id: string;

    /**
     * Explicit view name, if the view has one.
     */
    readonly name: string | undefined;

    /**
     * Selector for this view, if the view is addressable by selector.
     */
    readonly selector: ViewSelector | undefined;

    /**
     * Public view kind.
     */
    readonly type: ViewHandleType;

    /**
     * Returns whether the referenced view is still part of the live hierarchy.
     */
    isAlive: () => boolean;

    /**
     * Returns a handle to the layout parent, if the view has one.
     */
    parent: () => ViewHandle | undefined;

    /**
     * Returns handles for the current layout child views in spec order.
     */
    children: () => ViewHandle[];

    /** Read and analyze the unit view's current transformed records. */
    readonly data: ViewDataApi;

    /**
     * Updates datasets declared by this exact view.
     */
    readonly datasets: DatasetApi;

    /** Parameters and selections resolved from this view's lexical scope. */
    readonly params: ParamNamespace;

    /** Live visibility controls. This object is stable for the handle's lifetime. */
    readonly visibility: ViewVisibilityApi;

    /** Mark interaction and picking scoped to this view's subtree. */
    readonly marks: MarksApi;
}

/** A saved manual visibility choice for a uniquely named view. */
export type ViewVisibilityOverride = ViewSelector & { visible: boolean };

/**
 * Visibility of a live view. After view removal or embed finalization, reads
 * throw and writes reject.
 */
export interface ViewVisibilityApi {
    /** The view's own visibility choice before ancestor and layout rules. */
    readonly locallyVisible: boolean;

    /** The authored boolean, `true` when omitted, or `undefined` for an expression. */
    readonly staticDefault: boolean | undefined;

    /** The explicit choice to save, even when it equals the authored default. */
    readonly override: boolean | undefined;

    /**
     * Stores an explicit choice or clears it with `undefined`. Writes reject
     * for expression-controlled views. Writes run in order with structural
     * mutations and can be awaited inside `views.transaction()`.
     *
     * Resolves after required first-show initialization and any reflow request.
     * Layout and viewport-dependent lazy data may settle later.
     */
    setOverride(value: boolean | undefined): Promise<void>;
}

/**
 * API for inspecting and mutating the live layout hierarchy.
 *
 * The hierarchy model matches the layout tree derived from the visualization
 * spec. The API addresses view nodes such as unit, layer, concat, and grid
 * views, plus implicit layout containers that GenomeSpy may add at the root.
 * It does not address rendered marks, guide primitives, DOM nodes, or other
 * internal implementation objects.
 *
 * Mutations are asynchronous because view creation, imports, dataflow
 * initialization, data loading, guide rebuilding, and layout updates may all be
 * involved. Mutation promises resolve when the operation-specific lifecycle has
 * completed.
 */
export interface ViewApi {
    /**
     * Returns a handle to the root layout view.
     *
     * The root may be an implicit layout container rather than the top-level
     * view declared by the input spec.
     */
    root: () => ViewHandle;

    /**
     * Resolves an address to a live view handle.
     *
     * Selectors resolve the current matching authored view. A selector that is
     * missing or ambiguous, or a handle that no longer refers to a live view,
     * returns `undefined`.
     */
    resolve: (address: ViewAddress) => ViewHandle | undefined;

    /**
     * Resolves an address to a live view handle.
     *
     * Throws if the address cannot be resolved, is ambiguous, or if a handle no
     * longer refers to a live view.
     */
    get: (address: ViewAddress) => ViewHandle;

    /**
     * Returns the last rendered layout bounds for a view.
     *
     * Bounds are returned in CSS pixels in the embedded GenomeSpy canvas
     * coordinate space. Returns `undefined` if the address is unresolved, the
     * view is no longer live, or the view has not been rendered yet.
     */
    getLayoutBounds: (address: ViewAddress) => ViewLayoutBounds | undefined;

    /**
     * Subscribes to updates to rendered layout bounds.
     *
     * The listener is called after layout updates and after frames during
     * layout transitions. Returns an unsubscribe function.
     */
    subscribeToLayout: (listener: () => void) => () => void;

    /**
     * Inserts a new child view or subtree under a mutable container view.
     *
     * The `spec` can be an ordinary view spec or an import spec. Use
     * `options.scope` to give the inserted instance a selector scope, allowing
     * the same spec to be inserted multiple times and addressed independently.
     */
    insert: (
        parent: ViewAddress,
        spec: ViewSpec | ImportSpec,
        options?: InsertViewOptions
    ) => Promise<ViewHandle>;

    /**
     * Removes a view and disposes its subtree.
     *
     * Removing the root view is not supported.
     */
    remove: (target: ViewAddress) => Promise<void>;

    /**
     * Reorders a view within its current parent container.
     *
     * `options.index` is the destination index after temporarily removing the
     * target from its current position.
     *
     * Moving a view to another branch of the hierarchy is not supported.
     */
    move: (
        target: ViewAddress,
        options: MoveViewOptions
    ) => Promise<ViewHandle>;

    /**
     * Runs multiple mutations as one ordered transaction.
     *
     * Implementations may defer layout and rendering work until the callback
     * has completed.
     */
    transaction: <T>(
        callback: (views: ViewApi) => T | Promise<T>
    ) => Promise<T>;
}

/**
 * @deprecated Use `ViewApi`. The `api.views` namespace now includes both
 * mutation and layout observation methods.
 */
export type ViewMutationApi = ViewApi;

/**
 * Developer-only hooks for optional runtime inspection tools.
 *
 * These hooks expose internal runtime objects and are not intended for normal
 * visualization control or persisted application state.
 */
export interface EmbedDebugApi {
    /**
     * Returns the internal root view for optional developer tooling.
     */
    getViewRoot: () => object | undefined;

    /**
     * Loads Core debug helpers from the same runtime that owns the view tree.
     */
    getModules: () => Promise<typeof import("../debug/index.js")>;

    /**
     * Creates a detached logical-pixel visualization of the Canvas software
     * picking IDs. Available only in Core embeds using the Canvas renderer.
     */
    createPickingBufferVisualization?: () => HTMLCanvasElement | undefined;
}

// Design intent: EmbedResult.datasets and ViewHandle.datasets use the same
// exact-owner model. The embed-level namespace is a convenience capability for
// datasets declared by the top-level authored specification; it deliberately
// bypasses an implicit layout root and never searches descendants by name.
// Nested declarations require their owning ViewHandle. This top-level/scoped
// split is intended to extend to parameters when they gain a view-scoped API;
// the existing flat getParam() lookup remains separate for compatibility.

export interface ImageExportOptions {
    /** Custom width in CSS pixels. Defaults to canvas width. */
    logicalWidth?: number;

    /** Custom height in CSS pixels. Defaults to canvas height. */
    logicalHeight?: number;

    /** Overrides the visualization background. Null is transparent. */
    background?: string | null;
}

export interface RasterExportOptions extends ImageExportOptions {
    /** Output MIME type. __Default value:__ `"image/png"` */
    mimeType?: "image/png";

    /** Physical image pixels per logical CSS pixel. Defaults to the device pixel ratio. */
    pixelRatio?: number;
}

export interface RasterExportResult {
    /** The exported raster image. */
    blob: Blob;
}

export interface SvgExportOptions extends ImageExportOptions {
    /** Controls bitmap resolution and optional rasterization of dense vector layers. */
    rasterization?: SvgRasterizationOptions;
}

export interface SvgRasterizationOptions {
    /** Also rasterize vector layers whose visible instance count exceeds this threshold. */
    maxVectorInstances?: number;

    /** Physical raster pixels per logical SVG pixel. __Default value:__ `2` */
    pixelRatio?: number;
}

export interface SvgRasterizationTargetInfo {
    /** Mark type included in the raster image. */
    markType: string;

    /** Number of visible instances across all rendered facets. For raster marks, counts tiles. */
    instanceCount: number;
}

export interface SvgRasterizationInfo {
    /** Contiguous mark layers combined into this raster image. */
    targets: SvgRasterizationTargetInfo[];

    /** Raster-mark runs contain a raster layer that requires a bitmap. */
    reason: "raster-mark" | "instance-threshold";

    /** Threshold used for optional rasterization, when configured. */
    maxVectorInstances?: number;

    /** Physical raster pixels per logical SVG pixel. */
    pixelRatio: number;
}

export interface SvgExportResult {
    /** The exported SVG document. */
    blob: Blob;

    /** Unsupported properties that were ignored during export. */
    warnings: string[];

    /** Raster images embedded in the SVG, in paint order. */
    rasterized: SvgRasterizationInfo[];
}

export interface SvgExportAnalysisOptions {
    /** Custom width in CSS pixels. Defaults to canvas width. */
    logicalWidth?: number;

    /** Custom height in CSS pixels. Defaults to canvas height. */
    logicalHeight?: number;
}

export interface SvgExportLayerInfo {
    /** Name of the UnitView that owns the mark. */
    viewName: string;

    /** Resolved title of the UnitView, when available. */
    viewTitle?: string;

    /** Current path of the UnitView, for display and diagnostics only. */
    viewPath: string;

    /** Mark type rendered by the layer. */
    markType: string;

    /** Number of visible instances. For raster marks, counts tiles. */
    instanceCount: number;

    /** This layer is always embedded as an image. */
    requiresRasterization?: true;
}

export interface SvgExportAnalysis {
    /** Visible mark layers in their first-seen rendering order. */
    layers: SvgExportLayerInfo[];
}

/** Exports the current visualization as raster or vector images. */
export interface ImageExportApi {
    /**
     * Exports a raster image through an available rendering backend. PNG is
     * currently the only supported format. Rejects if rasterization is
     * unavailable.
     */
    raster: (options?: RasterExportOptions) => Promise<RasterExportResult>;

    /** Exports editable SVG arranged according to the view hierarchy. */
    svg: (options?: SvgExportOptions) => Promise<SvgExportResult>;

    /** Counts visible SVG mark instances without creating an image. */
    analyzeSvg: (
        options?: SvgExportAnalysisOptions
    ) => Promise<SvgExportAnalysis>;
}

/** Current outcome of one canonical source that has attempted loading. */
export interface DataLoadingEntry {
    /** Stable source identity within this embed. Equivalent sources may be shared. */
    sourceId: string;
    /** Original declaring view's id. That view may no longer be live. */
    viewId: string;
    /** Original declaring view's descriptive path, captured at its first attempt. */
    viewPath: string;
    /** Specification location or identifier returned by `EmbedOptions.getSpecOrigin`. */
    origin?: string;
    status: "loading" | "complete" | "error";
    /** Index setup, download progress, or processing, when available while loading. */
    activity?:
        | { phase: "index" }
        | { phase: "download"; bytes?: { received: number; total: number } }
        | { phase: "processing" };
    /** Present only for errors. */
    message?: string;
    /** Confirmed failure boundary; absent when attribution is ambiguous. */
    errorPhase?: "request" | "processing";
    /** Responsible declaration when a processing error carries a specification location. */
    errorLocation?: SpecLocation;
}

/** One source update or removal, rather than a complete snapshot. */
export type DataLoadingChange =
    | { type: "update"; entry: DataLoadingEntry }
    | { type: "remove"; sourceId: string };

/**
 * Observes eager URL and lazy loading attempts, including transform side inputs.
 * Does not validate unrequested data or report synchronous named-data updates.
 */
export interface DataLoadingApi {
    /** Returns detached current entries, including errors preceding embed completion. */
    getSnapshot: () => readonly DataLoadingEntry[];
    /**
     * Observes future changes. Subscribe, then read the snapshot synchronously
     * for initial state and subsequent changes. A source can emit multiple
     * loading updates as its activity changes.
     *
     * Finalization unsubscribes all listeners. Listener exceptions are reported
     * asynchronously to the browser and cannot change loading outcomes or
     * prevent delivery to other listeners.
     */
    subscribe: (listener: (change: DataLoadingChange) => void) => () => void;
}

/**
 * An API for controlling the embedded GenomeSpy instance.
 */
export interface EmbedResult {
    /**
     * Inspects and controls the live view hierarchy.
     */
    views: ViewApi;

    /**
     * Updates datasets declared by the top-level input specification.
     *
     * The dataset must be declared in that specification's `datasets`
     * property.
     *
     * This namespace is unaffected by implicit layout wrappers and does not
     * search nested views.
     */
    readonly datasets: DatasetApi;

    /** Observes loading performed by GenomeSpy, independently of named-data updates. */
    readonly dataLoading: DataLoadingApi;

    /** Synchronous native input subscriptions for the embedded canvas. */
    readonly events: EmbedEventApi;

    /** Parameters and selections resolved from the authored top-level scope. */
    readonly params: ParamNamespace;

    /**
     * Exports the current visualization as raster or vector images.
     */
    readonly imageExport: ImageExportApi;

    /**
     * Developer-only hooks for optional runtime inspection tools.
     */
    debug: EmbedDebugApi;

    /**
     * Releases all resources and unregisters event listeners, etc.
     */
    finalize: () => void;

    /**
     * @deprecated Use `EmbedResult.events.subscribe()` and its returned cleanup
     * function.
     *
     * Adds an event listener, which is called when the user interacts with a mark
     * instance. Currently, only `"click"` events are supported. The callback receives
     * an event object as its first (and only) parameter. Its `datum` property
     * contains the datum that the user interacted with.
     */
    addEventListener: (type: string, listener: (event: any) => void) => void;

    /**
     * @deprecated Use the cleanup function returned by
     * `EmbedResult.events.subscribe()`.
     *
     * Removes a registered event listener.
     */
    removeEventListener: (type: string, listener: (event: any) => void) => void;

    /**
     * Returns a named `ScaleResolution` object that allows for attaching event
     * listeners and controlling the scale domain. Returns `undefined` when the
     * name is not registered.
     */
    getScaleResolutionByName: (name: string) => ScaleResolutionApi | undefined;

    /**
     * Returns a handle for reading, writing, and subscribing to a named
     * parameter.
     *
     * Parameters are addressed by name only. If the name resolves to multiple
     * independent parameters, this method throws an ambiguity error. Parameters
     * declared with `push: "outer"` are treated as aliases of the outer
     * parameter they write to.
     */
    getParam: <T = ParamValue>(name: string) => ParamApi<T>;

    /**
     * Waits until lazy data sources have loaded data for the current visible
     * positional domain. Rejects if a required source has failed or the signal
     * is aborted. An existing failure rejects without starting another request.
     * Entirely eager branches and unrelated hidden failures are ignored.
     */
    awaitVisibleLazyData: (signal?: AbortSignal) => Promise<void>;

    /**
     * Updates a named dataset
     *
     * @param name data source to update
     * @param data new data. If left undefined, the data is retrieved from a provider.
     * @deprecated Use `EmbedResult.datasets` for a top-level declaration or
     * `ViewHandle.datasets` for a nested declaration.
     */
    updateNamedData: (name: string, data?: any[]) => void;

    /**
     * Returns the bounds reached by the last rendered layout in CSS pixels.
     */
    getRenderedBounds: () => {
        width: number | undefined;
        height: number | undefined;
    };

    /**
     * Returns the current logical canvas size in CSS pixels.
     */
    getLogicalCanvasSize: () => { width: number; height: number };

    /**
     * Returns a PNG data URL of the current canvas.
     *
     * @param {number} [logicalWidth] Custom width, defaults to canvas width
     * @param {number} [logicalHeight] Custom height, defaults to canvas height
     * @param {number} [devicePixelRatio] Defaults to window.devicePixelRatio
     * @param {string | null} [clearColor] Background color. A CSS color, null for transparent
     * @returns A PNG data URL
     * @deprecated Use `imageExport.raster()` instead.
     */
    exportCanvas: (
        logicalWidth?: number,
        logicalHeight?: number,
        devicePixelRatio?: number,
        clearColor?: string | null
    ) => string;
}

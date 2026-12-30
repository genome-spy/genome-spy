import { TemplateResult } from "lit";
import View, { BroadcastMessage } from "../view/view.js";
import DataFlow from "../data/dataFlow.js";
import Animator from "../utils/animator.js";
import GenomeStore from "../genome/genomeStore.js";
import { TextMetricsProvider } from "../fonts/textMetrics.js";
import Mark from "../marks/mark.js";
import { Datum } from "../data/dataReadout.js";
import { GenomeSpyConfig } from "../spec/config.js";
import { ImportSpec, ViewSpec } from "../spec/view.js";
import ContainerView from "../view/containerView.js";
import { BroadcastEventType } from "../genomeSpy.js";
import { AxisLabelClipPolicy } from "../view/axisView.js";
import { PrimaryPositionalChannel } from "../spec/channel.js";
export interface MarkRenderingDebugState {
    ready: boolean;
    markUniformsAltered: boolean;
    vertexCount?: number;
    allocatedVertices?: number;
    rangeCount: number;
}

export interface Hover {
    mark: Mark;
    datum: Datum;
    facetId?: import("../spec/channel.js").Scalar[];
    /** Row-major address within a picked grid. */
    cellIndex?: number;
}

export type DataLoadingStatus = "loading" | "complete" | "error";

export interface ViewOptions {
    /** Local horizontal root inside a rotated plot. */
    rotatedRoot?: boolean;
    /** Placement of an implicit surround concat. */
    surroundSide?: import("../spec/view.js").Side;
    /** Default direction of a rotated plot's local quantitative y scale. */
    reverseQuantitativeY?: boolean;
    /**
     * Batch registration when building several views that share existing scales.
     * Seed one map with the initialized shared resolutions and empty arrays, and
     * pass it to each child creation. Descendants inherit the map, and scales
     * outside it register during construction. After construction and validation
     * succeed, apply the batch with `ScaleResolution.registerInBatch(map, true)`
     * before initializing the new views' data.
     * @internal
     */
    deferredScaleRegistrations?: Map<
        import("../scales/scaleResolution.js").default,
        import("../scales/scaleResolution.js").ScaleMemberRegistration[]
    >;
    /** Host input for a generated mergeFacets transform. @internal */
    facetMerge?: {
        groupby: readonly string[];
        membership: () => import("../paramRuntime/types.js").ParamRef<
            readonly import("../data/columnar/transforms/mergeFacets.js").MergeGroup[]
        >;
    };
    /** Marks generated decorative subtrees before scale and guide resolution. */
    chrome?: boolean;
    /** Inherits encodings from the data parent. Authored composition children opt in. */
    inheritEncoding?: boolean;
    /**
     * Controls whether the view allocates local layout-driven width/height
     * parameters. `"own"` preserves explicitly configured ancestor params,
     * `"inherit"` disables local layout params, and `"force"` always allocates
     * local layout params.
     */
    layoutSizeParams?: "own" | "inherit" | "force";
    /** Overrides label clipping for axes created for this view. */
    axisLabelClipPolicy?: Partial<
        Record<PrimaryPositionalChannel, AxisLabelClipPolicy>
    >;
    /** Keeps positional scale/axis ownership and lookup inside a side scope. */
    resolutionBoundaryChannels?: readonly PrimaryPositionalChannel[];
    /** Aligns exported plotting intervals within an implicit surround concat. */
    alignedChannel?: PrimaryPositionalChannel;
    /** Imposes an outer plotting interval on a nested surround's center. */
    imposedAlignmentChannel?: PrimaryPositionalChannel;
    /** Collapses generated concat scopes when all their tracks are hidden. */
    collapseWhenEmpty?: boolean;
    /** Validates imported children of an implicit surround side concat. */
    childSpecValidator?: (spec: ViewSpec) => void;
}

export type CreateViewOptions = ViewOptions;

/**
 * ViewContext provides essential data and interfaces to View classes.
 */
export default interface ViewContext {
    dataFlow: DataFlow;

    /** @internal Whole-graph columnar binding when selected by the host. */
    columnarBinding?: import("../data/columnarViewBinding.js").default;

    dataflowWorkerFactory?: () => Worker;

    /** Public record policy. Encoded-only is reserved for migration tests. */
    publicFieldPolicy: "named" | "encoded";

    getMarkRenderingDebugState?: (mark: Mark) => MarkRenderingDebugState;
    layoutMotion?: import("../view/layout/layoutMotion.js").default;
    animator: Animator;
    genomeStore?: GenomeStore;
    textMetrics: TextMetricsProvider;

    /** Reports runtime errors without suppressing propagation failures. */
    reportError?: (error: unknown) => void;

    /** Optional opaque authored-spec context for diagnostics. */
    getSpecOrigin?: (fragment: object) => string | undefined;

    /** Queues a visibility refresh. Initialized engines can flush it for an API write. */
    requestVisibilityRefresh?: (
        affected?: ReadonlySet<View>
    ) => void | Promise<void>;

    requestLayoutReflow: () => void;

    /** Invalidates picking after an offset changes between layout passes. */
    invalidatePresentation?: () => void;

    /** Lets the browser paint the visible processing indicator before parsing. */
    waitForDataProcessingPaint?: (
        signal: AbortSignal
    ) => Promise<void> | undefined;

    /**
     * Renders the current scene immediately without scheduling an animation frame.
     *
     * This is intended for synchronization paths where another GenomeSpy
     * instance is already rendering the current animation frame and this view
     * must repaint after a synchronous state update, such as linked scale
     * domains. Callers should use the animator for ordinary rendering. Calling
     * this repeatedly before the browser paints may do redundant work.
     */
    renderImmediately: () => void;

    updateTooltip: <T>(
        datum: T,
        converter?: (datum: T) => Promise<TemplateResult>
    ) => void;

    getCurrentHover: () => Hover;

    /**
     * Internal interaction hook: suspends hover recomputation during active
     * drag interactions.
     */
    suspendHoverTracking: () => void;

    /**
     * Internal interaction hook: resumes hover recomputation after an active
     * drag interaction.
     */
    resumeHoverTracking: (event?: MouseEvent) => void;

    /**
     * Adds a keyboard event listener and returns its unsubscriber. Keydown events
     * are scoped to the active embed; keyup always dispatches to release held keys.
     * Remaining listeners are removed when GenomeSpy is finalized.
     */
    addKeyboardListener: (
        type: "keydown" | "keyup",
        listener: (event: KeyboardEvent) => void
    ) => () => void;

    /**
     * Registers a listener for broadcast messages.
     * Typically broadcast messages are automatically broadcasted to all views.
     * However, in some cases non-view components may be interested in these messages.
     */
    addBroadcastListener: (
        type: BroadcastEventType,
        listener: (message: BroadcastMessage) => void
    ) => void;

    removeBroadcastListener: (
        type: BroadcastEventType,
        listener: (message: BroadcastMessage) => void
    ) => void;

    getNamedDataFromProvider: (name: string) => any[];

    /**
     * Highlights a view by adding a border around it. This is useful for debugging.
     *
     * @param view The view to highlight. Null to remove the highlight.
     * @returns
     */
    highlightView?: (view: View | null) => void;

    /**
     * Returns true if the view is configured to be visible.
     * N.B. This does NOT consider ancestors' visibility.
     */
    isViewConfiguredVisible: (view: View) => boolean;

    isViewSpec: (spec: any) => boolean;

    /**
     * Returns the base config scopes used for root-level resolution.
     */
    getBaseConfig: () => GenomeSpyConfig[];

    /** Configurations available to this instance by name. */
    namedConfigs: ReadonlyMap<string, GenomeSpyConfig>;

    /**
     *
     * @param spec
     * @param layoutParent
     * @param dataParent
     * @param defaultName
     * @param validator
     * @returns
     */
    createOrImportView: (
        spec: ViewSpec | ImportSpec,
        layoutParent?: ContainerView,
        dataParent?: View,
        defaultName?: string,
        /**
         * Validates whether the imported spec is acceptable for the importer.
         * The function should throw an Error if the view is not acceptable.
         */
        validator?: (spec: ViewSpec) => void,
        options?: CreateViewOptions
    ) => Promise<View>;
}

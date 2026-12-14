import { peek } from "../../utils/arrayUtils.js";
import ViewRenderingContext from "../../view/renderingContext/viewRenderingContext.js";
import {
    getViewClipFlags,
    normalizeClipOptions,
    presentClip,
} from "../../view/renderingContext/clipOptions.js";
import { RASTER_COORDINATE_OFFSET } from "../renderingConstants.js";
import RotatedView from "../../view/rotatedView.js";
import Rectangle from "../../view/layout/rectangle.js";
import {
    countPerformance,
    measurePerformance,
} from "../../debug/performanceProfiler.js";
import {
    createWebGpuMarkConfig,
    getWebGpuMarkConfigRevision,
    getWebGpuMarkResourceRevision,
} from "./webGpuMarkAdapter.js";
import { getPackedMarkData, getPackedMarkRange } from "./webGpuMarkData.js";
import { resolveMarkXIndexQuery } from "../xIndex/markXIndex.js";

/**
 * Compiles a completed Core layout into an adapter-owned retained frame plan.
 */
export default class WebGpuViewRenderingContext extends ViewRenderingContext {
    /** @type {{view: import("../../view/view.js").default, coords: Rectangle, rotationFrame?: Rectangle}[]} */
    #viewStack = [];

    /** @type {Set<import("../../view/view.js").default>} */
    #views = new Set();

    /** @type {Map<import("../../marks/mark.js").default, MarkState>} */
    #marks = new Map();

    #placementBounds = createDrawRect();

    /** @type {PaintCommand[]} */
    #paintCommands = [];

    /** @type {PaintCommand[]} */
    #renderCommands = [];

    #sampleFacetBatchDepth = 0;

    #finished = false;

    #layout = Symbol();

    /** @type {((mark: import("../../marks/mark.js").default) => boolean) | undefined} */
    #markPredicate;

    /** @type {{width: number, height: number, dpr: number}} */
    #target;

    /** @type {number} */
    #pixelOffset;

    /**
     * @param {{surface: import("./webGpuSurface.js").default, target?: {width: number, height: number, dpr: number}, markPredicate?: (mark: import("../../marks/mark.js").default) => boolean, applyViewOpacity?: boolean, pixelOffset?: number}} options
     */
    constructor(options) {
        super({ applyViewOpacity: options.applyViewOpacity });
        this.surface = options.surface;
        if (options.target) {
            this.#target = options.target;
        } else {
            const size = options.surface.getLogicalCanvasSize();
            this.#target = {
                width: size.width,
                height: size.height,
                dpr: options.surface.getDevicePixelRatio(),
            };
        }
        this.#markPredicate = options.markPredicate;
        this.#pixelOffset = options.pixelOffset ?? RASTER_COORDINATE_OFFSET;
    }

    getDevicePixelRatio() {
        return this.#target.dpr;
    }

    /** @override */
    beginSampleFacetBatch() {
        if (this.#sampleFacetBatchDepth) {
            throw new Error("Nested sample facet batches are not supported.");
        }
        this.#sampleFacetBatchDepth++;
        this.#paintCommands.push({ type: "beginSampleFacetBatch" });
    }

    /** @override */
    endSampleFacetBatch() {
        if (!this.#sampleFacetBatchDepth) {
            throw new Error("Unbalanced sample facet batch scope.");
        }
        this.#sampleFacetBatchDepth--;
        this.#paintCommands.push({ type: "endSampleFacetBatch" });
    }

    /**
     * @param {import("../../view/view.js").default} view
     * @param {import("../../view/layout/rectangle.js").default} coords
     * @override
     */
    pushView(view, coords) {
        this.#views.add(view);
        const parent = peek(this.#viewStack);
        const rotationFrame =
            view.layoutParent instanceof RotatedView
                ? parent.coords
                : parent?.rotationFrame;
        this.#viewStack.push({ view, coords, rotationFrame });
        this.#paintCommands.push({
            type: "pushView",
            view,
            coords: [rotationFrame ? coords.turnIn(rotationFrame) : coords],
            rotated: !!rotationFrame,
            localOpacity: false,
            clipX: false,
            clipY: false,
            bounds: createDrawRect(),
        });
    }

    /**
     * @param {import("../../view/view.js").default} view
     * @override
     */
    popView(view) {
        const entry = this.#viewStack.pop();
        if (entry?.view !== view) {
            throw new Error("Unbalanced WebGPU view rendering context stack.");
        }
        this.#paintCommands.push({ type: "popView" });
    }

    /**
     * @param {import("../../marks/mark.js").default} mark
     * @param {import("../../types/rendering.js").RenderingOptions} options
     * @override
     */
    renderMark(mark, options) {
        if (this.#finished) {
            throw new Error("Cannot collect WebGPU marks after finishing.");
        }
        if (this.#markPredicate && !this.#markPredicate(mark)) {
            return;
        }
        const coords = this.currentCoords;
        const markCoords = this.#pixelOffset
            ? coords.translate(
                  options.rotationFrame
                      ? -this.#pixelOffset
                      : this.#pixelOffset,
                  this.#pixelOffset
              )
            : coords;
        let state = this.#marks.get(mark);
        if (!state) {
            state = {
                mark,
                occurrences: [],
                packed: undefined,
                semanticRange: [0, 0],
                semanticRangeActive: false,
                sparsePointVisibility: false,
                source: undefined,
                generatedSource: false,
                xQueryDomain: [0, 0],
                xIndexedRange: [0, 0],
                xQueryEnabled: false,
                updated: false,
                active: false,
                ownerCoords: undefined,
                validatedTopologyRevision: undefined,
                translation: undefined,
                configBounds: undefined,
                configRevision: -1,
                resourceRevision: -1,
                resourcesDirty: true,
                viewport: createDrawRect(),
                generatedRectangles: undefined,
            };
            this.#marks.set(mark, state);
        }

        /** @type {Occurrence} */
        const occurrence = {
            state,
            options,
            coords,
            markCoords,
            clip: normalizeClipOptions(options),
            markClip: mark.properties.clip,
            cull: mark.properties.cullByVisibleRange,
            range: { firstInstance: 0, instanceCount: 0 },
            placementIndex: state.occurrences.length,
            draw: undefined,
        };
        state.occurrences.push(occurrence);
        this.#paintCommands.push({ type: "occurrence", occurrence });
        countPerformance("markOccurrences");
    }

    /** Completes frame-plan compilation. */
    finish() {
        if (this.#finished) {
            throw new Error(
                "The WebGPU rendering context is already finished."
            );
        }
        if (this.#viewStack.length) {
            throw new Error("Cannot finish with an open WebGPU view scope.");
        }
        if (this.#sampleFacetBatchDepth) {
            throw new Error("Cannot finish with an open sample facet batch.");
        }
        this.#finished = true;

        const canvas = Rectangle.create(
            0,
            0,
            this.#target.width,
            this.#target.height
        );
        for (const state of this.#marks.values()) {
            this.#compileMarkState(state, canvas);
        }
        this.#renderCommands = coalesceSampleFacetBatches(this.#paintCommands);
        this.#compileRenderScopes();
    }

    /**
     * Synchronizes live state and submits occurrences in original paint order.
     *
     * @returns {import("@genome-spy/webgpu-renderer").RenderItem[]}
     */
    render() {
        return this.#render(false);
    }

    /** @returns {import("@genome-spy/webgpu-renderer").DrawCommand[]} */
    renderPicking() {
        return /** @type {import("@genome-spy/webgpu-renderer").DrawCommand[]} */ (
            this.#render(true)
        );
    }

    /**
     * @param {boolean} picking
     * @returns {import("@genome-spy/webgpu-renderer").RenderItem[]}
     */
    #render(picking) {
        if (!this.#finished) {
            throw new Error("Cannot render an unfinished WebGPU frame plan.");
        }

        for (const view of this.#views) {
            measurePerformance("onBeforeRender", () => view.onBeforeRender());
            countPerformance("viewsVisited");
        }
        if (!picking) {
            this.#refreshScopeBounds();
        }

        const canvas = this.#target;
        for (const state of this.#marks.values()) {
            state.updated = false;
            state.active = false;
            this.#prepareMarkState(state, picking, canvas);
        }

        /** @type {import("@genome-spy/webgpu-renderer").RenderItem[]} */
        const items = [];
        // TODO: If profiling exposes allocation pressure, reuse retained scope
        // objects and child arrays while refreshing only their live contents.
        /** @type {(import("@genome-spy/webgpu-renderer").RenderItem[] | undefined)[]} */
        const parentItems = [];
        let currentItems = items;

        let synchronizedMarks = 0;
        let changedMarks = 0;
        let resourceWrites = 0;
        for (const command of picking
            ? this.#paintCommands
            : this.#renderCommands) {
            if (command.type === "occurrence") {
                const writes = this.#submitOccurrenceDraw(
                    command.occurrence,
                    picking,
                    canvas,
                    currentItems
                );
                if (writes !== undefined) {
                    synchronizedMarks++;
                    changedMarks += writes > 0 ? 1 : 0;
                    resourceWrites += writes;
                }
            } else if (command.type === "pushView") {
                if (picking) {
                    parentItems.push(undefined);
                } else {
                    const group = createGroup(command);
                    currentItems.push(group);
                    parentItems.push(currentItems);
                    currentItems = group.items;
                }
            } else if (command.type === "popView") {
                const parent = parentItems.pop();
                if (parent) {
                    currentItems = parent;
                }
            }
        }
        countPerformance("retainedMarkSyncChecks", synchronizedMarks);
        countPerformance("retainedMarkSyncChanges", changedMarks);
        countPerformance("retainedResourceWrites", resourceWrites);
        this.surface.updateSharedScales();
        return items;
    }

    /** Annotates retained view scopes with renderer-neutral semantics. */
    #compileRenderScopes() {
        /** @type {import("../../view/view.js").default | undefined} */
        let previousView;
        let previousLabel = "";
        for (const command of this.#renderCommands) {
            if (command.type === "pushView") {
                if (command.view !== previousView) {
                    previousView = command.view;
                    previousLabel = command.view.getPathString();
                }
                command.label = previousLabel;
                const clip = getViewClipFlags(command.view);
                command.localOpacity =
                    this.globalOptions.applyViewOpacity !== false &&
                    command.view.hasLocalOpacity();
                command.clipX = command.rotated ? clip.clipY : clip.clipX;
                command.clipY = command.rotated ? clip.clipX : clip.clipY;
                if (command.coords.length > 1) {
                    command.coords = Array.from(new Set(command.coords));
                }
            }
        }
    }

    /** Refreshes closure-backed scope coordinates without rebuilding topology. */
    #refreshScopeBounds() {
        for (const command of this.#renderCommands) {
            if (command.type === "pushView") {
                writeScopeBounds(command, this.#target);
            }
        }
    }

    /**
     * Resolves placement ownership that remains stable until the next layout.
     *
     * @param {MarkState} state
     * @param {Rectangle} canvas
     */
    #compileMarkState(state, canvas) {
        const explicitSources = new Set(
            state.occurrences
                .map((occurrence) => occurrence.options.placement?.source)
                .filter(Boolean)
        );
        if (explicitSources.size > 1) {
            throw createViewError(
                state.mark,
                "One logical mark cannot use several placement sources."
            );
        }

        const resolvedSource = explicitSources.values().next().value;
        state.generatedSource = !resolvedSource && state.occurrences.length > 1;
        if (state.generatedSource) {
            const rectangles = (state.generatedRectangles = new Float32Array(
                state.occurrences.length * 4
            ));
            writeOccurrencePlacements(state, canvas, rectangles);
            state.source = this.surface.updateOccurrencePlacements(
                state.mark,
                rectangles
            );
            state.ownerCoords = canvas;
        } else {
            state.source = resolvedSource;
            state.ownerCoords = state.occurrences[0].markCoords;
        }

        for (const occurrence of state.occurrences) {
            occurrence.draw = createOccurrenceDraw(occurrence, state);
        }

        this.#validatePlacementTopology(state);
    }

    /**
     * @param {MarkState} state
     * @param {boolean} picking
     * @param {{width: number, height: number}} canvas
     */
    #prepareMarkState(state, picking, canvas) {
        if (state.generatedRectangles) {
            writeOccurrencePlacements(state, canvas, state.generatedRectangles);
            this.surface.updateOccurrencePlacements(
                state.mark,
                state.generatedRectangles
            );
        }
        writeDrawRect(state.viewport, state.ownerCoords.presented());

        const viewOpacity =
            this.globalOptions.applyViewOpacity === false
                ? 1
                : state.mark.unitView.getEffectiveOpacity();
        if (
            viewOpacity <= 0 ||
            (picking && !state.mark.isPickingParticipant())
        ) {
            return;
        }

        this.#validatePlacementTopology(state);

        const packed = getPackedMarkData(
            state.mark,
            state.generatedSource ? undefined : state.source
        );
        if (!packed.data.length) {
            return;
        }
        state.xQueryEnabled =
            !!packed.xIndexSpec &&
            resolveMarkXIndexQuery(packed.xIndexSpec, state.xQueryDomain);
        if (!state.xQueryEnabled) {
            countPerformance("webgpuXIndexFallbackQueries");
        }

        const configRevision = getWebGpuMarkConfigRevision(state.mark);
        const resourceRevision = getWebGpuMarkResourceRevision(state.mark);
        const resourcesChanged = resourceRevision !== state.resourceRevision;
        const packedChanged = state.packed !== packed;
        const expressionChanged = state.configRevision !== configRevision;
        // Positional channels are translated into the owner's coordinate
        // range when the config is created. Most owner rectangles are fixed
        // by layout, but chrome such as the SampleView scrollbar keeps a
        // stable Rectangle whose accessors change during interaction. The
        // WebGL path reevaluates that range for every draw; a retained WebGPU
        // config must be rebuilt when the numeric range changes.
        const { width, height } = state.ownerCoords.presented();
        const bounds = state.configBounds;
        const geometryChanged =
            width !== bounds?.width || height !== bounds?.height;
        const configChanged =
            packedChanged || expressionChanged || geometryChanged;
        if (configChanged) {
            countPerformance(
                packedChanged
                    ? "markConfigurationPackedMiss"
                    : expressionChanged
                      ? "markConfigurationExpressionMiss"
                      : "markConfigurationGeometryMiss"
            );
            state.translation = measurePerformance("markConfiguration", () =>
                createWebGpuMarkConfig(
                    state.mark,
                    state.ownerCoords.presented(),
                    packed.data,
                    createPlacementIndexConfig(state)
                )
            );
            state.packed = packed;
            state.configRevision = configRevision;
            state.configBounds = { width, height };
        }
        if (packedChanged) {
            for (const occurrence of state.occurrences) {
                occurrence.range = getPackedMarkRange(
                    occurrence.options,
                    packed
                );
            }
        }
        const visibility = state.translation?.pointVisibility;
        state.semanticRangeActive =
            visibility?.resolveRange(state.semanticRange) ?? false;
        state.sparsePointVisibility =
            !state.semanticRangeActive && (visibility?.isSparse() ?? false);
        state.resourcesDirty ||= configChanged || resourcesChanged;
        state.resourceRevision = resourceRevision ?? -1;
        state.active = !!state.translation?.config;
    }

    /** @param {MarkState} state */
    #validatePlacementTopology(state) {
        if (!state.source || state.generatedSource) {
            return;
        }

        const topologyRevision = state.source.getSnapshot().topology.revision;
        if (state.validatedTopologyRevision === topologyRevision) return;
        for (const occurrence of state.occurrences) {
            const captured = occurrence.options.placement?.topologyRevision;
            if (captured !== undefined && captured !== topologyRevision) {
                throw createViewError(
                    state.mark,
                    "Placement topology changed after layout completion."
                );
            }
        }
        state.validatedTopologyRevision = topologyRevision;
    }

    /**
     * @param {Occurrence} occurrence
     * @param {boolean} picking
     * @param {{width: number, height: number}} canvas
     * @param {import("@genome-spy/webgpu-renderer").RenderItem[]} items
     * @returns {number | undefined}
     */
    #submitOccurrenceDraw(occurrence, picking, canvas, items) {
        const state = occurrence.state;
        const translation = state.translation;
        if (!state.active || !translation?.definition || !state.packed) {
            return undefined;
        }
        const range = occurrence.range;
        if (!range.instanceCount) {
            return undefined;
        }

        const draw = occurrence.draw;
        if (!draw) {
            throw new Error("Occurrence draw has not been compiled.");
        }
        // Each occurrence can have a different physical frame, even when
        // all placements use one retained mark and one local scale range.
        const frame = occurrence.options.rotationFrame;
        if (frame) {
            writeDrawRect(draw.viewport, state.ownerCoords.presented());
            turnRect(draw.viewport, frame, canvas);
        }
        const placementIndex = state.generatedSource
            ? occurrence.placementIndex
            : occurrence.options.placement?.index;
        if (state.source) {
            if (placementIndex === undefined) {
                throw createViewError(
                    state.mark,
                    "Draw-level placement requires a resolved placement index."
                );
            }
            if (
                !preparePlacementScissor(
                    occurrence,
                    placementIndex,
                    draw.scissor,
                    this.#placementBounds,
                    canvas
                )
            ) {
                return undefined;
            }
        } else if (draw.scissor) {
            writeOccurrenceScissor(occurrence, draw.scissor, canvas);
        }

        let firstInstance = range.firstInstance;
        let instanceCount = range.instanceCount;
        if (state.xQueryEnabled && range.xIndex) {
            range.xIndex(
                state.xQueryDomain[0],
                state.xQueryDomain[1],
                state.xIndexedRange
            );
            firstInstance = state.xIndexedRange[0];
            instanceCount = state.xIndexedRange[1] - firstInstance;
            countPerformance("webgpuXIndexQueries");
            countPerformance("webgpuXIndexNativeItems", range.instanceCount);
            countPerformance("webgpuXIndexCandidateItems", instanceCount);
            if (!instanceCount) {
                countPerformance("webgpuXIndexEmptyRanges");
                return undefined;
            }
        } else if (state.xQueryEnabled) {
            countPerformance("webgpuXIndexFallbackQueries");
        }

        if (state.semanticRangeActive) {
            const end = Math.min(
                firstInstance + instanceCount,
                state.semanticRange[1]
            );
            firstInstance = Math.max(firstInstance, state.semanticRange[0]);
            instanceCount = end - firstInstance;
            if (instanceCount <= 0) return undefined;
        }

        refreshVisibleRange(occurrence, state, draw);
        if (state.mark.getType() === "point" && !draw.placement) {
            const view = state.mark.unitView;
            const { clip, markClip } = occurrence;
            const clippedX =
                !!draw.scissor &&
                (clip?.clipX || markClip === true || markClip === "x");
            const clippedY =
                !!draw.scissor &&
                (clip?.clipY || markClip === true || markClip === "y");
            // A score or index range can still contain many offscreen quads.
            // Let the renderer cull within that range on a zoomed, clipped axis.
            const zoomedX =
                (clippedX || draw.visibleRange?.cullX === true) &&
                (view.getScaleResolution("x")?.getZoomLevel() ?? 1) >= 2;
            const zoomedY =
                (clippedY || draw.visibleRange?.cullY === true) &&
                (view.getScaleResolution("y")?.getZoomLevel() ?? 1) >= 2;
            draw.compactVisibility =
                (clippedX && zoomedX) || (clippedY && zoomedY)
                    ? "scissor"
                    : firstInstance === 0 &&
                      instanceCount === state.packed.data.length &&
                      (state.sparsePointVisibility || zoomedX || zoomedY);
        } else if (draw.compactVisibility) {
            draw.compactVisibility = false;
        }

        let resourceWrites;
        if (!state.updated) {
            state.updated = true;
            if (state.resourcesDirty) {
                resourceWrites = measurePerformance(
                    "retainedResourceSynchronization",
                    () =>
                        this.surface.updateMark(
                            state.mark,
                            translation.definition,
                            translation.config,
                            translation.properties ?? {},
                            this.#layout
                        )
                );
                state.resourcesDirty = false;
            }
        }

        draw.firstInstance = firstInstance;
        draw.instanceCount = instanceCount;
        if (draw.placement) {
            draw.placement.index = placementIndex;
        }
        this.surface.prepareDraw(state.mark, draw, state.source);
        items.push(draw);
        countPerformance("drawCommands");
        return resourceWrites;
    }

    get currentCoords() {
        const entry = peek(this.#viewStack);
        if (!entry) {
            throw new Error("No current view in WebGPU rendering context.");
        }
        return entry.coords;
    }
}

/**
 * Coalesces the stable topology of repeated sample views once per layout.
 * Ordinary paints can then replay the resulting command sequence directly.
 *
 * @param {PaintCommand[]} commands
 * @returns {PaintCommand[]}
 */
function coalesceSampleFacetBatches(commands) {
    /** @type {PaintCommand[]} */
    const result = [];
    /** @type {BatchCollector | undefined} */
    let batch;
    /** @type {BatchCollector[]} */
    const parents = [];

    for (const command of commands) {
        if (command.type === "beginSampleFacetBatch") {
            batch = createBatchCollector();
        } else if (command.type === "endSampleFacetBatch") {
            materializeBatch(/** @type {BatchCollector} */ (batch), result);
            batch = undefined;
        } else if (!batch) {
            result.push(command);
        } else if (command.type === "occurrence") {
            appendBatchItem(batch, command.occurrence.state.mark, command);
        } else if (command.type === "pushView") {
            parents.push(batch);
            batch = openBatchGroup(batch, command);
        } else {
            batch = parents.pop();
        }
    }
    return result;
}

/** @returns {BatchCollector} */
function createBatchCollector() {
    return { slots: new Map(), ordered: [] };
}

/** @param {BatchCollector} collector @param {object} key */
function getBatchSlot(collector, key) {
    let slot = collector.slots.get(key);
    if (!slot) {
        slot = { items: [] };
        collector.slots.set(key, slot);
        collector.ordered.push(slot);
    }
    return slot;
}

/** @param {BatchCollector} collector @param {object} key @param {PaintCommand} item */
function appendBatchItem(collector, key, item) {
    getBatchSlot(collector, key).items.push(item);
}

/**
 * @param {BatchCollector} collector
 * @param {Extract<PaintCommand, {type: "pushView"}>} command
 */
function openBatchGroup(collector, command) {
    const slot = getBatchSlot(collector, command.view);
    if (!slot.command) {
        slot.command = command;
        slot.collector = createBatchCollector();
    } else {
        slot.command.coords.push(...command.coords);
    }
    return slot.collector;
}

/** @param {BatchCollector} collector @param {PaintCommand[]} target */
function materializeBatch(collector, target) {
    for (const slot of collector.ordered) {
        if (slot.command && slot.collector) {
            target.push(slot.command);
            materializeBatch(slot.collector, target);
            target.push({ type: "popView" });
        } else {
            target.push(...slot.items);
        }
    }
}

/**
 * @param {Extract<PaintCommand, {type: "pushView"}>} command
 * @returns {import("@genome-spy/webgpu-renderer").RenderScope & {items: import("@genome-spy/webgpu-renderer").RenderItem[]}}
 */
function createGroup(command) {
    /** @type {import("@genome-spy/webgpu-renderer").RenderScope & {items: import("@genome-spy/webgpu-renderer").RenderItem[]}} */
    const group = {
        bounds: command.bounds,
        items: [],
        label: command.label,
    };
    if (command.localOpacity) {
        group.opacity = command.view.getOpacity();
    }
    return group;
}

/** @returns {import("@genome-spy/webgpu-renderer").DrawRect} */
function createDrawRect() {
    return { x: 0, y: 0, width: 0, height: 0 };
}

/**
 * @param {Occurrence} occurrence
 * @param {MarkState} state
 * @returns {import("@genome-spy/webgpu-renderer").DrawCommand}
 */
function createOccurrenceDraw(occurrence, state) {
    // Surface replaces these placeholder handles immediately before submission.
    // Keeping the complete renderer shape stable avoids rebuilding its nested
    // mark and placement envelopes on every paint.
    /** @type {import("@genome-spy/webgpu-renderer").DrawCommand} */
    const draw = {
        mark: {
            markId: /** @type {import("@genome-spy/webgpu-renderer").MarkId} */ (
                -1
            ),
        },
        viewport: occurrence.options.rotationFrame
            ? createDrawRect()
            : state.viewport,
        firstInstance: 0,
        instanceCount: 0,
    };
    if (occurrence.options.rotationFrame) draw.orientation = "rotate-90-ccw";
    if (
        occurrence.markClip !== "never" &&
        (occurrence.clip || occurrence.markClip)
    ) {
        draw.scissor = createDrawRect();
    }
    if (occurrence.cull) {
        const cullX = occurrence.cull === true || occurrence.cull === "x";
        const cullY = occurrence.cull === true || occurrence.cull === "y";
        draw.visibleRange = {
            x1: 0,
            y1: 0,
            x2: 0,
            y2: 0,
            cullX,
            cullY,
        };
    }
    if (state.source) {
        draw.placement = {
            set: { placementSetId: -1 },
            ...(occurrence.options.placement?.clipToPlacement
                ? {
                      clipToPlacement:
                          occurrence.options.placement.clipToPlacement,
                  }
                : {}),
        };
    }
    return draw;
}

/**
 * @param {MarkState} state
 * @returns {import("@genome-spy/webgpu-renderer").MarkConfig["placementIndex"] | undefined}
 */
function createPlacementIndexConfig(state) {
    if (state.source) {
        return { source: "draw" };
    }
    return undefined;
}

/**
 * Materializes closure-backed geometry into stable renderer-facing records.
 * This allocation-free fallback remains necessary until every producer has a
 * complete geometry revision.
 *
 * @param {Occurrence} occurrence
 * @param {MarkState} state
 * @param {import("@genome-spy/webgpu-renderer").DrawCommand} draw
 */
function refreshVisibleRange(occurrence, state, draw) {
    if (draw.visibleRange) {
        const clip = presentClip(occurrence.clip);
        const xCoords =
            draw.visibleRange.cullX && clip?.clipX
                ? clip.rect
                : occurrence.coords.presented();
        const yCoords =
            draw.visibleRange.cullY && clip?.clipY
                ? clip.rect
                : occurrence.coords.presented();
        const origin = state.ownerCoords.presented();
        const x = xCoords.x;
        const y = yCoords.y;
        draw.visibleRange.x1 = (draw.visibleRange.cullX ? x : 0) - origin.x;
        draw.visibleRange.x2 = x + xCoords.width - origin.x;
        draw.visibleRange.y1 = (draw.visibleRange.cullY ? y : 0) - origin.y;
        draw.visibleRange.y2 = y + yCoords.height - origin.y;
    }
}

/**
 * @param {import("@genome-spy/webgpu-renderer").DrawRect} target
 * @param {Rectangle} source
 */
function writeDrawRect(target, source) {
    target.x = source.x;
    target.y = source.y;
    target.width = source.width;
    target.height = source.height;
}

/**
 * Turn a local rectangle into canvas bounds, leaving unclipped axes unbounded.
 * @param {import("@genome-spy/webgpu-renderer").DrawRect} rect
 * @param {Rectangle} frame
 * @param {{width: number, height: number}} canvas
 * @param {boolean} [clipX]
 * @param {boolean} [clipY]
 */
function turnRect(rect, frame, canvas, clipX = true, clipY = true) {
    const { x, y, width, height } = rect;
    const plot = frame.presented();
    rect.x = clipY ? plot.x + y : 0;
    rect.y = clipX ? plot.y2 - x - width : 0;
    rect.width = clipY ? height : canvas.width;
    rect.height = clipX ? width : canvas.height;
}

/**
 * @param {MarkState} state
 * @param {{width: number, height: number}} canvas
 * @param {Float32Array} rectangles
 */
function writeOccurrencePlacements(state, canvas, rectangles) {
    for (const occurrence of state.occurrences) {
        const target = occurrence.markCoords.presented();
        const offset = occurrence.placementIndex * 4;
        rectangles[offset] = target.x / canvas.width;
        rectangles[offset + 1] = target.y / canvas.height;
        rectangles[offset + 2] = Math.max(target.width, 1) / canvas.width;
        rectangles[offset + 3] = Math.max(target.height, 1) / canvas.height;
    }
}

/**
 * @param {Occurrence} occurrence
 * @param {import("@genome-spy/webgpu-renderer").DrawRect} scissor
 * @param {{width: number, height: number}} canvas
 */
function writeOccurrenceScissor(occurrence, scissor, canvas) {
    const clip = presentClip(occurrence.clip);
    const markClip = occurrence.markClip;
    scissor.x = clip?.clipX ? clip.rect.x : 0;
    scissor.y = clip?.clipY ? clip.rect.y : 0;
    scissor.width = clip?.clipX ? clip.rect.width : canvas.width;
    scissor.height = clip?.clipY ? clip.rect.height : canvas.height;
    if (markClip === true || markClip === "x") {
        const { x, width } = occurrence.coords.presented();
        const left = clip?.clipX ? Math.max(scissor.x, x) : x;
        scissor.width = clip?.clipX
            ? Math.min(scissor.x + scissor.width, x + width) - left
            : width;
        scissor.x = left;
    }
    if (markClip === true || markClip === "y") {
        const { y, height } = occurrence.coords.presented();
        const top = clip?.clipY ? Math.max(scissor.y, y) : y;
        scissor.height = clip?.clipY
            ? Math.min(scissor.y + scissor.height, y + height) - top
            : height;
        scissor.y = top;
    }
    const frame = occurrence.options.rotationFrame;
    if (frame)
        turnRect(
            scissor,
            frame,
            canvas,
            !!clip?.clipX || markClip === true || markClip === "x",
            !!clip?.clipY || markClip === true || markClip === "y"
        );
}

/**
 * Rejects offscreen placements before reading their live clip rectangles.
 *
 * @param {Occurrence} occurrence
 * @param {number} index
 * @param {import("@genome-spy/webgpu-renderer").DrawRect | undefined} scissor
 * @param {import("@genome-spy/webgpu-renderer").DrawRect} bounds
 * @param {{width: number, height: number}} canvas
 */
function preparePlacementScissor(occurrence, index, scissor, bounds, canvas) {
    const { source, viewport: owner } = occurrence.state;
    const rectangles = source.getSnapshot().rectangles;
    const offset = index * 4;
    if (offset + 3 >= rectangles.length) return false;

    bounds.x = owner.x + rectangles[offset] * owner.width;
    bounds.y = owner.y + rectangles[offset + 1] * owner.height;
    bounds.width = rectangles[offset + 2] * owner.width;
    bounds.height = rectangles[offset + 3] * owner.height;
    const frame = occurrence.options.rotationFrame;
    if (frame) turnRect(bounds, frame, canvas);
    const { x, y, width, height } = bounds;
    if (!(height > 0 && y < canvas.height && y + height > 0)) return false;
    if (!(width > 0 && x < canvas.width && x + width > 0)) return false;

    if (!scissor) return canvas.width > 0 && canvas.height > 0;
    writeOccurrenceScissor(occurrence, scissor, canvas);
    const x1 = Math.max(0, scissor.x);
    const y1 = Math.max(0, scissor.y);
    const x2 = Math.min(canvas.width, scissor.x + scissor.width);
    const y2 = Math.min(canvas.height, scissor.y + scissor.height);
    return (
        x1 < x2 &&
        y1 < y2 &&
        x < x2 &&
        y < y2 &&
        x + width > x1 &&
        y + height > y1
    );
}

/**
 * @param {Extract<PaintCommand, {type: "pushView"}>} command
 * @param {{width: number, height: number}} target
 */
function writeScopeBounds(command, target) {
    if (!command.clipX && !command.clipY) {
        command.bounds.width = target.width;
        command.bounds.height = target.height;
        return;
    }

    const first = command.coords[0].presented();
    let x1 = first.x;
    let y1 = first.y;
    let x2 = x1 + first.width;
    let y2 = y1 + first.height;
    for (let index = 1; index < command.coords.length; index++) {
        const coords = command.coords[index].presented();
        x1 = Math.min(x1, coords.x);
        y1 = Math.min(y1, coords.y);
        x2 = Math.max(x2, coords.x + coords.width);
        y2 = Math.max(y2, coords.y + coords.height);
    }
    command.bounds.x = command.clipX ? x1 : 0;
    command.bounds.y = command.clipY ? y1 : 0;
    command.bounds.width = command.clipX ? Math.max(0, x2 - x1) : target.width;
    command.bounds.height = command.clipY
        ? Math.max(0, y2 - y1)
        : target.height;
}

/**
 * @typedef {object} MarkState
 * @property {import("../../marks/mark.js").default} mark
 * @property {Occurrence[]} occurrences
 * @property {import("./webGpuMarkData.js").PackedMarkData | undefined} packed
 * @property {[number, number]} semanticRange
 * @property {boolean} semanticRangeActive
 * @property {boolean} sparsePointVisibility
 * @property {import("../../view/layout/placementSource.js").default | undefined} source
 * @property {boolean} generatedSource
 * @property {[number, number]} xQueryDomain
 * @property {[number, number]} xIndexedRange
 * @property {boolean} xQueryEnabled
 * @property {boolean} updated
 * @property {boolean} active
 * @property {Rectangle | undefined} ownerCoords
 * @property {number | undefined} validatedTopologyRevision
 * @property {ReturnType<typeof createWebGpuMarkConfig>} translation
 * @property {{width: number, height: number} | undefined} configBounds
 * @property {number} configRevision
 * @property {number} resourceRevision
 * @property {boolean} resourcesDirty
 * @property {import("@genome-spy/webgpu-renderer").DrawRect} viewport
 * @property {Float32Array | undefined} generatedRectangles
 */

/**
 * @typedef {
 *   | {type: "beginSampleFacetBatch"}
 *   | {type: "endSampleFacetBatch"}
 *   | {type: "pushView", view: import("../../view/view.js").default, label?: string, coords: Rectangle[], rotated: boolean, localOpacity: boolean, clipX: boolean, clipY: boolean, bounds: import("@genome-spy/webgpu-renderer").DrawRect}
 *   | {type: "popView"}
 *   | {type: "occurrence", occurrence: Occurrence}
 * } PaintCommand
 */

/**
 * @typedef {object} BatchCollector
 * @property {Map<object, BatchSlot>} slots
 * @property {BatchSlot[]} ordered
 */

/**
 * @typedef {object} BatchSlot
 * @property {PaintCommand[]} items
 * @property {Extract<PaintCommand, {type: "pushView"}> | undefined} [command]
 * @property {BatchCollector | undefined} [collector]
 */

/**
 * @typedef {object} Occurrence
 * @property {MarkState} state
 * @property {import("../../types/rendering.js").RenderingOptions} options
 * @property {Rectangle} coords
 * @property {Rectangle} markCoords
 * @property {import("../../types/rendering.js").ClipOptions | undefined} clip
 * @property {import("../../spec/mark.js").MarkProps["clip"]} markClip
 * @property {import("../../spec/mark.js").MarkProps["cullByVisibleRange"]} cull
 * @property {import("./webGpuMarkData.js").PackedMarkRange} range
 * @property {number} placementIndex
 * @property {import("@genome-spy/webgpu-renderer").DrawCommand | undefined} draw
 */

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} message
 */
function createViewError(mark, message) {
    const error = new Error(
        `${message} Mark: ${mark.getType()}. View: ${mark.unitView.getPathString()}`
    );
    /** @type {any} */ (error).view = mark.unitView;
    return error;
}

import deepEqual from "../../utils/deepEqual.js";
import { createRenderer } from "@genome-spy/webgpu-renderer";
import {
    isPrimaryPositionalChannel,
    positionalChannels,
} from "../../encoder/channels.js";
import {
    getWebGpuCategorySelectionBinding,
    getWebGpuChannelResolution,
    isWebGpuScaleDependentValue,
    prepareMarkSeries,
} from "./webGpuMarkAdapter.js";

import CanvasSizeHelper from "../canvasSizeHelper.js";
import { withPresentation } from "../../view/layout/rectangle.js";
import PlacementSource from "../../view/layout/placementSource.js";
import WebGpuViewRenderingContext from "./webGpuViewRenderingContext.js";

/** @type {Readonly<Record<string, {value: any, dynamic?: boolean}>>} */
const EMPTY_PROPERTIES = Object.freeze({});
const DEFAULT_LAYOUT = Symbol();

/** @typedef {import("@genome-spy/webgpu-renderer").SharedScaleHandle} SharedScaleHandle */
/** @typedef {import("../../scales/scaleInstanceManager.js").MappingConfiguration} MappingConfiguration */

/**
 * Only primitives can suppress a write: uniform vectors may reuse mutable storage.
 * @param {any} previous
 * @param {any} value
 */
function equalUniformValues(previous, value) {
    return (
        (value === null || typeof value !== "object") &&
        Object.is(previous, value)
    );
}

/** @typedef {import("@genome-spy/webgpu-renderer/marks/raster").RasterConfig} RasterConfig */
/** @typedef {import("@genome-spy/webgpu-renderer").MarkConfig | RasterConfig | import("./webGpuMarkAdapter.js").DirectConfig} SurfaceConfig */
/** @typedef {Pick<import("@genome-spy/webgpu-renderer").ChannelConfigInput, "scale" | "conditions" | "band" | "gapPeer">} PositionConfig */

/**
 * @param {PositionConfig | undefined} before
 * @param {PositionConfig | undefined} after
 * @returns {boolean}
 */
function positionBindingChanged(before, after) {
    const beforeScale = localScale(before?.scale);
    const afterScale = localScale(after?.scale);
    return (
        !!beforeScale?.gapEnabled !== !!afterScale?.gapEnabled ||
        (before?.band ?? beforeScale?.band) !==
            (after?.band ?? afterScale?.band) ||
        (before?.gapPeer ?? beforeScale?.gapPeer) !==
            (after?.gapPeer ?? afterScale?.gapPeer) ||
        (before?.conditions?.length ?? 0) !==
            (after?.conditions?.length ?? 0) ||
        !!after?.conditions?.some((condition, index) =>
            positionBindingChanged(
                before?.conditions?.[index]?.channel,
                condition.channel
            )
        )
    );
}

/** @param {PositionConfig["scale"]} scale */
function localScale(scale) {
    return scale && "type" in scale ? scale : undefined;
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @returns {string}
 */
function getGpuMarkLabel(mark) {
    return `${mark.unitView.getPathString()} [${mark.getType()}]`;
}

/**
 * Owns the live WebGPU canvas and the low-level renderer used by the PoC.
 */
export default class WebGpuSurface {
    /** @type {CanvasSizeHelper} */
    #sizeHelper;

    /** @type {import("@genome-spy/webgpu-renderer").Renderer | undefined} */
    #renderer;

    #finalized = false;

    /** @type {Map<import("../../marks/mark.js").default, RetainedMark>} */
    #marks = new Map();

    /** @type {Map<ScaleResolution, SharedMapping>} */
    #sharedScales = new Map();

    /** @type {WeakMap<import("../../view/layout/placementSource.js").default, {set: import("@genome-spy/webgpu-renderer").PlacementSetHandle, topologyRevision: number, geometryRevision: number}>} */
    #placementSets = new WeakMap();

    /** @type {Map<import("../../marks/mark.js").default, PlacementSource>} */
    #occurrencePlacementSources = new Map();

    /** @type {WeakSet<import("../../marks/mark.js").default>} */
    #registeredMarkOwners = new WeakSet();

    /** @type {{logicalWidth: number, logicalHeight: number, physicalWidth: number, physicalHeight: number} | undefined} */
    #appliedSize;

    /**
     * @param {import("../renderingBackend.js").RenderingBackendOptions} options
     */
    constructor(options) {
        this.options = options;
        this.canvas = document.createElement("canvas");
        options.container.appendChild(this.canvas);

        this.#sizeHelper = new CanvasSizeHelper(
            options.container,
            this.canvas,
            options.sizeSource,
            () => {
                if (this.#adjustCanvas()) {
                    options.onCanvasResize();
                }
            }
        );
        this.#adjustCanvas();
    }

    async initialize() {
        this.#renderer = await createRenderer(this.canvas, {
            onInvalidate: () => {
                if (this.#renderer) {
                    this.options.onRenderInvalidated?.();
                }
            },
            onDeviceLoss: (info) => {
                if (!this.#finalized) {
                    const detail = info.message ? `: ${info.message}` : "";
                    this.options.onError?.(
                        new Error(
                            `WebGPU device was lost (${info.reason})${detail}`
                        )
                    );
                }
            },
        });
        this.#updateRendererGlobals();
    }

    /** @param {number} [minimumHeight] */
    invalidateSize(minimumHeight) {
        this.#sizeHelper.invalidate(minimumHeight);
        return this.#adjustCanvas();
    }

    #adjustCanvas() {
        const logicalSize = this.getLogicalCanvasSize();
        const physicalSize =
            this.#sizeHelper.getPhysicalCanvasSize(logicalSize);
        if (
            this.#appliedSize?.logicalWidth == logicalSize.width &&
            this.#appliedSize.logicalHeight == logicalSize.height &&
            this.#appliedSize.physicalWidth == physicalSize.width &&
            this.#appliedSize.physicalHeight == physicalSize.height
        ) {
            return false;
        }

        this.canvas.style.width = `${logicalSize.width}px`;
        this.canvas.style.height = `${logicalSize.height}px`;
        this.canvas.width = physicalSize.width;
        this.canvas.height = physicalSize.height;
        this.#appliedSize = {
            logicalWidth: logicalSize.width,
            logicalHeight: logicalSize.height,
            physicalWidth: physicalSize.width,
            physicalHeight: physicalSize.height,
        };
        this.#updateRendererGlobals();
        return true;
    }

    #updateRendererGlobals() {
        if (!this.#renderer || !this.#appliedSize) {
            return;
        }
        if (
            this.#appliedSize.logicalWidth <= 0 ||
            this.#appliedSize.logicalHeight <= 0
        ) {
            // Auto-sized views can expose a transient zero-sized canvas before
            // the first layout pass establishes their requested dimensions.
            return;
        }
        this.#renderer.updateGlobals({
            width: this.#appliedSize.logicalWidth,
            height: this.#appliedSize.logicalHeight,
            dpr: this.getDevicePixelRatio(),
        });
    }

    getLogicalCanvasSize() {
        return this.#sizeHelper.getLogicalCanvasSize();
    }

    getDevicePixelRatio() {
        return this.#sizeHelper.getDevicePixelRatio();
    }

    /**
     * Creates an export canvas on the live renderer's device.
     *
     * @param {number} logicalWidth
     * @param {number} logicalHeight
     * @param {number} pixelRatio
     */
    createExportTarget(logicalWidth, logicalHeight, pixelRatio) {
        if (!this.#renderer) {
            throw new Error("The WebGPU surface has not been initialized.");
        }
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(logicalWidth * pixelRatio);
        canvas.height = Math.ceil(logicalHeight * pixelRatio);
        return {
            handle: this.#renderer.createDetachedTarget(canvas, {
                width: logicalWidth,
                height: logicalHeight,
                dpr: pixelRatio,
            }),
            canvas,
            logicalWidth,
            logicalHeight,
            pixelRatio,
        };
    }

    /**
     * Compiles and submits an export layout without replacing the live
     * coordinator's frame plan.
     *
     * @param {import("../../view/layout/layoutResult.js").default} layoutResult
     * @param {WebGpuExportTarget} target
     * @param {GPUColor} clearColor
     * @param {object} [options]
     * @param {(mark: import("../../marks/mark.js").default) => boolean} [options.markPredicate]
     * @param {boolean} [options.applyViewOpacity]
     * @param {number} [options.pixelOffset]
     */
    renderLayoutToTarget(layoutResult, target, clearColor, options = {}) {
        const framePlan = new WebGpuViewRenderingContext({
            surface: this,
            target: {
                width: target.logicalWidth,
                height: target.logicalHeight,
                dpr: target.pixelRatio,
            },
            ...options,
        });
        layoutResult.collectRenderCommands(framePlan);
        framePlan.finish();
        target.handle.render({
            items: withPresentation(() => framePlan.render()),
            clearColor,
        });
    }

    /**
     * Returns a renderer-owned resource derived from a Core placement source.
     * Replacement preserves the public handle and mark pipeline identity.
     *
     * @param {import("../../view/layout/placementSource.js").default} source
     */
    getPlacementSet(source) {
        if (!this.#renderer) {
            throw new Error("The WebGPU surface has not been initialized.");
        }

        const snapshot = source.getSnapshot();
        const cached = this.#placementSets.get(source);
        if (!cached) {
            const set = this.#renderer.createPlacementSet({
                rectangles: snapshot.rectangles,
            });
            const entry = {
                set,
                topologyRevision: snapshot.topology.revision,
                geometryRevision: snapshot.geometryRevision,
            };
            this.#placementSets.set(source, entry);
            source.onDispose(() => {
                const current = this.#placementSets.get(source);
                if (current) {
                    current.set.destroy();
                    this.#placementSets.delete(source);
                }
            });
            return set;
        }

        if (
            cached.topologyRevision !== snapshot.topology.revision ||
            cached.geometryRevision !== snapshot.geometryRevision
        ) {
            cached.set.replace({ rectangles: snapshot.rectangles });
            cached.topologyRevision = snapshot.topology.revision;
            cached.geometryRevision = snapshot.geometryRevision;
        }
        return cached.set;
    }

    /**
     * Publishes adapter-owned placement for repeated ordinary occurrences.
     * The source follows logical mark ownership and survives empty frames.
     *
     * @param {import("../../marks/mark.js").default} mark
     * @param {Float32Array} rectangles
     */
    updateOccurrencePlacements(mark, rectangles) {
        this.#registerMarkOwner(mark);
        let source = this.#occurrencePlacementSources.get(mark);
        if (!source) {
            source = new PlacementSource();
            source.replaceTopology(
                Array.from({ length: rectangles.length / 4 }, (_, index) => [
                    index,
                ]),
                rectangles
            );
            this.#occurrencePlacementSources.set(mark, source);
        } else {
            const snapshot = source.getSnapshot();
            if (snapshot.rectangles.length !== rectangles.length) {
                source.replaceTopology(
                    Array.from(
                        { length: rectangles.length / 4 },
                        (_, index) => [index]
                    ),
                    rectangles
                );
            } else if (!equalFloat32Arrays(snapshot.rectangles, rectangles)) {
                source.replaceGeometry(rectangles);
            }
        }
        return source;
    }

    /**
     * @param {import("../../marks/mark.js").default} mark
     * @param {import("./webGpuMarkAdapter.js").MarkTranslation} translation
     * @param {symbol} [layout] Frame-plan identity used to select compatible ranges.
     * @returns {number} Number of retained resource writes.
     */
    updateMark(mark, translation, layout = DEFAULT_LAYOUT) {
        if (!this.#renderer) {
            throw new Error("The WebGPU surface has not been initialized.");
        }

        this.#registerMarkOwner(mark);
        const retained = this.#marks.get(mark);
        if (retained?.config === translation.config) {
            return this.#syncMark(
                mark,
                translation,
                retained,
                retained.sharedMappings
            );
        }

        // A new range must not displace a live sibling's scale until the
        // renderer accepts the mark. Multiple endpoints can borrow one handle.
        /** @type {SharedMappings} */
        const mappings = new Map();
        try {
            const config = /** @type {SurfaceConfig} */ (translation.config);
            this.#resolveSharedScales(mark, config, layout, mappings);
            const writes = this.#syncMark(
                mark,
                translation,
                retained,
                mappings
            );
            for (const shared of mappings.values()) shared.layout = layout;
            return writes;
        } catch (error) {
            for (const shared of new Set(mappings.values())) {
                if (!shared.users) shared.handle.destroy();
            }
            throw error;
        }
    }

    /**
     * @param {import("../../marks/mark.js").default} mark
     * @param {import("./webGpuMarkAdapter.js").MarkTranslation} translation
     * @param {RetainedMark | undefined} retained
     * @param {SharedMappings} sharedMappings
     */
    #syncMark(mark, translation, retained, sharedMappings) {
        const { definition, properties = EMPTY_PROPERTIES } = translation;
        const direct = "prepared" in translation ? translation : undefined;
        const config = /** @type {any} */ (translation.config);
        const configChanged = retained?.config !== config;
        const previous =
            retained && "prepared" in retained ? retained : undefined;
        const series = direct
            ? undefined
            : configChanged
              ? collectSeries(config)
              : retained.series;
        const resourceExpressionsRevision = mark.getRenderingRevision(
            "resourceExpressions"
        );
        const programKey =
            retained?.definition === definition && !configChanged
                ? retained.programKey
                : definition.getProgramKey?.(config);
        const recreate =
            !retained ||
            !!direct !== !!previous ||
            retained.definition !== definition ||
            !Object.is(retained.programKey, programKey) ||
            (!direct &&
                configChanged &&
                narrowSeriesFormatChanged(retained.series, series)) ||
            (configChanged &&
                positionalChannels.some(
                    (channel) =>
                        retained.sharedMappings.get(channel) !==
                            sharedMappings.get(channel) ||
                        positionBindingChanged(
                            (retained.config.position ??
                                retained.config.channels)?.[channel],
                            ("data" in config
                                ? config.position
                                : config.channels)?.[channel]
                        )
                )) ||
            !!retained.config.placementIndex !== !!config.placementIndex ||
            retained.config.placementIndex?.source !==
                config.placementIndex?.source;

        // Only compare small input descriptions on a translation miss. A
        // new handle always needs storage, even with the same publication.
        const needsPacket =
            direct &&
            (recreate ||
                (configChanged &&
                    !deepEqual(previous.prepared, direct.prepared.key)));
        const bound = needsPacket
            ? bindSharedScales(direct.config, sharedMappings)
            : undefined;
        const result = needsPacket
            ? prepareMarkSeries(
                  mark,
                  direct.prepared,
                  this.#renderer.seriesLayout(direct.definition, bound)
              )
            : undefined;

        if (
            recreate ||
            (result && !previous.handle.series.canReplace(result.packet))
        ) {
            const label = getGpuMarkLabel(mark);
            const storage = direct
                ? {
                      prepared: direct.prepared.key,
                      handle: this.#renderer.createMark(
                          direct.definition,
                          bound,
                          { label, series: result.packet }
                      ),
                  }
                : {
                      series,
                      handle: this.#renderer.createMark(
                          definition,
                          bindSharedScales(config, sharedMappings),
                          { label }
                      ),
                  };
            result?.accept();
            if (retained) {
                this.#renderer.destroyMark(retained.handle.markId);
            }
            for (const shared of sharedMappings.values()) {
                this.#sharedScales.set(shared.resolution, shared);
                shared.users++;
            }
            for (const shared of retained?.sharedMappings.values() ?? []) {
                this.#releaseSharedScale(shared);
            }
            retained = {
                definition,
                programKey,
                ...storage,
                config,
                sharedMappings,
                properties,
                bindings: compileResourceBindings(
                    storage.handle,
                    config,
                    properties
                ),
                selections: new Map(),
                resourceExpressionsRevision: undefined,
            };
            this.#marks.set(mark, retained);
        }
        let writes = 0;
        retained.handle.batchUpdates(() => {
            const configChanged = retained.config !== config;
            // Scale changes leave unrelated resource expressions unchanged.
            const scalesOnly =
                !configChanged &&
                retained.properties === properties &&
                resourceExpressionsRevision !== undefined &&
                retained.resourceExpressionsRevision ===
                    resourceExpressionsRevision;
            if (configChanged && "prepared" in retained && result) {
                retained.handle.series.replace(result.packet);
                result.accept();
                retained.prepared = direct.prepared.key;
                writes++;
            } else if (configChanged && !("prepared" in retained)) {
                const seriesChanged = config.data
                    ? config.data !== retained.config.data ||
                      config.placementIndex?.data !==
                          retained.config.placementIndex?.data
                    : config.count !== retained.config.count ||
                      Object.entries(series).some(
                          ([name, data]) => data !== retained.series[name]
                      );
                if (seriesChanged) {
                    retained.handle.series.replace(series, config.count);
                    retained.series = series;
                    writes++;
                }
            }
            if (configChanged || retained.properties !== properties) {
                // Renderer slot shape is immutable for one definition.
                // TODO: Recreate the handle if Core relaxes that contract.
                retained.bindings = compileResourceBindings(
                    retained.handle,
                    config,
                    properties,
                    retained.bindings
                );
                retained.config = config;
                retained.properties = properties;
            }
            writes += updateResourceBindings(
                scalesOnly ? retained.bindings.scales : retained.bindings.all
            );
            writes += updateRetainedSelections(retained, mark);
            retained.resourceExpressionsRevision = resourceExpressionsRevision;
        });
        return writes;
    }

    /**
     * @param {import("../../marks/mark.js").default} mark
     * @param {SurfaceConfig} config
     * @param {symbol} layout
     * @param {SharedMappings} sharedMappings
     */
    #resolveSharedScales(mark, config, layout, sharedMappings) {
        const channels =
            /** @type {Record<string, import("@genome-spy/webgpu-renderer").ChannelConfigInput>} */ (
                "data" in config ? config.position : config.channels
            );
        for (const channel of positionalChannels) {
            const input = channels?.[channel];
            const scale = localScale(input?.scale);
            if (!scale || input.conditions?.length) continue;
            const resolution = getWebGpuChannelResolution(input);
            if (
                !resolution ||
                !isPrimaryPositionalChannel(resolution.channel) ||
                mark.unitView.resolutions.scale[resolution.channel] ===
                    resolution
            ) {
                continue;
            }

            const range = scale.range;
            const selected = sharedMappings
                .values()
                .find((mapping) => mapping.resolution === resolution);
            let shared = selected ?? this.#sharedScales.get(resolution);
            const matches =
                shared &&
                shared.source.definition === scale.definition &&
                shared.source.clamp === scale.clamp &&
                shared.source.round === scale.round &&
                !!shared.source.gapEnabled === !!scale.gapEnabled &&
                deepEqual(shared.range, range);
            if (!matches) {
                // The first compatible consumer in the new layout selects a range.
                if (
                    (selected || shared?.layout === layout) &&
                    !deepEqual(shared.range, range)
                )
                    continue;
                const handle = this.#renderer.createSharedScale(scale);
                if (!handle) continue;
                shared = {
                    resolution,
                    layout,
                    handle,
                    source: scale,
                    range,
                    users: 0,
                    mapping: resolution.getMappingRef(),
                    previous: undefined,
                };
            }
            sharedMappings.set(channel, shared);
        }
    }

    updateSharedScales() {
        for (const shared of this.#sharedScales.values()) {
            const mapping = shared.mapping.get();
            if (mapping === shared.previous) continue;
            const { source, previous } = shared;
            shared.handle.update({
                ...(source.type !== "band" ||
                mapping.domain !== previous?.domain
                    ? { domain: source.domain }
                    : {}),
                ...(mapping.gapPositions !== previous?.gapPositions
                    ? { gapPositions: source.gapPositions }
                    : {}),
                range: source.range,
                viewport: source.viewport,
                gapWidth: source.gapWidth,
                gapDomain: source.gapDomain,
                paddingInner: source.paddingInner,
                paddingOuter: source.paddingOuter,
                align: source.align,
            });
            shared.previous = mapping;
        }
    }

    /** @param {SharedMapping} shared */
    #releaseSharedScale(shared) {
        if (--shared.users) return;
        if (this.#sharedScales.get(shared.resolution) === shared)
            this.#sharedScales.delete(shared.resolution);
        shared.handle.destroy();
    }

    /**
     * @param {import("../../marks/mark.js").default} mark
     * @param {import("@genome-spy/webgpu-renderer").DrawCommand} draw
     * @param {PlacementSource | undefined} placementSource
     */
    prepareDraw(mark, draw, placementSource) {
        if (!this.#renderer) {
            throw new Error("The WebGPU surface has not been initialized.");
        }
        const retained = this.#marks.get(mark);
        if (!retained) {
            throw new Error("Cannot draw a WebGPU mark before updating it.");
        }

        draw.mark = retained.handle;
        if (placementSource) {
            if (!draw.placement) {
                throw new Error(
                    "Placement source requires a materialized draw placement."
                );
            }
            draw.placement.set = this.getPlacementSet(placementSource);
        }
    }

    /**
     * @param {import("@genome-spy/webgpu-renderer").RenderItem[]} items
     * @param {GPUColor} [clearColor]
     */
    render(items, clearColor) {
        if (!this.#renderer) {
            throw new Error("The WebGPU surface has not been initialized.");
        }
        this.#renderer.render({
            items,
            ...(clearColor ? { clearColor } : {}),
        });
    }

    /** @param {import("@genome-spy/webgpu-renderer").DrawCommand[]} draws */
    renderPicking(draws) {
        if (!this.#renderer) {
            throw new Error("The WebGPU surface has not been initialized.");
        }
        this.#renderer.renderPicking({ draws });
    }

    /**
     * Reads a unique id in logical canvas coordinates.
     *
     * @param {number} x
     * @param {number} y
     * @returns {Promise<number | null>}
     */
    pick(x, y) {
        if (!this.#renderer) {
            throw new Error("The WebGPU surface has not been initialized.");
        }
        return this.#renderer.pick(x, y);
    }

    finalize() {
        if (this.#finalized) {
            return;
        }
        this.#finalized = true;
        for (const source of this.#occurrencePlacementSources.values()) {
            source.dispose();
        }
        this.#renderer?.destroy();
        this.#sharedScales.clear();
        this.#renderer = undefined;
        this.#marks.clear();
        this.#placementSets = new WeakMap();
        this.#occurrencePlacementSources.clear();
        this.#registeredMarkOwners = new WeakSet();
        this.#sizeHelper.finalize();
        this.canvas.remove();
    }

    /** @param {import("../../marks/mark.js").default} mark */
    #registerMarkOwner(mark) {
        if (this.#registeredMarkOwners.has(mark)) {
            return;
        }
        this.#registeredMarkOwners.add(mark);
        mark.unitView?.registerDisposer?.(() => this.#releaseMark(mark));
    }

    /** @param {import("../../marks/mark.js").default} mark */
    #releaseMark(mark) {
        const retained = this.#marks.get(mark);
        if (retained) {
            this.#renderer?.destroyMark(retained.handle.markId);
            this.#marks.delete(mark);
            for (const shared of retained.sharedMappings.values())
                this.#releaseSharedScale(shared);
        }
        const source = this.#occurrencePlacementSources.get(mark);
        if (source) {
            source.dispose();
            this.#occurrencePlacementSources.delete(mark);
        }
    }
}

/**
 * @typedef {object} WebGpuExportTarget
 * @property {import("@genome-spy/webgpu-renderer").DetachedTargetHandle} handle
 * @property {HTMLCanvasElement} canvas
 * @property {number} logicalWidth
 * @property {number} logicalHeight
 * @property {number} pixelRatio
 */

/** @param {Float32Array} first @param {Float32Array} second */
function equalFloat32Arrays(first, second) {
    if (first.length !== second.length) {
        return false;
    }
    for (let index = 0; index < first.length; index++) {
        if (first[index] !== second[index]) {
            return false;
        }
    }
    return true;
}

/**
 * @template {SurfaceConfig} T
 * @param {T} config
 * @param {SharedMappings} sharedMappings
 * @returns {T}
 */
function bindSharedScales(config, sharedMappings) {
    if (!sharedMappings.size) return config;
    const channels =
        /** @type {Record<string, import("@genome-spy/webgpu-renderer").ChannelConfigInput>} */ ({
            ...("data" in config ? config.position : config.channels),
        });
    for (const [name, { handle }] of sharedMappings) {
        const input = channels[name];
        const { band, gapAxis, gapPeer, gapBefore } = localScale(input.scale);
        channels[name] = {
            ...input,
            scale: handle,
            band,
            gapAxis,
            gapPeer,
            gapBefore,
        };
    }
    return "data" in config
        ? { ...config, position: channels }
        : { ...config, channels };
}

/**
 * Compiles Core's owned or computed leaves into direct renderer-slot updates.
 * Retaining the results also filters unchanged leaves across config replacement.
 * Scale-only publications use the subset that depends on mappings.
 *
 * @param {import("@genome-spy/webgpu-renderer").MarkHandle<any, Record<string, any>>} handle
 * @param {any} config
 * @param {Record<string, {value: any, dynamic?: boolean}>} properties
 * @param {ResourceBindings} [previousBindings]
 * @returns {ResourceBindings}
 */
function compileResourceBindings(
    handle,
    config,
    properties,
    previousBindings = { all: [], scales: [] }
) {
    const previousValues = new Map(
        previousBindings.all.map((binding) => [binding.key, binding.value])
    );
    /** @type {ResourceBindings} */
    const bindings = { all: [], scales: [] };

    /**
     * @param {string} key
     * @param {() => any} read
     * @param {(value: any) => void} write
     * @param {boolean} [skipUndefined]
     * @param {boolean} [scaleDependent]
     */
    const add = (
        key,
        read,
        write,
        skipUndefined = false,
        scaleDependent = false
    ) => {
        const current = read();
        const previous = previousValues.get(key);
        const value =
            previousValues.has(key) && !deepEqual(previous, current)
                ? previous
                : current;

        /** @type {ResourceBinding} */
        const binding = {
            key,
            read,
            write,
            value,
            skipUndefined,
            equals: deepEqual,
        };
        bindings.all.push(binding);
        if (scaleDependent) bindings.scales.push(binding);
        return binding;
    };

    for (const [name, channel] of Object.entries({
        ...config.position,
        ...config.channels,
    })) {
        compileChannelBindings(
            add,
            `channel:${name}:default`,
            handle.scales[name]?.default,
            handle.values[name]?.default,
            channel
        );

        for (const [conditionIndex, condition] of (
            channel.conditions ?? []
        ).entries()) {
            if (!condition.channel) {
                continue;
            }
            compileChannelBindings(
                add,
                `channel:${name}:condition:${conditionIndex}`,
                handle.scales[name]?.conditions?.[conditionIndex],
                handle.values[name]?.conditions?.[conditionIndex],
                condition.channel
            );
        }
    }

    for (const [name, property] of Object.entries(properties)) {
        const slot = handle.properties?.[name];
        if (!slot) {
            throw new Error(`Renderer mark has no property slot "${name}".`);
        }
        const binding = add(`property:${name}`, () => property.value, slot.set);
        if (property.dynamic) binding.equals = equalUniformValues;
    }

    for (const [name, scalar] of Object.entries(config.scalarSlots ?? {})) {
        const slot = handle.scalarSlots?.[name];
        if (slot) {
            // Point semantic thresholds depend on zoom, outside channel scales.
            add(
                `scalar:${name}`,
                () => scalar.value,
                (value) => slot.set(value),
                false,
                true
            ).equals = equalUniformValues;
        }
    }
    return bindings;
}

/**
 * @param {(key: string, read: () => any, write: (value: any) => void, skipUndefined?: boolean, scaleDependent?: boolean) => ResourceBinding} add
 * @param {string} key
 * @param {import("@genome-spy/webgpu-renderer").ScaleSlotHandle | undefined} scaleSlot
 * @param {import("@genome-spy/webgpu-renderer").ValueSlotHandle | undefined} valueSlot
 * @param {any} channel
 */
function compileChannelBindings(add, key, scaleSlot, valueSlot, channel) {
    if (scaleSlot && channel.scale) {
        /**
         * @param {string} name
         * @param {() => any} read
         * @param {(value: any) => void} write
         * @param {boolean} [skipUndefined]
         */
        const addScale = (name, read, write, skipUndefined = false) =>
            add(name, read, write, skipUndefined, true);
        if (
            Object.getOwnPropertyDescriptor(channel.scale, "paddingInner")?.get
        ) {
            addScale(
                key + ":padding",
                () => [channel.scale.paddingInner, channel.scale.paddingOuter],
                ([inner, outer]) => scaleSlot.setPadding(inner, outer)
            );
        }
        if (channel.scale.gapEnabled && channel.scale.type === "index") {
            addScale(
                key + ":domain",
                () => [channel.scale.domain, channel.scale.gapDomain],
                ([domain, ranks]) => scaleSlot.setDomain(domain, ranks)
            );
        } else if ("domain" in channel.scale) {
            addScale(
                key + ":domain",
                () => channel.scale.domain,
                (value) => scaleSlot.setDomain(value),
                true
            );
        }
        if ("viewport" in channel.scale) {
            const binding = addScale(
                key + ":viewport",
                () => channel.scale.viewport,
                (viewport) => scaleSlot.setViewport(viewport)
            );
            binding.equals = Object.is;
        }
        if ("range" in channel.scale) {
            addScale(
                key + ":range",
                () => channel.scale.range,
                (value) => scaleSlot.setRange(value),
                true
            );
        }
        if (channel.scale.gapEnabled) {
            addScale(
                key + ":gapPositions",
                () => channel.scale.gapPositions,
                (value) => scaleSlot.setGapPositions(value)
            );
            addScale(
                key + ":gapWidth",
                () => channel.scale.gapWidth,
                (value) => scaleSlot.setGapWidth(value)
            );
        }
    }

    if (valueSlot && "value" in channel) {
        add(
            key + ":value",
            () => channel.value,
            (value) => valueSlot.set(value),
            true,
            isWebGpuScaleDependentValue(channel)
        ).equals = equalUniformValues;
    }
}

/**
 * @param {ResourceBinding[]} bindings
 * @returns {number} Number of retained resource writes.
 */
function updateResourceBindings(bindings) {
    let writes = 0;
    for (const binding of bindings) {
        const value = binding.read();
        if (
            !(binding.skipUndefined && value === undefined) &&
            !binding.equals(binding.value, value)
        ) {
            binding.write(value);
            binding.value = value;
            writes++;
        }
    }
    return writes;
}

/**
 * Synchronizes Core selection values with the retained renderer slots.
 *
 * @param {RetainedMark} retained
 * @param {import("../../marks/mark.js").default} mark
 * @returns {number} Number of retained resource writes.
 */
function updateRetainedSelections(retained, mark) {
    const paramRuntime = mark.unitView?.paramRuntime;
    if (!paramRuntime) {
        return 0;
    }

    let writes = 0;
    for (const [name, slot] of Object.entries(
        retained.handle.selections ?? {}
    )) {
        const categoryBinding = getWebGpuCategorySelectionBinding(mark, name);
        const selection = paramRuntime.findValue(
            categoryBinding?.param ?? name
        );
        if (!selection) {
            continue;
        }

        if (slot.type == "single") {
            const id = selection.uniqueId ?? 0;
            if (retained.selections.get(name) !== id) {
                slot.set(id);
                writes++;
                retained.selections.set(name, id);
            }
        } else if (slot.type == "multi") {
            const encoder =
                categoryBinding &&
                mark.encoders[
                    /** @type {import("../../spec/channel.js").Channel} */ (
                        categoryBinding.input
                    )
                ];
            const indexer =
                encoder &&
                (encoder.categoryIndexer ??
                    /** @type {any} */ (encoder.scale.props).domainIndexer);
            const previous = /** @type {IntegerSetSnapshot | undefined} */ (
                retained.selections.get(name)
            );
            // Record map mutations also publish a new selection wrapper.
            if (previous?.value === selection && previous.indexer === indexer)
                continue;

            const ids = Uint32Array.from(
                categoryBinding
                    ? selection.values.values().map(indexer)
                    : selection.data.keys()
            );

            if (!uint32ArraysEqual(previous?.ids, ids)) {
                slot.set(ids);
                writes++;
            }
            retained.selections.set(name, { value: selection, indexer, ids });
        } else if (slot.type == "interval") {
            const previous =
                /** @type {{intervals: Record<string, number[] | null>} | undefined} */ (
                    retained.selections.get(name)
                );
            if (previous === selection) continue;
            retained.selections.set(name, selection);
            if (
                slot.components.every((component) =>
                    deepEqual(
                        previous?.intervals[component] ?? null,
                        selection.intervals?.[component] ?? null
                    )
                )
            )
                continue;
            slot.set(
                Object.fromEntries(
                    slot.components.map((component) => [
                        component,
                        selection.intervals?.[component] ?? null,
                    ])
                )
            );
            writes++;
        }
    }
    return writes;
}

/**
 * @param {unknown} previous
 * @param {Uint32Array} next
 */
function uint32ArraysEqual(previous, next) {
    if (!(previous instanceof Uint32Array) || previous.length != next.length) {
        return false;
    }
    return previous.every((value, index) => value == next[index]);
}

/**
 * @param {any} config
 * @returns {Record<string, import("@genome-spy/webgpu-renderer").SeriesData>}
 */
function collectSeries(config) {
    if (config.data) {
        const placementIndex = config.placementIndex?.data;
        return placementIndex
            ? { ...config.data, placementIndex }
            : config.data;
    }
    /** @type {Record<string, import("@genome-spy/webgpu-renderer").SeriesData>} */
    const series = {};
    for (const [name, channel] of Object.entries(config.channels)) {
        const channelSeries = getLogicalChannelSeries(channel);
        if (channelSeries !== undefined) {
            series[name] = channelSeries;
        }
    }
    for (const [name, input] of Object.entries(config.inputs ?? {})) {
        series[name] = input.data;
    }
    if (config.placementIndex?.data) {
        series.__placementIndex = config.placementIndex.data;
    }
    return series;
}

/**
 * Narrow scalar formats are part of the renderer handle's shader layout.
 * @param {ReturnType<typeof collectSeries>} previous
 * @param {ReturnType<typeof collectSeries>} next
 */
function narrowSeriesFormatChanged(previous, next) {
    /** @param {import("@genome-spy/webgpu-renderer").SeriesData} data */
    const narrowWidth = (data) =>
        data instanceof Uint8Array || data instanceof Uint16Array
            ? data.BYTES_PER_ELEMENT
            : undefined;
    return Object.entries(next).some(
        ([name, data]) => narrowWidth(previous[name]) !== narrowWidth(data)
    );
}

/** @param {any} channel */
function getChannelSeries(channel) {
    if (!channel) {
        return undefined;
    }
    if (ArrayBuffer.isView(channel.data) || Array.isArray(channel.data)) {
        return channel.data;
    } else if (typeof channel.value == "string") {
        return channel.value;
    } else {
        return undefined;
    }
}

/**
 * Returns the one series belonging to a logical channel. Core encoders allow
 * at most one non-constant branch, so a conditional series replaces the
 * logical channel's fallback series rather than creating a second public
 * series slot.
 *
 * @param {any} channel
 * @returns {import("@genome-spy/webgpu-renderer").SeriesData | undefined}
 */
function getLogicalChannelSeries(channel) {
    const series = getChannelSeries(channel);
    if (series !== undefined) {
        return series;
    }
    for (const condition of channel.conditions ?? []) {
        if (!condition.channel) {
            continue;
        }
        const conditionalSeries = getChannelSeries(condition.channel);
        if (conditionalSeries !== undefined) {
            return conditionalSeries;
        }
    }
    return undefined;
}

/** @typedef {import("../../scales/scaleResolution.js").default} ScaleResolution */
/**
 * @typedef {object} SharedMapping
 * @prop {ScaleResolution} resolution
 * @prop {symbol} layout
 * @prop {SharedScaleHandle} handle
 * @prop {import("@genome-spy/webgpu-renderer").ChannelScale} source
 * @prop {import("@genome-spy/webgpu-renderer").ChannelScale["range"]} range
 * @prop {number} users Number of bound channels.
 * @prop {ReturnType<ScaleResolution["getMappingRef"]>} mapping
 * @prop {MappingConfiguration | undefined} previous
 */

/** @typedef {Map<import("../../spec/channel.js").PositionalChannel, SharedMapping>} SharedMappings */

/**
 * @typedef {RetainedResources & (
 *   {prepared: import("./webGpuMarkAdapter.js").PreparedInputs["key"], handle:import("@genome-spy/webgpu-renderer").PreparedMark<string,Record<never,never>>, series?: undefined} |
 *   {handle:import("@genome-spy/webgpu-renderer").MarkHandle<any, Record<string, any>>, series:Record<string, import("@genome-spy/webgpu-renderer").SeriesData>}
 * )} RetainedMark
 * @typedef {object} RetainedResources
 * @prop {import("@genome-spy/webgpu-renderer").MarkDefinition<any, any>} definition
 * @prop {unknown} programKey
 * @prop {any} config
 * @prop {SharedMappings} sharedMappings
 * @prop {Record<string, {value: any, dynamic?: boolean}>} properties
 * @prop {ResourceBindings} bindings
 * @prop {Map<string, number | import("../../types/selectionTypes.js").IntervalSelection | IntegerSetSnapshot>} selections
 * @prop {number | undefined} resourceExpressionsRevision
 */

/**
 * @typedef {{all: ResourceBinding[], scales: ResourceBinding[]}} ResourceBindings
 */

/**
 * @typedef {object} ResourceBinding
 * @property {string} key
 * @property {() => any} read
 * @property {(value: any) => void} write
 * @property {any} value
 * @property {boolean} skipUndefined
 * @property {(first: any, second: any) => boolean} equals
 */

/**
 * @typedef {object} IntegerSetSnapshot
 * @property {import("../../types/selectionTypes.js").CategoryPointSelection | import("../../types/selectionTypes.js").MultiPointSelection} value
 * @property {((value: import("../../spec/channel.js").Scalar) => number) | undefined} indexer
 * @property {Uint32Array} ids
 */

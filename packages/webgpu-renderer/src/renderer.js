import {
    globalBindings,
    globalUniformByteSize,
    placementBindings,
} from "./utils/bindingLimits.js";
import { gpuLabel, RENDERER_GPU_OWNER } from "./utils/gpuLabel.js";
import { ProgramTemplateCache } from "./marks/programs/internal/programTemplateCache.js";
import { TextureCompositor, TransientTexturePool } from "./renderGroups.js";
import RenderPassState from "./renderPassState.js";
import { createSharedScale } from "./marks/programs/internal/sharedScale.js";

// Index is the number of counterclockwise quarter turns.
const ORIENTATIONS = [
    "identity",
    "rotate-90-ccw",
    "rotate-180",
    "rotate-90-cw",
];
const TRANSPARENT = { r: 0, g: 0, b: 0, a: 0 };

/**
 * Renderer-level error for unsupported environments or invalid operations.
 */
export class RendererError extends Error {}

const profilerKey = Symbol.for("genome-spy.performance-profiler");

/** @returns {{enabled: boolean, addPhase: Function, addCount: Function} | undefined} */
function getProfiler() {
    return /** @type {any} */ (globalThis)[profilerKey];
}

/** @param {string} name @param {number} duration */
function addPhase(name, duration) {
    getProfiler()?.addPhase(name, duration);
}

/** @param {string} name @param {number} [value] */
function addCount(name, value) {
    getProfiler()?.addCount(name, value);
}

/** @returns {number} */
function startPhase() {
    if (!getProfiler()?.enabled) {
        return 0;
    }
    return performance.now();
}

/** @param {string} name @param {number} start */
function finishPhase(name, start) {
    if (start) {
        addPhase(name, performance.now() - start);
    }
}

class PlacementSet {
    /** @type {Renderer} */
    #renderer;
    /** @type {string} */
    #labelOwner;

    #destroyed = false;

    /** @type {GPUBuffer} */
    #buffer;

    /** @type {GPUBindGroup} */
    #bindGroup;

    /** @param {Renderer} renderer @param {number} id @param {import("./index.d.ts").PlacementSetData} data */
    constructor(renderer, id, data) {
        this.#renderer = renderer;
        this.placementSetId = id;
        this.#labelOwner = `${RENDERER_GPU_OWNER} placement set #${id}`;

        /** @internal Normalization reads rectangles to clip placed draws. */
        this._rectangles = validatePlacementData(data);
        this.#buffer = createPlacementBuffer(
            renderer.device,
            this._rectangles,
            this.#labelOwner
        );
        this.#bindGroup = this.#createBindGroup();
    }

    get count() {
        return this._rectangles.length / 4;
    }

    get bindGroup() {
        this.#renderer._assertAlive();
        if (this.#destroyed) {
            throw new RendererError("Placement set has been destroyed.");
        }
        return this.#bindGroup;
    }

    #createBindGroup() {
        return this.#renderer.device.createBindGroup({
            label: gpuLabel(this.#labelOwner, "bind group"),
            layout: this.#renderer._placementBindGroupLayout,
            entries: [{ binding: 0, resource: { buffer: this.#buffer } }],
        });
    }

    /** @param {import("./index.d.ts").PlacementSetData} data */
    replace(data) {
        this.#renderer._assertAlive();
        if (this.#destroyed) {
            throw new RendererError("Placement set has been destroyed.");
        }
        const rectangles = validatePlacementData(data);
        if (rectangles.byteLength > this.#buffer.size) {
            addCount("placementBufferRecreations");
            const oldBuffer = this.#buffer;
            this.#buffer = createPlacementBuffer(
                this.#renderer.device,
                rectangles,
                this.#labelOwner
            );
            this.#bindGroup = this.#createBindGroup();
            oldBuffer.destroy();
        } else if (rectangles.byteLength) {
            addCount("placementBufferReplacements");
            addCount("placementUploadCalls");
            addCount("placementUploadBytes", rectangles.byteLength);
            this.#renderer.device.queue.writeBuffer(
                this.#buffer,
                0,
                /** @type {Float32Array<ArrayBuffer>} */ (rectangles)
            );
        }
        this._rectangles = rectangles;
        this.#renderer._renderFrame = null;
        this.#renderer._pickingFrame = null;
        addCount("retainedNormalFrameInvalidations");
        addCount("retainedPickingFrameInvalidations");
        this.#renderer.markPickingDirty();
    }

    destroy() {
        if (this.#destroyed) {
            return;
        }
        this.#destroyed = true;
        this.#buffer.destroy();
        this.#renderer._placementSets.delete(this.placementSetId);
        this.#renderer._renderFrame = null;
        this.#renderer._pickingFrame = null;
        this.#renderer.markPickingDirty();
    }
}

/** @param {import("./index.d.ts").PlacementSetData} data @returns {Float32Array} */
function validatePlacementData(data) {
    if (!data || !(data.rectangles instanceof Float32Array)) {
        throw new RendererError(
            "Placement data must contain Float32Array rectangles."
        );
    }
    if (data.rectangles.length % 4 !== 0) {
        throw new RendererError(
            "Placement rectangles must contain four values per entry."
        );
    }
    for (let index = 0; index < data.rectangles.length; index += 4) {
        const x = data.rectangles[index];
        const y = data.rectangles[index + 1];
        const width = data.rectangles[index + 2];
        const height = data.rectangles[index + 3];
        if (
            !Number.isFinite(x) ||
            !Number.isFinite(y) ||
            !Number.isFinite(width) ||
            !Number.isFinite(height) ||
            width < 0 ||
            height < 0
        ) {
            throw new RendererError(
                "Placement rectangles must contain finite coordinates and non-negative sizes."
            );
        }
    }
    const profiler = getProfiler();
    if (!profiler?.enabled) {
        return new Float32Array(data.rectangles);
    }
    const start = performance.now();
    const rectangles = new Float32Array(data.rectangles);
    addCount("placementValidationSnapshotBytes", rectangles.byteLength);
    addPhase("placementValidationSnapshot", performance.now() - start);
    return rectangles;
}

/**
 * @param {GPUDevice} device
 * @param {Float32Array} rectangles
 * @param {string} labelOwner
 * @returns {GPUBuffer}
 */
function createPlacementBuffer(device, rectangles, labelOwner) {
    const buffer = device.createBuffer({
        label: gpuLabel(labelOwner, "rectangles"),
        size: Math.max(16, rectangles.byteLength),
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    if (rectangles.byteLength) {
        addCount("placementUploadCalls");
        addCount("placementUploadBytes", rectangles.byteLength);
        device.queue.writeBuffer(
            buffer,
            0,
            /** @type {Float32Array<ArrayBuffer>} */ (rectangles)
        );
    }
    return buffer;
}

/** @param {"x" | "y" | "xy" | undefined} value */
function placementClipMode(value) {
    return value === "x" ? 1 : value === "y" ? 2 : value === "xy" ? 3 : 0;
}

/** @param {number} byteLength */
function createGlobalUniformStaging(byteLength) {
    const buffer = new ArrayBuffer(byteLength);
    return {
        buffer,
        floats: new Float32Array(buffer),
        integers: new Uint32Array(buffer),
    };
}

/**
 * Create a renderer instance and WebGPU device/context for a canvas.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {import("./index.d.ts").RendererOptions} [options]
 * @returns {Promise<Renderer>}
 */
export async function createRenderer(canvas, options = {}) {
    if (!navigator.gpu) {
        throw new RendererError("WebGPU is not supported in this browser.");
    }

    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) {
        throw new RendererError("WebGPU adapter not available.");
    }

    const device = await adapter.requestDevice({
        requiredLimits: {
            maxStorageBufferBindingSize:
                adapter.limits.maxStorageBufferBindingSize,
            maxBufferSize: adapter.limits.maxBufferSize,
        },
    });
    instrumentGpuDevice(device);
    const context = canvas.getContext("webgpu");
    if (!context) {
        throw new RendererError("Could not create a WebGPU context.");
    }

    const format = options.format ?? navigator.gpu.getPreferredCanvasFormat();

    return new Renderer({
        device,
        context,
        format,
        canvas,
        alphaMode: options.alphaMode ?? "premultiplied",
        onInvalidate: options.onInvalidate,
        onDeviceLoss: options.onDeviceLoss,
    });
}

/**
 * Owns the WebGPU device, global uniforms, and mark programs.
 */
export class Renderer {
    /** @type {() => void} */
    #onInvalidate;

    /** @type {(info: GPUDeviceLostInfo) => void} */
    #onDeviceLoss;

    /** @type {"alive" | "lost" | "destroyed"} */
    #state = "alive";

    /** @type {RendererError | null} */
    #deviceLossError = null;

    /** @type {Set<import("./index.d.ts").DetachedTargetHandle>} */
    #detachedTargets = new Set();

    /** @type {TransientTexturePool} */
    #transientTextures;

    /** @type {TextureCompositor} */
    #textureCompositor;

    /** @type {Set<{ destroy: () => void }>} */
    #ownedResources = new Set();

    #nextMarkId = 1;

    #nextPlacementSetId = 1;

    #pickingDirty = true;

    /** @type {GPUTexture | null} */
    #pickTexture = null;

    /** @type {GPUTextureView | null} */
    #pickTextureView = null;

    /** @type {GPUBuffer | null} */
    #pickReadbackBuffer = null;

    /** @type {{ width: number, height: number }} */
    #pickTextureSize = { width: 0, height: 0 };

    /**
     * @type {{ x: number, y: number, resolve: (value: number|null) => void, reject: (reason: unknown) => void }[]}
     */
    #pickQueue = [];

    /** @type {{ x: number, y: number, resolve: (value: number|null) => void, reject: (reason: unknown) => void } | null} */
    #activePick = null;

    /** @type {import("./marks/programs/internal/orderCompaction.js").OrderCompaction[]} */
    #stagedCompactions = [];

    /** @type {number} */
    #globalUniformStride;

    #globalUniformCapacity = 1;

    /** @type {ReturnType<typeof createGlobalUniformStaging>} */
    #globalUniformStaging;

    #localBounds = { x: 0, y: 0, width: 0, height: 0 };

    /** @type {GPUBuffer} */
    #globalUniformBuffer;

    /** @type {GPUBindGroup} */
    #globalBindGroup;

    /**
     * @typedef {import("./index.d.ts").MarkId} MarkId
     * @typedef {import("./index.d.ts").TypedArray} TypedArray
     */

    /**
     * @param {{ device: GPUDevice, context: GPUCanvasContext, format: GPUTextureFormat, canvas: HTMLCanvasElement, alphaMode: GPUCanvasAlphaMode, onInvalidate?: () => void, onDeviceLoss?: (info: GPUDeviceLostInfo) => void }} params
     */
    constructor({
        device,
        context,
        format,
        canvas,
        alphaMode,
        onInvalidate,
        onDeviceLoss,
    }) {
        this.device = device;
        this.context = context;
        this.format = format;
        this.canvas = canvas;
        this.alphaMode = alphaMode;
        this.#onInvalidate = onInvalidate ?? (() => {});
        this.#onDeviceLoss = onDeviceLoss ?? (() => {});

        void device.lost.then((info) => this.#handleDeviceLoss(info));

        context.configure({ device, format, alphaMode });
        // TODO: Use r32uint picking when available on all targets.
        this.pickFormat = /** @type {GPUTextureFormat} */ ("rgba8unorm");

        /**
         * @type {Map<MarkId, RetainedMarkProgram>}
         * @internal Development GPU checks and benchmarks inspect mark programs.
         */
        this._marks = new Map();
        /**
         * @type {Map<number, PlacementSet>}
         * @internal Placement handles remove themselves from this map on destruction.
         */
        this._placementSets = new Map();

        /** @internal Shared immutable programs used by BaseProgram. */
        this._programTemplateCache = new ProgramTemplateCache(addCount);
        this.#transientTextures = new TransientTexturePool(device, format);
        this.#textureCompositor = new TextureCompositor(device, format);

        /**
         * @type {NormalizedDraw[] | null}
         * @internal Placement handles invalidate retained frames when their rectangles change.
         */
        this._renderFrame = null;
        /**
         * @type {NormalizedDraw[] | null}
         * @internal Placement handles invalidate retained frames when their rectangles change.
         */
        this._pickingFrame = null;

        const alignment = device.limits.minUniformBufferOffsetAlignment;
        this.#globalUniformStride =
            Math.ceil(globalUniformByteSize / alignment) * alignment;

        this.#globalUniformStaging = createGlobalUniformStaging(
            this.#globalUniformStride
        );

        // Each occurrence gets viewport-local globals at a dynamic offset.
        this.#globalUniformBuffer = device.createBuffer({
            label: gpuLabel(RENDERER_GPU_OWNER, "global uniforms"),
            size: this.#globalUniformStride,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });

        // Bind group 0 is reserved for global uniforms.
        /** @internal Shader layout shared with mark programs. */
        this._globalBindGroupLayout = device.createBindGroupLayout({
            label: gpuLabel(RENDERER_GPU_OWNER, "global bind group layout"),
            entries: globalBindings,
        });

        this.#globalBindGroup = device.createBindGroup({
            label: gpuLabel(RENDERER_GPU_OWNER, "global bind group"),
            layout: this._globalBindGroupLayout,
            entries: [
                {
                    binding: 0,
                    resource: {
                        buffer: this.#globalUniformBuffer,
                        size: globalUniformByteSize,
                    },
                },
            ],
        });

        /** @internal Shader layout shared with marks and placement handles. */
        this._placementBindGroupLayout = device.createBindGroupLayout({
            label: gpuLabel(RENDERER_GPU_OWNER, "placement bind group layout"),
            entries: placementBindings,
        });

        const dpr = window.devicePixelRatio ?? 1;
        this.updateGlobals({
            width: (canvas.width || 1) / dpr,
            height: (canvas.height || 1) / dpr,
            dpr,
        });
    }

    /**
     * @param {import("./index.d.ts").GlobalUniforms} globals
     * @returns {void}
     */
    updateGlobals(globals) {
        this._assertAlive();
        /**
         * @type {import("./index.d.ts").GlobalUniforms}
         * @internal Used by marks for default scale ranges and text sizing.
         */
        this._globals = validateGlobals(globals);
        this.markPickingDirty();
    }

    /**
     * Creates an independently sized canvas target that shares this renderer's
     * device and retained resources.
     *
     * @param {HTMLCanvasElement} canvas
     * @param {import("./index.d.ts").GlobalUniforms} globals
     * @returns {import("./index.d.ts").DetachedTargetHandle}
     */
    createDetachedTarget(canvas, globals) {
        this._assertAlive();
        const context = canvas.getContext("webgpu");
        if (!context) {
            throw new RendererError(
                "Could not create a detached WebGPU context."
            );
        }
        context.configure({
            device: this.device,
            format: this.format,
            alphaMode: this.alphaMode,
        });
        const targetGlobals = validateGlobals(globals);
        let destroyed = false;
        const assertAlive = () => {
            this._assertAlive();
            if (destroyed) {
                throw new RendererError(
                    "Detached render target has been destroyed."
                );
            }
        };
        /** @type {import("./index.d.ts").DetachedTargetHandle} */
        const target = {
            canvas,
            render: (frame = {}) => {
                assertAlive();
                this.#renderTarget(
                    context,
                    canvas,
                    targetGlobals,
                    frame,
                    false
                );
            },
            onSubmittedWorkDone: async () => {
                assertAlive();
                await this.device.queue.onSubmittedWorkDone();
            },
            destroy: () => {
                if (!destroyed) {
                    destroyed = true;
                    context.unconfigure();
                    this.#detachedTargets.delete(target);
                }
            },
        };
        this.#detachedTargets.add(target);
        return target;
    }

    /**
     * @param {number} drawCount
     * @returns {void}
     */
    #ensureGlobalUniformCapacity(drawCount) {
        if (drawCount <= this.#globalUniformCapacity) {
            return;
        }

        let capacity = this.#globalUniformCapacity;
        while (capacity < drawCount) {
            capacity *= 2;
        }

        const oldBuffer = this.#globalUniformBuffer;
        this.#globalUniformBuffer = this.device.createBuffer({
            label: gpuLabel(RENDERER_GPU_OWNER, "global uniforms"),
            size: capacity * this.#globalUniformStride,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
        this.#globalUniformStaging = createGlobalUniformStaging(
            capacity * this.#globalUniformStride
        );
        this.#globalBindGroup = this.device.createBindGroup({
            label: gpuLabel(RENDERER_GPU_OWNER, "global bind group"),
            layout: this._globalBindGroupLayout,
            entries: [
                {
                    binding: 0,
                    resource: {
                        buffer: this.#globalUniformBuffer,
                        size: globalUniformByteSize,
                    },
                },
            ],
        });
        this.#globalUniformCapacity = capacity;
        oldBuffer.destroy();
    }

    /**
     * @param {NormalizedDraw} draw
     * @param {RenderTarget} target
     * @param {boolean} picking
     * @param {import("./index.d.ts").DrawRect} [compactionScissor] Physical-pixel bounds for a compacted draw.
     */
    #stageDrawGlobals(draw, target, picking, compactionScissor) {
        const { floats, integers } = this.#globalUniformStaging;
        const { width, height, dpr } = this._globals;
        const { viewport, visibleRange, turns } = draw;
        const swap = turns % 2;
        // Express the canvas and active attachment in the draw's axes. This
        // keeps clipping and pixel arithmetic local until the final projection.
        if (turns && compactionScissor) {
            compactionScissor = localRect(
                compactionScissor,
                turns,
                width * dpr,
                height * dpr,
                this.#localBounds
            );
        }
        const offset = (draw.uniformIndex * this.#globalUniformStride) / 4;
        floats[offset] = viewport.width;
        floats[offset + 1] = viewport.height;
        floats[offset + 2] = dpr;
        let { x1, y1, x2, y2, cullX, cullY } = visibleRange;
        if (compactionScissor && draw.compactVisibility === "scissor") {
            // Match the rounded scissor used by the pass, with a device pixel
            // of headroom for the projection and local-coordinate conversion.
            const { x, y, width, height } = compactionScissor;
            x1 = Math.max(cullX ? x1 : -Infinity, (x - 1) / dpr - viewport.x);
            y1 = Math.max(cullY ? y1 : -Infinity, (y - 1) / dpr - viewport.y);
            x2 = Math.min(
                cullX ? x2 : Infinity,
                (x + width + 1) / dpr - viewport.x
            );
            y2 = Math.min(
                cullY ? y2 : Infinity,
                (y + height + 1) / dpr - viewport.y
            );
            cullX = cullY = true;
        }
        floats[offset + 4] = x1;
        floats[offset + 5] = y1;
        floats[offset + 6] = x2;
        floats[offset + 7] = y2;
        floats[offset + 8] = cullX ? 1 : 0;
        floats[offset + 9] = cullY ? 1 : 0;
        integers[offset + 10] = draw.firstInstance;
        integers[offset + 11] = turns;
        floats[offset + 12] = viewport.x;
        floats[offset + 13] = viewport.y;
        floats[offset + 14] = swap ? height : width;
        floats[offset + 15] = swap ? width : height;
        integers[offset + 16] = draw.placement?.index ?? 0;
        integers[offset + 17] = draw.placement?.clipMode ?? 0;
        integers[offset + 18] = draw.placement?.count ?? 0;
        integers[offset + 19] = picking ? 0 : draw.orderPass;
        const attachment = turns
            ? localRect(
                  target,
                  turns,
                  width * dpr,
                  height * dpr,
                  this.#localBounds
              )
            : target;
        floats[offset + 20] = attachment.x / dpr;
        floats[offset + 21] = attachment.y / dpr;
        floats[offset + 22] = attachment.width / dpr;
        floats[offset + 23] = attachment.height / dpr;
    }

    /** @param {number} drawCount */
    #uploadDrawGlobals(drawCount) {
        if (!drawCount) return;

        // Draw encoding stages the uniforms for each attachment. Upload once before submission.
        const phaseStart = startPhase();
        const size = drawCount * this.#globalUniformStride;
        this.device.queue.writeBuffer(
            this.#globalUniformBuffer,
            0,
            this.#globalUniformStaging.buffer,
            0,
            size
        );
        addCount("drawGlobalWrites");
        addCount("drawGlobalBytes", size);
        finishPhase("drawGlobals", phaseStart);
    }

    /**
     * @param {import("./index.d.ts").SeriesMarkDefinition<any,any,any>} definition
     * @param {object} config
     */
    seriesLayout(definition, config) {
        this._assertAlive();
        if (!definition.seriesLayout)
            throw new Error("This mark does not support prepared series.");
        return /** @type {import("./series.js").SeriesLayout<any>} */ (
            definition.seriesLayout(this, config)
        );
    }

    /**
     * @overload
     * @param {import("./index.d.ts").SeriesMarkDefinition<any,any,any>} definition
     * @param {object} config
     * @param {import("./index.d.ts").MarkCreationOptions & {series:import("./series.js").PreparedSeries}} options
     * @returns {import("./index.d.ts").PreparedMark<string,any>}
     */
    /**
     * @template TConfig
     * @template {object} TSeries
     * @template {object} TProperties
     * @overload
     * @param {import("./index.d.ts").MarkDefinition<TConfig, TSeries, TProperties>} definition
     * @param {TConfig} config
     * @param {import("./index.d.ts").MarkCreationOptions} [options]
     * @returns {import("./index.d.ts").MarkHandle<TSeries, TProperties>}
     */
    /**
     * @param {import("./index.d.ts").MarkDefinition<any,any,any>} definition
     * @param {unknown} config
     * @param {import("./index.d.ts").MarkCreationOptions & {series?:import("./series.js").PreparedSeries}} [options]
     */
    createMark(definition, config, options = {}) {
        this._assertAlive();
        const markId = /** @type {MarkId} */ (this.#nextMarkId++);
        const label = options.label ?? `${definition.type} #${markId}`;
        if ("series" in options && !("seriesLayout" in definition))
            throw new Error("This mark does not support prepared series.");
        const mark = definition.createProgram(this, config, {
            label,
            ...("series" in options && { series: options.series }),
        });

        this._marks.set(markId, mark);
        this.markPickingDirty();
        const slotHandles = mark.getSlotHandles();
        return {
            markId,
            batchUpdates: slotHandles.batchUpdates,
            series: slotHandles.series,
            scales: slotHandles.scales,
            values: slotHandles.values,
            properties: slotHandles.properties,
            extraValues: slotHandles.extraValues,
            scalarSlots: slotHandles.scalarSlots,
            selections: slotHandles.selections,
        };
    }

    /** @param {import("./index.d.ts").PlacementSetData} data */
    createPlacementSet(data) {
        this._assertAlive();
        const set = new PlacementSet(this, this.#nextPlacementSetId++, data);
        this._placementSets.set(set.placementSetId, set);
        return set;
    }

    /** @param {import("./index.d.ts").ChannelScale} scale */
    createSharedScale(scale) {
        return createSharedScale(this, scale, (handle) =>
            this.#ownedResources.delete(handle)
        );
    }

    /**
     * @returns {void}
     */
    markPickingDirty() {
        if (this.#state !== "alive") {
            return;
        }
        this.#pickingDirty = true;
    }

    /**
     * Signals that asynchronous resource preparation changed visible output.
     * The host remains responsible for submitting the next frame.
     *
     * @returns {void}
     * @internal Renderer-owned resources and marks share this lifecycle contract.
     */
    _invalidate() {
        if (this.#state !== "alive") {
            return;
        }
        this.markPickingDirty();
        this.#onInvalidate();
    }

    /**
     * Retain a lazily imported device resource until renderer destruction.
     *
     * @template {{ destroy: () => void }} T
     * @param {T} resource
     * @returns {T}
     * @internal Renderer-owned resources and marks share this lifecycle contract.
     */
    _ownResource(resource) {
        this._assertAlive();
        this.#ownedResources.add(resource);
        return resource;
    }

    /**
     * @returns {void}
     */
    #ensurePickTarget() {
        const width = Math.max(1, this.canvas.width);
        const height = Math.max(1, this.canvas.height);
        const needsResize =
            !this.#pickTexture ||
            this.#pickTextureSize.width !== width ||
            this.#pickTextureSize.height !== height;

        if (!needsResize) {
            return;
        }

        this.#pickTexture?.destroy();
        this.#pickTexture = this.device.createTexture({
            label: gpuLabel(RENDERER_GPU_OWNER, "picking texture"),
            size: { width, height },
            format: this.pickFormat,
            usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
        });
        this.#pickTextureView = this.#pickTexture.createView({
            label: gpuLabel(RENDERER_GPU_OWNER, "picking texture view"),
        });
        this.#pickTextureSize = { width, height };
        this.#pickReadbackBuffer?.destroy();
        this.#pickReadbackBuffer = this.device.createBuffer({
            label: gpuLabel(RENDERER_GPU_OWNER, "picking readback"),
            size: 256,
            usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        });
    }

    /**
     * @returns {void}
     */
    #renderPick() {
        addCount("pickingRenders");
        this.#ensurePickTarget();
        const commandEncoder = this.device.createCommandEncoder({
            label: gpuLabel(RENDERER_GPU_OWNER, "picking command encoder"),
        });
        const draws =
            this._pickingFrame ??
            this._renderFrame ??
            this.#normalizeDraws(this._marks.keys());
        this.#ensureGlobalUniformCapacity(draws.length);
        const target = {
            view: this.#pickTextureView,
            ...this.#pickTextureSize,
            x: 0,
            y: 0,
            label: RENDERER_GPU_OWNER,
        };
        try {
            this.#encodeDrawPass(commandEncoder, target, draws, TRANSPARENT, {
                picking: true,
            });
            this.#submitDraws(commandEncoder, draws.length);
        } finally {
            this.#stagedCompactions.length = 0;
        }
        this.#pickingDirty = false;
    }

    /** @param {GPUCommandEncoder} encoder @param {number} count */
    #submitDraws(encoder, count) {
        this.#uploadDrawGlobals(count);
        const start = startPhase();
        this.device.queue.submit([encoder.finish()]);
        // Publish each draw list for reuse once its compute work is queued.
        for (const compaction of this.#stagedCompactions) compaction.commit();
        finishPhase("submission", start);
    }

    /**
     * @param {number} x
     * @param {number} y
     * @returns {Promise<number|null>}
     */
    pick(x, y) {
        this._assertAlive();
        return new Promise((resolve, reject) => {
            this.#pickQueue.push({ x, y, resolve, reject });
            this.#startNextPick();
        });
    }

    /**
     * Start the next queued pick when no GPU readback is in flight.
     *
     * @returns {void}
     */
    #startNextPick() {
        if (this.#activePick || !this.#pickQueue.length) {
            return;
        }

        const request = this.#pickQueue.shift();
        this.#activePick = request;
        const operation = Promise.resolve().then(() => {
            this._assertAlive();
            return this.#pickSingle(request.x, request.y);
        });
        operation.then(
            (value) => this.#finishPick(request, value, false),
            (reason) => this.#finishPick(request, reason, true)
        );
    }

    /**
     * Complete one readback and service the next pending request.
     *
     * @param {{ resolve: (value: number|null) => void, reject: (reason: unknown) => void }} request
     * @param {unknown} result
     * @param {boolean} rejected
     * @returns {void}
     */
    #finishPick(request, result, rejected) {
        if (this.#activePick !== request) {
            return;
        }
        this.#activePick = null;
        if (rejected) {
            request.reject(result);
        } else {
            request.resolve(/** @type {number | null} */ (result));
        }
        if (this.#state === "alive") {
            this.#startNextPick();
        }
    }

    /**
     * Transition once to the terminal lost state and settle pending work.
     *
     * @param {GPUDeviceLostInfo} info
     * @returns {void}
     */
    #handleDeviceLoss(info) {
        if (this.#state !== "alive") {
            return;
        }
        const detail = info.message ? `: ${info.message}` : "";
        const error = new RendererError(
            `WebGPU device was lost (${info.reason})${detail}`
        );
        this.#state = "lost";
        this.#deviceLossError = error;
        const active = this.#activePick;
        this.#activePick = null;
        active?.reject(error);
        for (const request of this.#pickQueue) {
            request.reject(error);
        }
        this.#pickQueue.length = 0;
        this.#onInvalidate = () => {};
        this.#onDeviceLoss(info);
    }

    /**
     * Performs one serialized pick readback.
     *
     * @param {number} x
     * @param {number} y
     * @returns {Promise<number|null>}
     */
    async #pickSingle(x, y) {
        if (!this._marks.size) {
            return null;
        }
        this.#ensurePickTarget();
        if (this.#pickingDirty) {
            this.#renderPick();
        }

        const dpr = this._globals.dpr;
        const px = Math.floor(x * dpr);
        const py = Math.floor(y * dpr);
        if (
            px < 0 ||
            py < 0 ||
            px >= this.#pickTextureSize.width ||
            py >= this.#pickTextureSize.height
        ) {
            return null;
        }

        const commandEncoder = this.device.createCommandEncoder({
            label: gpuLabel(
                RENDERER_GPU_OWNER,
                "pick readback command encoder"
            ),
        });
        commandEncoder.copyTextureToBuffer(
            {
                texture: this.#pickTexture,
                origin: { x: px, y: py },
            },
            {
                buffer: this.#pickReadbackBuffer,
                bytesPerRow: 256,
            },
            { width: 1, height: 1, depthOrArrayLayers: 1 }
        );
        this.device.queue.submit([commandEncoder.finish()]);

        await this.#pickReadbackBuffer.mapAsync(GPUMapMode.READ, 0, 4);
        const data = new Uint8Array(
            this.#pickReadbackBuffer.getMappedRange(0, 4)
        );
        const id = data[0] | (data[1] << 8) | (data[2] << 16) | (data[3] << 24);
        this.#pickReadbackBuffer.unmap();
        if (id === 0) {
            return null;
        }
        return (id - 1) >>> 0;
    }

    /**
     * Log the GPU resources reserved by a mark to the console.
     *
     * @param {MarkId} markId
     * @param {string} [label]
     * @returns {void}
     */
    debugResources(markId, label) {
        this._assertAlive();
        const mark = this._marks.get(markId);
        if (!mark) {
            throw new RendererError(`No such mark: ${markId}`);
        }
        mark.debugResources(label);
    }

    /**
     * @param {import("./index.d.ts").RenderFrame} [frame]
     * @returns {void}
     */
    render(frame = {}) {
        this._assertAlive();
        this.#renderTarget(
            this.context,
            this.canvas,
            this._globals,
            frame,
            true
        );
    }

    /**
     * @param {GPUCanvasContext} context
     * @param {HTMLCanvasElement} canvas
     * @param {import("./index.d.ts").GlobalUniforms} globals
     * @param {import("./index.d.ts").RenderFrame} frame
     * @param {boolean} rememberFrame
     */
    #renderTarget(context, canvas, globals, frame, rememberFrame) {
        const previousGlobals =
            /** @type {import("./index.d.ts").GlobalUniforms} */ (
                this._globals
            );
        this._globals = globals;
        try {
            this.#renderTargetFrame(context, canvas, frame, rememberFrame);
        } finally {
            this._globals = previousGlobals;
        }
    }

    /**
     * @param {GPUCanvasContext} context
     * @param {HTMLCanvasElement} canvas
     * @param {import("./index.d.ts").RenderFrame} frame
     * @param {boolean} rememberFrame
     */
    #renderTargetFrame(context, canvas, frame, rememberFrame) {
        const { items, draws, groupCount, hasPointCompactions } =
            this.#normalizeRenderItems(
                frame.items ?? frame.draws ?? this._marks.keys()
            );
        addCount("renderDraws", draws.length);
        addCount("renderGroups", groupCount);
        this.#ensureGlobalUniformCapacity(draws.length);
        this.#textureCompositor.prepare(draws.length + groupCount + 1);
        const commandEncoder = this.device.createCommandEncoder({
            label: gpuLabel(RENDERER_GPU_OWNER, "main command encoder"),
        });
        const view = context.getCurrentTexture().createView({
            label: gpuLabel(RENDERER_GPU_OWNER, "canvas texture view"),
        });

        this.#transientTextures.beginFrame();
        try {
            const encodingStart = startPhase();
            this.#encodeRenderItems(
                commandEncoder,
                {
                    view,
                    width: canvas.width,
                    height: canvas.height,
                    x: 0,
                    y: 0,
                    label: RENDERER_GPU_OWNER,
                },
                items,
                1,
                frame.clearColor ?? { r: 1, g: 1, b: 1, a: 1 },
                // Keep the original pass schedule on frames that can encode
                // point compute work. Merging regressed those frames on Metal.
                !hasPointCompactions
            );
            this.#textureCompositor.flush();
            finishPhase("commandEncoding", encodingStart);
            this.#submitDraws(commandEncoder, draws.length);
        } finally {
            this.#stagedCompactions.length = 0;
            this.#transientTextures.endFrame();
        }
        if (rememberFrame) {
            this._renderFrame = draws;
            this.#pickingDirty = true;
        }
    }

    /**
     * Replace the ordered draw list used by the on-demand pick pass.
     *
     * @param {import("./index.d.ts").RenderFrame} [frame]
     * @returns {void}
     */
    renderPicking(frame = {}) {
        this._assertAlive();
        this._pickingFrame = frame.draws
            ? this.#normalizeDraws(frame.draws)
            : (this._pickingFrame ??
              this._renderFrame ??
              this.#normalizeDraws(this._marks.keys()));
        this.#pickingDirty = true;
    }

    /**
     * @param {Iterable<import("./index.d.ts").DrawCommand | MarkId>} draws
     * @returns {NormalizedDraw[]}
     */
    #normalizeDraws(draws) {
        const phaseStart = startPhase();
        const canvas = {
            x: 0,
            y: 0,
            width: this._globals.width,
            height: this._globals.height,
        };
        /** @type {NormalizedDraw[]} */
        const normalized = [];
        for (const draw of draws) {
            const normalizedDraw = this.#normalizeDraw(
                draw,
                canvas,
                normalized.length
            );
            if (normalizedDraw) {
                normalized.push(normalizedDraw);
            }
        }
        addCount("normalizedDraws", normalized.length);
        finishPhase("drawNormalization", phaseStart);
        return normalized;
    }

    /**
     * @param {import("./index.d.ts").DrawCommand | MarkId} draw
     * @param {import("./index.d.ts").DrawRect} canvas
     * @param {number} uniformIndex
     * @returns {NormalizedDraw | undefined}
     */
    #normalizeDraw(draw, canvas, uniformIndex) {
        const command =
            typeof draw == "number" ? { mark: { markId: draw } } : draw;
        const markId = command.mark.markId;
        const mark = this._marks.get(markId);
        if (!mark) {
            throw new RendererError(`No such mark: ${markId}`);
        }

        const { orientation = "identity" } = command;
        const turns = ORIENTATIONS.indexOf(orientation);
        if (turns < 0) {
            throw new RendererError("Unknown draw orientation: " + orientation);
        }
        const viewport = { ...(command.viewport ?? canvas) };
        assertRect("viewport", viewport, true);

        let scissor = intersectRects(command.scissor ?? canvas, canvas);
        const firstInstance = command.firstInstance ?? 0;
        assertNonNegativeInteger("firstInstance", firstInstance);
        const instanceCount =
            command.instanceCount ?? mark.drawCount - firstInstance;
        assertNonNegativeInteger("instanceCount", instanceCount);
        if (firstInstance + instanceCount > mark.drawCount) {
            throw new RendererError(
                `Instance range exceeds mark count: ${mark.drawCount}.`
            );
        }
        const resolvedRange = mark.resolveDrawRange(
            firstInstance,
            instanceCount
        );

        const placementConfig = mark._placementIndex;
        let placement;
        if (placementConfig) {
            if (!command.placement) {
                throw new RendererError(
                    "Placement-enabled marks require a placement binding."
                );
            }
            const set = this._placementSets.get(
                command.placement.set.placementSetId
            );
            if (!set) {
                throw new RendererError(
                    `No such placement set: ${command.placement.set.placementSetId}`
                );
            }
            const index = command.placement.index;
            if (
                "source" in placementConfig &&
                placementConfig.source === "draw"
            ) {
                if (!Number.isInteger(index) || index < 0) {
                    throw new RendererError(
                        "Draw placement marks require a non-negative index."
                    );
                }
                if (index >= set.count) {
                    throw new RendererError(
                        `Placement index ${index} exceeds set count ${set.count}.`
                    );
                }
            } else if (index !== undefined) {
                throw new RendererError(
                    "Per-instance placement marks forbid a draw-level index."
                );
            }
            placement = {
                bindGroup: set.bindGroup,
                count: set.count,
                index,
                clipToPlacement: command.placement.clipToPlacement,
                clipMode: placementClipMode(command.placement.clipToPlacement),
            };
            if (index !== undefined && placement.clipToPlacement) {
                const base = index * 4;
                const rectangles = set._rectangles;
                // Placement rectangles and clip axes are local to the draw.
                // Convert to normalized canvas axes before intersecting scissors.
                const bounds = this.#localBounds;
                bounds.x = rectangles[base];
                bounds.y = rectangles[base + 1];
                bounds.width = rectangles[base + 2];
                bounds.height = rectangles[base + 3];
                if (turns) localRect(bounds, 4 - turns, 1, 1);
                const clip = placement.clipToPlacement;
                const clipX = clip.includes(turns % 2 ? "y" : "x");
                const clipY = clip.includes(turns % 2 ? "x" : "y");
                scissor = intersectRects(scissor, {
                    x: clipX
                        ? viewport.x + bounds.x * viewport.width
                        : canvas.x,
                    y: clipY
                        ? viewport.y + bounds.y * viewport.height
                        : canvas.y,
                    width: clipX ? bounds.width * viewport.width : canvas.width,
                    height: clipY
                        ? bounds.height * viewport.height
                        : canvas.height,
                });
            }
        } else if (command.placement) {
            throw new RendererError(
                "Placement bindings require a placement-enabled mark."
            );
        }

        if (scissor.width <= 0 || scissor.height <= 0) {
            return undefined;
        }
        if (turns) localRect(viewport, turns, canvas.width, canvas.height);
        return {
            type: /** @type {"draw"} */ ("draw"),
            requiredSampleCount: mark.antialiasing === "multisample" ? 4 : 1,
            uniformIndex,
            markId,
            turns,
            viewport,
            scissor,
            visibleRange: normalizeVisibleRange(command.visibleRange, canvas),
            firstInstance: resolvedRange.firstInstance,
            instanceCount: resolvedRange.instanceCount,
            compactVisibility: command.compactVisibility ?? false,
            // Low bits select the partition; bit 2 identifies the second visual pass.
            orderPass: 0,
            placement,
        };
    }

    /**
     * @param {Iterable<import("./index.d.ts").RenderItem | MarkId>} items
     * @returns {{items: NormalizedRenderItem[], draws: NormalizedDraw[], groupCount: number, hasPointCompactions: boolean}}
     */
    #normalizeRenderItems(items) {
        const phaseStart = startPhase();
        // TODO: If normalization becomes costly, retain semantic topology with
        // slots for live opacity and bounds. Physical layerization must still
        // run when opacity changes between zero, one, and fractional values.
        const canvas = {
            x: 0,
            y: 0,
            width: this._globals.width,
            height: this._globals.height,
        };
        /** @type {NormalizedDraw[]} */
        const draws = [];
        let groupCount = 0;

        /**
         * @param {Iterable<import("./index.d.ts").RenderItem | MarkId>} source
         * @param {string} label
         * @returns {NormalizedRenderItem[]}
         */
        const normalize = (source, label) => {
            /** @type {NormalizedRenderItem[]} */
            const normalized = [];
            for (const item of source) {
                if (isRenderScope(item)) {
                    const opacity = Math.min(1, Math.max(0, item.opacity ?? 1));
                    if (Number.isNaN(opacity)) {
                        throw new RendererError(
                            "Render scope opacity must be a number."
                        );
                    }
                    assertRect("render scope bounds", item.bounds, true);
                    if (
                        opacity === 0 ||
                        item.bounds.width === 0 ||
                        item.bounds.height === 0
                    ) {
                        continue;
                    }
                    const scopeLabel = item.label ?? label;
                    const children = normalize(item.items, scopeLabel);
                    if (!children.length) {
                        continue;
                    }
                    normalized.push({
                        type: "group",
                        bounds: item.bounds,
                        opacity,
                        sampleCount: children.every(requiresMultisampling)
                            ? 4
                            : 1,
                        label: scopeLabel,
                        items: children,
                    });
                } else {
                    const draw = this.#normalizeDraw(
                        item,
                        canvas,
                        draws.length
                    );
                    if (draw) {
                        const mark = this._marks.get(draw.markId);
                        const order = mark._order;
                        draws.push(draw);
                        normalized.push(draw);
                        if (order && mark._orderActive) {
                            const matchingFirst = order.matching === "first";
                            const firstPass = matchingFirst ? 1 : 2;
                            const secondPass = (matchingFirst ? 2 : 1) | 4;
                            draw.orderPass = firstPass;
                            const secondDraw = {
                                ...draw,
                                uniformIndex: draws.length,
                                orderPass: secondPass,
                            };
                            draws.push(secondDraw);
                            normalized.push(secondDraw);
                        }
                    }
                }
            }
            return normalized;
        };

        /**
         * @param {NormalizedRenderItem[]} source
         * @param {1 | 4} targetSampleCount
         * @param {import("./index.d.ts").DrawRect} activeBounds
         * @param {string} label
         * @returns {NormalizedRenderItem[]}
         */
        const layerize = (source, targetSampleCount, activeBounds, label) => {
            /** @type {NormalizedRenderItem[]} */
            const normalized = [];
            /** @type {NormalizedDraw[]} */
            let coverageRun = [];
            /** @type {import("./index.d.ts").DrawRect | undefined} */
            let coverageBounds;

            const flushCoverageRun = () => {
                if (!coverageRun.length) {
                    return;
                }
                groupCount++;
                normalized.push({
                    type: "group",
                    bounds: /** @type {import("./index.d.ts").DrawRect} */ (
                        coverageBounds
                    ),
                    opacity: 1,
                    sampleCount: 4,
                    label,
                    items: coverageRun,
                });
                coverageRun = [];
                coverageBounds = undefined;
            };

            for (const item of source) {
                if (item.type === "group") {
                    flushCoverageRun();
                    const bounds = intersectRects(item.bounds, activeBounds);
                    if (!bounds.width || !bounds.height) {
                        continue;
                    }
                    const children = layerize(
                        item.items,
                        item.sampleCount,
                        bounds,
                        item.label
                    );
                    if (!children.length) {
                        continue;
                    }
                    if (
                        item.opacity === 1 &&
                        item.sampleCount === targetSampleCount
                    ) {
                        normalized.push(...children);
                    } else {
                        groupCount++;
                        item.bounds = bounds;
                        item.items = children;
                        normalized.push(item);
                    }
                } else {
                    if (
                        targetSampleCount === 1 &&
                        item.requiredSampleCount === 4
                    ) {
                        const bounds = intersectRects(
                            item.scissor,
                            activeBounds
                        );
                        if (!bounds.width || !bounds.height) {
                            continue;
                        }
                        coverageRun.push(item);
                        if (coverageBounds) {
                            expandRect(coverageBounds, bounds);
                        } else {
                            coverageBounds = bounds;
                        }
                    } else {
                        flushCoverageRun();
                        normalized.push(item);
                    }
                }
            }
            flushCoverageRun();
            return normalized;
        };

        const normalized = normalize(items, RENDERER_GPU_OWNER);
        const compactions = this.#findPointCompactions(draws, false);
        const hasPointCompactions = !!compactions?.size;
        if (hasPointCompactions) {
            for (const draw of draws) {
                if (compactions.has(draw.markId)) draw.compacted = true;
            }
        }
        const normalizedItems = layerize(
            normalized,
            1,
            canvas,
            RENDERER_GPU_OWNER
        );
        addCount("normalizedDraws", draws.length);
        finishPhase("drawNormalization", phaseStart);
        return {
            items: normalizedItems,
            draws,
            groupCount,
            hasPointCompactions,
        };
    }

    /** @param {NormalizedDraw[]} draws @param {boolean} picking */
    #findPointCompactions(draws, picking) {
        /** @type {Map<MarkId, NormalizedDraw> | undefined} */
        let candidates;
        for (const draw of draws) {
            if (
                draw.orderPass & 4 ||
                (!draw.compactVisibility && (picking || !draw.orderPass))
            )
                continue;
            if (draw.requiredSampleCount !== 1) continue;
            const mark = this._marks.get(draw.markId);
            // Keep automatic order compaction on full draws. An explicit
            // visibility hint lets a partial draw use the same scan.
            if (
                mark &&
                (draw.compactVisibility ||
                    (draw.firstInstance === 0 &&
                        draw.instanceCount === mark.drawCount)) &&
                mark._orderCompaction?.supportsCount(draw.instanceCount)
            ) {
                candidates ??= new Map();
                candidates.set(draw.markId, draw);
            }
        }
        if (!candidates) return;
        // A mark owns one list. Count every occurrence, even direct partial
        // draws, and ignore the second pass of conditional paint ordering.
        for (const draw of draws) {
            const candidate = candidates.get(draw.markId);
            if (candidate && candidate !== draw && !(draw.orderPass & 4)) {
                candidates.delete(draw.markId);
            }
        }
        return candidates;
    }

    /**
     * Encodes ordered items into a single-sampled accumulation target.
     *
     * @param {GPUCommandEncoder} commandEncoder
     * @param {RenderTarget} target
     * @param {NormalizedRenderItem[]} items
     * @param {1 | 4} sampleCount
     * @param {GPUColor} clearValue
     * @param {boolean} mergeComposites
     */
    #encodeRenderItems(
        commandEncoder,
        target,
        items,
        sampleCount,
        clearValue,
        mergeComposites
    ) {
        let initialized = false;
        /** @type {NormalizedDraw[]} */
        let pending = [];
        /** @type {PendingComposite | undefined} */
        let composite;

        const flush = () => {
            if (!pending.length && !composite) {
                return;
            }
            if (sampleCount === 1) {
                this.#encodeDrawPass(
                    commandEncoder,
                    target,
                    pending,
                    initialized ? undefined : clearValue,
                    { composite }
                );
                if (composite) {
                    this.#transientTextures.release(composite.source.texture);
                    composite = undefined;
                }
            } else if (!initialized) {
                this.#encodeMultisampleDrawPass(
                    commandEncoder,
                    target,
                    pending
                );
            } else {
                const texture = this.#transientTextures.acquire(
                    target.width,
                    target.height,
                    1
                );
                const chunk = { texture, ...target, view: texture.view };
                this.#encodeMultisampleDrawPass(commandEncoder, chunk, pending);
                this.#encodeDrawPass(commandEncoder, target, [], undefined, {
                    composite: { source: chunk, opacity: 1 },
                });
                this.#transientTextures.release(chunk.texture);
            }
            initialized = true;
            pending = [];
        };

        for (const item of items) {
            if (item.type === "group") {
                flush();
                const group = this.#renderGroup(
                    commandEncoder,
                    target,
                    item,
                    mergeComposites
                );
                if (group) {
                    const layer = { source: group, opacity: item.opacity };
                    if (sampleCount === 1 && mergeComposites) {
                        // The source is ready. Keep it until the following
                        // draws can share the parent attachment.
                        composite = layer;
                    } else {
                        this.#encodeDrawPass(
                            commandEncoder,
                            target,
                            [],
                            initialized ? undefined : clearValue,
                            { composite: layer }
                        );
                        this.#transientTextures.release(group.texture);
                        initialized = true;
                    }
                }
            } else {
                pending.push(item);
            }
        }
        flush();

        if (!initialized) {
            this.#encodeDrawPass(commandEncoder, target, [], clearValue);
        }
    }

    /**
     * @param {GPUCommandEncoder} commandEncoder
     * @param {RenderTarget} parent
     * @param {NormalizedRenderGroup} group
     * @param {boolean} mergeComposites
     * @returns {RenderedGroup | undefined}
     */
    #renderGroup(commandEncoder, parent, group, mergeComposites) {
        const dpr = this._globals.dpr;
        const clippedBounds = intersectRects(group.bounds, {
            x: parent.x / dpr,
            y: parent.y / dpr,
            width: parent.width / dpr,
            height: parent.height / dpr,
        });
        if (!clippedBounds.width || !clippedBounds.height) {
            return undefined;
        }
        const bounds = toPhysicalScissor(clippedBounds, dpr, parent);
        const texture = this.#transientTextures.acquire(
            bounds.width,
            bounds.height,
            1
        );
        const target = {
            view: texture.view,
            ...bounds,
            label: group.label,
        };
        this.#encodeRenderItems(
            commandEncoder,
            target,
            group.items,
            group.sampleCount,
            TRANSPARENT,
            mergeComposites
        );
        return { texture, ...target };
    }

    /**
     * @param {GPUCommandEncoder} commandEncoder
     * @param {RenderTarget} target
     * @param {NormalizedDraw[]} draws
     */
    #encodeMultisampleDrawPass(commandEncoder, target, draws) {
        const multisampled = this.#transientTextures.acquire(
            target.width,
            target.height,
            4
        );
        const pass = commandEncoder.beginRenderPass({
            label: gpuLabel(target.label, "multisample group pass"),
            colorAttachments: [
                {
                    view: multisampled.view,
                    resolveTarget: target.view,
                    clearValue: TRANSPARENT,
                    loadOp: "clear",
                    storeOp: "discard",
                },
            ],
        });
        this.#encodeDraws(pass, draws, false, target, 4);
        pass.end();
        this.#transientTextures.release(multisampled);
    }

    /**
     * @param {GPUCommandEncoder} commandEncoder
     * @param {RenderTarget} target
     * @param {NormalizedDraw[]} draws
     * @param {GPUColor} [clearValue]
     * @param {{picking?: boolean, composite?: PendingComposite}} [options]
     */
    #encodeDrawPass(
        commandEncoder,
        target,
        draws,
        clearValue,
        { picking = false, composite } = {}
    ) {
        // Picking builds a list in source order. Visual passes already have
        // their candidates from frame normalization, including ordered draws.
        const pickCompactions = picking
            ? this.#findPointCompactions(draws, true)
            : undefined;
        const candidates = picking ? pickCompactions?.values() : draws;
        if (candidates)
            this.#encodePointCompactions(
                commandEncoder,
                target,
                candidates,
                picking
            );

        const label =
            composite && !draws.length
                ? gpuLabel(composite.source.label, "group composite pass")
                : gpuLabel(
                      target.label,
                      picking ? "picking render pass" : "main render pass"
                  );
        const pass = commandEncoder.beginRenderPass({
            label,
            colorAttachments: [
                {
                    view: target.view,
                    ...(clearValue ? { clearValue } : {}),
                    loadOp: clearValue ? "clear" : "load",
                    storeOp: "store",
                },
            ],
        });
        if (composite) {
            this.#encodeComposite(
                pass,
                target,
                composite.source,
                composite.opacity
            );
        }
        if (draws.length) {
            this.#encodeDraws(pass, draws, picking, target, 1, pickCompactions);
        }
        pass.end();
    }

    /**
     * @param {GPUCommandEncoder} commandEncoder
     * @param {RenderTarget} target
     * @param {Iterable<NormalizedDraw>} draws
     * @param {boolean} picking Draws are already filtered to compaction candidates for picking.
     */
    #encodePointCompactions(commandEncoder, target, draws, picking) {
        /** @type {GPUComputePassEncoder | undefined} */
        let compute;
        for (const draw of draws) {
            if (!picking && (!draw.compacted || draw.orderPass & 4)) continue;
            const scissor = toPhysicalScissor(
                draw.scissor,
                this._globals.dpr,
                target
            );
            if (scissor.width <= 0 || scissor.height <= 0) continue;
            const mark = this._marks.get(draw.markId);
            const compaction = mark._orderCompaction;
            this.#stageDrawGlobals(draw, target, picking, scissor);
            const offset = draw.uniformIndex * this.#globalUniformStride;
            const words = this.#globalUniformStaging.integers;
            if (!compaction.needsEncode(draw.instanceCount, words, offset))
                continue;
            compute ??= commandEncoder.beginComputePass({
                label: gpuLabel(RENDERER_GPU_OWNER, "point order compaction"),
            });
            compaction.encode(
                compute,
                this.#globalBindGroup,
                offset,
                draw.instanceCount,
                mark.drawCount,
                words
            );
            this.#stagedCompactions.push(compaction);
        }
        compute?.end();
    }

    /**
     * @param {GPURenderPassEncoder} pass
     * @param {RenderTarget} target
     * @param {RenderedGroup} source
     * @param {number} opacity
     */
    #encodeComposite(pass, target, source, opacity) {
        const x = source.x - target.x;
        const y = source.y - target.y;
        pass.setViewport(x, y, source.width, source.height, 0, 1);
        pass.setScissorRect(x, y, source.width, source.height);
        pass.setPipeline(this.#textureCompositor.pipeline);
        this.#textureCompositor.bind(pass, source.texture, opacity);
        pass.draw(6);
    }

    /**
     * @param {GPURenderPassEncoder} pass
     * @param {NormalizedDraw[]} draws
     * @param {boolean} picking
     * @param {RenderTarget} target
     * @param {1 | 4} sampleCount
     * @param {Map<MarkId, NormalizedDraw>} [pickCompactions]
     * @returns {void}
     */
    #encodeDraws(pass, draws, picking, target, sampleCount, pickCompactions) {
        const dpr = this._globals.dpr;
        const state = new RenderPassState(pass);
        pass.setViewport(0, 0, target.width, target.height, 0, 1);
        for (const draw of draws) {
            const compact = picking
                ? pickCompactions?.has(draw.markId)
                : sampleCount === 1 && draw.compacted;
            if (
                draw.instanceCount === 0 ||
                ((picking || compact) && draw.orderPass & 4)
            ) {
                continue;
            }
            const mark = this._marks.get(draw.markId);
            if (!mark) {
                continue;
            }

            const scissor = toPhysicalScissor(draw.scissor, dpr, target);
            const { x, y, width, height } = scissor;
            if (width <= 0 || height <= 0) {
                continue;
            }
            state.setScissorRect(x - target.x, y - target.y, width, height);
            this.#stageDrawGlobals(
                draw,
                target,
                picking,
                compact ? scissor : undefined
            );
            state.setBindGroup(0, this.#globalBindGroup, [
                draw.uniformIndex * this.#globalUniformStride,
            ]);
            if (compact) {
                mark._orderCompaction.draw(state, pass, picking);
                continue;
            }
            /** @type {import("./index.d.ts").ProgramDrawOptions} */
            const options = {
                firstInstance: draw.firstInstance,
                instanceCount: draw.instanceCount,
                sampleCount,
            };
            if (draw.placement) {
                options.placement = draw.placement;
            }
            if (picking) {
                mark.preparePick(state, options);
            } else {
                mark.prepareDraw(state, options);
            }
            if (draw.placement) {
                state.setBindGroup(2, draw.placement.bindGroup);
            }
            mark.draw(pass, options);
        }
    }

    /**
     * @param {MarkId} markId
     * @returns {void}
     */
    destroyMark(markId) {
        if (this.#state === "destroyed") {
            return;
        }
        const mark = this._marks.get(markId);
        if (mark) {
            mark.destroy();
            this._marks.delete(markId);
            this.markPickingDirty();
        }
    }

    /**
     * Destroys all renderer-owned GPU resources. Safe to call repeatedly.
     *
     * @returns {void}
     */
    destroy() {
        if (this.#state === "destroyed") {
            return;
        }
        this.#state = "destroyed";
        for (const mark of this._marks.values()) {
            mark.destroy();
        }
        this._marks.clear();
        for (const set of this._placementSets.values()) {
            set.destroy();
        }
        this._placementSets.clear();
        for (const target of this.#detachedTargets) {
            target.destroy();
        }
        for (const resource of this.#ownedResources) {
            resource.destroy();
        }
        this.#ownedResources.clear();
        this._renderFrame = null;
        this.#globalUniformBuffer.destroy();
        this.#transientTextures.destroy();
        this.#textureCompositor.destroy();
        this.#pickTexture?.destroy();
        this.#pickTexture = null;
        this.#pickTextureView = null;
        this.#pickReadbackBuffer?.destroy();
        this.#pickReadbackBuffer = null;
        for (const request of this.#pickQueue) {
            request.resolve(null);
        }
        this.#pickQueue.length = 0;
        const active = this.#activePick;
        this.#activePick = null;
        active?.resolve(null);
        this.#onInvalidate = () => {};
        this.context.unconfigure();
        this.device.destroy();
    }

    /**
     * @returns {void}
     * @internal Renderer-owned resources and marks share this lifecycle contract.
     */
    _assertAlive() {
        if (this.#state === "lost") {
            throw this.#deviceLossError;
        }
        if (this.#state === "destroyed") {
            throw new RendererError("Renderer has been destroyed.");
        }
    }
}

/**
 * @param {import("./index.d.ts").GlobalUniforms} globals
 * @returns {import("./index.d.ts").GlobalUniforms}
 */
function validateGlobals(globals) {
    const { width, height, dpr } = globals;
    assertPositiveFinite("width", width);
    assertPositiveFinite("height", height);
    assertPositiveFinite("dpr", dpr);
    return { width, height, dpr };
}

/**
 * Adds counters to the browser WebGPU objects only while the private
 * benchmark profiler is active. Assignment is best effort because some
 * implementations expose native methods as non-writable properties.
 *
 * @param {GPUDevice} device
 */
function instrumentGpuDevice(device) {
    if (!getProfiler()?.enabled) {
        return;
    }

    const queue = device.queue;
    wrapMethod(queue, "writeBuffer", (args) => {
        const data = /** @type {{byteLength?: number} | undefined} */ (args[2]);
        const dataOffset = typeof args[3] === "number" ? args[3] : 0;
        const requestedSize = args[4];
        const byteLength =
            typeof requestedSize === "number"
                ? requestedSize
                : Math.max(0, (data?.byteLength ?? 0) - dataOffset);
        addCount("writeBufferCalls");
        addCount("writeBufferBytes", byteLength);
    });
    wrapMethod(queue, "submit", () => addCount("queueSubmissions"));

    wrapMethod(device, "createBuffer", () => addCount("gpuBuffersCreated"));
    wrapMethod(device, "createTexture", () => addCount("gpuTexturesCreated"));
    wrapMethod(device, "createShaderModule", () =>
        addCount("shaderModulesCreated")
    );
    wrapMethod(device, "createBindGroup", () => addCount("bindGroupsCreated"));
    wrapMethod(device, "createRenderPipeline", () =>
        addCount("pipelinesCreated")
    );
    wrapMethod(device, "createCommandEncoder", () =>
        addCount("commandEncodersCreated")
    );
}

/**
 * @param {object} target
 * @param {string} name
 * @param {(args: unknown[]) => void} before
 */
function wrapMethod(target, name, before) {
    const object = /** @type {Record<string, any>} */ (target);
    const original = /** @type {(...args: any[]) => any} */ (object[name]);
    if (typeof original !== "function") {
        return;
    }
    try {
        /** @param {any[]} args */
        object[name] = function (...args) {
            before(args);
            return original.apply(this, args);
        };
    } catch {
        // Native GPU objects may reject method replacement. Core counters
        // remain available, while unsupported device counters are omitted.
    }
}

/**
 * @typedef {{
 *   type: "draw",
 *   requiredSampleCount: 1 | 4,
 *   markId: import("./index.d.ts").MarkId,
 *   turns: number,
 *   viewport: import("./index.d.ts").DrawRect,
 *   scissor: import("./index.d.ts").DrawRect,
 *   visibleRange: import("./index.d.ts").DrawVisibleRange,
 *   uniformIndex: number,
 *   firstInstance: number,
 *   instanceCount: number,
 *   compactVisibility: boolean | "scissor",
 *   orderPass: number,
 *   compacted?: boolean,
 *   placement?: { bindGroup: GPUBindGroup, count: number, index?: number, clipToPlacement?: "x"|"y"|"xy", clipMode?: number },
 * }} NormalizedDraw
 */

/** @typedef {import("./index.d.ts").MarkProgram<any, any> & { readonly _orderCompaction?: import("./marks/programs/internal/orderCompaction.js").OrderCompaction }} RetainedMarkProgram */

/**
 * @typedef {object} NormalizedRenderGroup
 * @property {"group"} type
 * @property {import("./index.d.ts").DrawRect} bounds
 * @property {number} opacity
 * @property {1 | 4} sampleCount
 * @property {string} label
 * @property {NormalizedRenderItem[]} items
 */

/** @typedef {NormalizedDraw | NormalizedRenderGroup} NormalizedRenderItem */

/**
 * @typedef {object} RenderTarget A render attachment with bounds in canvas device pixels.
 * @property {GPUTextureView | undefined} view
 * @property {number} width
 * @property {number} height
 * @property {number} x
 * @property {number} y
 * @property {string} label
 */

/**
 * @typedef {RenderTarget & {texture: import("./renderGroups.js").TransientTexture}} RenderedGroup
 *
 * @typedef {{ source: RenderedGroup, opacity: number }} PendingComposite
 */

/** @param {unknown} value @returns {value is import("./index.d.ts").RenderScope} */
function isRenderScope(value) {
    return typeof value === "object" && value !== null && "items" in value;
}

/**
 * @param {NormalizedRenderItem} item
 * @returns {boolean}
 */
function requiresMultisampling(item) {
    return item.type === "group"
        ? item.sampleCount === 4
        : item.requiredSampleCount === 4;
}

/**
 * @param {import("./index.d.ts").DrawRect} a
 * @param {import("./index.d.ts").DrawRect} b
 */
function expandRect(a, b) {
    const right = Math.max(a.x + a.width, b.x + b.width);
    const bottom = Math.max(a.y + a.height, b.y + b.height);
    a.x = Math.min(a.x, b.x);
    a.y = Math.min(a.y, b.y);
    a.width = right - a.x;
    a.height = bottom - a.y;
}

/**
 * @param {string} name
 * @param {number} value
 */
function assertPositiveFinite(name, value) {
    if (!Number.isFinite(value) || value <= 0) {
        throw new RendererError(`${name} must be a positive finite number.`);
    }
}

/**
 * @param {string} name
 * @param {number} value
 */
function assertNonNegativeInteger(name, value) {
    if (!Number.isInteger(value) || value < 0) {
        throw new RendererError(`${name} must be a non-negative integer.`);
    }
}

/**
 * @param {string} name
 * @param {import("./index.d.ts").DrawRect} rect
 * @param {boolean} [allowEmpty]
 */
function assertRect(name, rect, allowEmpty = false) {
    if (
        !Number.isFinite(rect.x) ||
        !Number.isFinite(rect.y) ||
        !Number.isFinite(rect.width) ||
        !Number.isFinite(rect.height) ||
        (allowEmpty ? rect.width < 0 : rect.width <= 0) ||
        (allowEmpty ? rect.height < 0 : rect.height <= 0)
    ) {
        throw new RendererError(
            `${name} must have finite coordinates and ${allowEmpty ? "non-negative" : "positive"} dimensions.`
        );
    }
}

/**
 * @param {import("./index.d.ts").DrawVisibleRange | undefined} visibleRange
 * @param {import("./index.d.ts").DrawRect} canvas
 * @returns {import("./index.d.ts").DrawVisibleRange}
 */
function normalizeVisibleRange(visibleRange, canvas) {
    if (!visibleRange) {
        return {
            x1: canvas.x,
            y1: canvas.y,
            x2: canvas.x + canvas.width,
            y2: canvas.y + canvas.height,
            cullX: false,
            cullY: false,
        };
    }

    const { x1, y1, x2, y2, cullX, cullY } = visibleRange;
    if (
        !Number.isFinite(x1) ||
        !Number.isFinite(y1) ||
        !Number.isFinite(x2) ||
        !Number.isFinite(y2) ||
        x1 > x2 ||
        y1 > y2 ||
        typeof cullX != "boolean" ||
        typeof cullY != "boolean"
    ) {
        throw new RendererError(
            "visibleRange must have finite ordered bounds and boolean flags."
        );
    }

    return visibleRange;
}

/**
 * Map canvas bounds back to local axes. Input and output may alias.
 * @param {import("./index.d.ts").DrawRect} rect
 * @param {number} turns Counterclockwise quarter turns.
 * @param {number} canvasWidth
 * @param {number} canvasHeight
 * @param {import("./index.d.ts").DrawRect} [out]
 */
function localRect(rect, turns, canvasWidth, canvasHeight, out = rect) {
    let { x, y, width, height } = rect;
    if (turns === 2 || turns === 3) x = canvasWidth - x - width;
    if (turns === 1 || turns === 2) y = canvasHeight - y - height;
    const swap = turns % 2;
    out.x = swap ? y : x;
    out.y = swap ? x : y;
    out.width = swap ? height : width;
    out.height = swap ? width : height;
    return out;
}

/**
 * @param {import("./index.d.ts").DrawRect} rect
 * @param {import("./index.d.ts").DrawRect} bounds
 * @returns {import("./index.d.ts").DrawRect}
 */
function intersectRects(rect, bounds) {
    if (
        !Number.isFinite(rect.x) ||
        !Number.isFinite(rect.y) ||
        !Number.isFinite(rect.width) ||
        !Number.isFinite(rect.height)
    ) {
        throw new RendererError(
            "scissor must have finite coordinates and positive dimensions."
        );
    }
    if (rect.width <= 0 || rect.height <= 0) {
        return { x: rect.x, y: rect.y, width: 0, height: 0 };
    }
    const x = Math.max(rect.x, bounds.x);
    const y = Math.max(rect.y, bounds.y);
    const right = Math.min(rect.x + rect.width, bounds.x + bounds.width);
    const bottom = Math.min(rect.y + rect.height, bounds.y + bounds.height);
    return {
        x,
        y,
        width: Math.max(0, right - x),
        height: Math.max(0, bottom - y),
    };
}

/**
 * @param {import("./index.d.ts").DrawRect} rect
 * @param {number} dpr
 * @param {RenderTarget} target
 */
function toPhysicalScissor(rect, dpr, target) {
    const x = Math.max(target.x, Math.floor(rect.x * dpr));
    const y = Math.max(target.y, Math.floor(rect.y * dpr));
    const right = Math.min(
        target.x + target.width,
        Math.ceil((rect.x + rect.width) * dpr)
    );
    const bottom = Math.min(
        target.y + target.height,
        Math.ceil((rect.y + rect.height) * dpr)
    );
    return { x, y, width: right - x, height: bottom - y };
}

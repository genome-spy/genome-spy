import {
    SCALE_PADDING_INNER_PREFIX,
    SCALE_PADDING_OUTER_PREFIX,
} from "../../../wgsl/prefixes.js";
import {
    fragmentInput,
    getFragmentInput,
    releaseSeriesData,
    isSeriesChannelConfig,
    isValueChannelConfig,
} from "../../../types.js";
import { UniformBuffer } from "../../../utils/uniformBuffer.js";
import {
    buildPackedSeriesLayout,
    describeSeries,
    inferSeriesFormat,
} from "./packedSeriesLayout.js";
import { series } from "./seriesPreparation.js";
import { SeriesBufferManager } from "./seriesBuffers.js";
import { buildBindGroup } from "./bindGroupBuilder.js";
import { ScaleResourceManager } from "./scaleResources.js";
import { normalizeChannels } from "./channelConfigResolver.js";
import { buildPipelines } from "./pipelineBuilder.js";
import { SelectionResourceManager } from "./selectionResources.js";
import {
    normalizeSelectionPredicate,
    normalizeVisibilityPredicate,
    scalarSlotUniformName,
} from "../../shaders/visibilityPredicate.js";
import { buildChannelAnalysis } from "../../shaders/channelAnalysis.js";
import { compileMarkChannels } from "../../shaders/channelIR.js";
import { asGpuBufferSource } from "../../../utils/webgpuTextureUtils.js";
import { gpuLabel } from "../../../utils/gpuLabel.js";
import { sharedScaleResources } from "./sharedScale.js";

/**
 * @template T
 * @param {Record<string, import("../../../index.d.ts").ChannelSlotGroup<T>>} groups
 * @param {string} name
 * @param {T} slot
 * @param {number} [index]
 */
function addChannelSlot(groups, name, slot, index) {
    /** @type {import("../../../index.d.ts").ChannelSlotGroup<T>} */
    const group = (groups[name] ??= {});
    if (index === undefined) Object.assign(group, slot, { default: slot });
    else (group.conditions ??= {})[index] = slot;
}

let debugResourcesEnabled = false;

/**
 * @param {unknown} inputs
 * @param {Set<string>} channelNames
 * @returns {Record<string, import("../../../index.d.ts").ChannelConfigResolved>}
 */
function normalizeScalarInputs(inputs, channelNames) {
    if (inputs == null) {
        return {};
    }
    if (typeof inputs !== "object" || Array.isArray(inputs)) {
        throw new Error('Mark "inputs" must be an object.');
    }

    /** @type {Record<string, import("../../../index.d.ts").ChannelConfigResolved>} */
    const normalized = {};
    const inputConfigs =
        /** @type {Record<string, import("../../../index.d.ts").ScalarInputConfig>} */ (
            inputs
        );
    for (const [name, config] of Object.entries(inputConfigs)) {
        if (name === "__proto__" || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
            throw new Error(
                `Scalar input "${name}" must be a valid identifier.`
            );
        }
        if (channelNames.has(name)) {
            throw new Error(
                `Scalar input "${name}" conflicts with a visual channel.`
            );
        }
        if (
            !config ||
            typeof config !== "object" ||
            (!getFragmentInput(config) &&
                config.data !== series() &&
                (!ArrayBuffer.isView(config.data) ||
                    config.data instanceof DataView))
        ) {
            throw new Error(
                `Scalar input "${name}" must specify typed-array data.`
            );
        }
        if (
            config.type !== "f32" &&
            config.type !== "u32" &&
            config.type !== "i32"
        ) {
            throw new Error(
                `Scalar input "${name}" must specify type "f32", "u32", or "i32".`
            );
        }
        normalized[name] =
            /** @type {import("../../../index.d.ts").ChannelConfigResolved} */ (
                /** @type {unknown} */ ({
                    data: config.data,
                    [fragmentInput]: getFragmentInput(config),
                    type: config.type,
                    components: 1,
                    inputComponents: 1,
                })
            );
    }
    return normalized;
}

/**
 * @param {unknown} slots
 * @returns {Record<string, import("../../../index.d.ts").ScalarSlotConfig>}
 */
function normalizeScalarSlots(slots) {
    if (slots == null) {
        return {};
    }
    if (typeof slots !== "object" || Array.isArray(slots)) {
        throw new Error('Mark "scalarSlots" must be an object.');
    }

    /** @type {Record<string, import("../../../index.d.ts").ScalarSlotConfig>} */
    const normalized = {};
    const slotConfigs =
        /** @type {Record<string, import("../../../index.d.ts").ScalarSlotConfig>} */ (
            slots
        );
    for (const [name, config] of Object.entries(slotConfigs)) {
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
            throw new Error(
                `Scalar slot "${name}" must be a valid identifier.`
            );
        }
        if (!config || typeof config !== "object") {
            throw new Error(`Scalar slot "${name}" must be an object.`);
        }
        validateScalarSlotValue(name, config.type, config.value);
        normalized[name] = config;
    }
    return normalized;
}

/**
 * @param {unknown} value
 * @returns {import("../../../index.d.ts").MarkOrder | undefined}
 */
function normalizeOrder(value) {
    if (value === undefined) {
        return undefined;
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new Error('Mark "order" must be an object.');
    }
    const config = /** @type {import("../../../index.d.ts").MarkOrder} */ (
        value
    );
    const when = normalizeSelectionPredicate(config.when);
    if (!when) {
        throw new Error('Mark "order" must specify a selection predicate.');
    }
    const matching = config.matching ?? "last";
    if (matching !== "first" && matching !== "last") {
        throw new Error('Mark "order.matching" must be "first" or "last".');
    }
    return { when, matching };
}

/**
 * @param {string} name
 * @param {unknown} type
 * @param {unknown} value
 * @returns {void}
 */
function validateScalarSlotValue(name, type, value) {
    if (type !== "f32" && type !== "u32" && type !== "i32") {
        throw new Error(
            `Scalar slot "${name}" must specify type "f32", "u32", or "i32".`
        );
    }
    if (typeof value !== "number" || Number.isNaN(value)) {
        throw new Error(`Scalar slot "${name}" must not contain NaN.`);
    }
    if (
        type === "u32" &&
        (!Number.isInteger(value) || value < 0 || value > 0xffffffff)
    ) {
        throw new Error(`Scalar slot "${name}" requires a valid u32 value.`);
    }
    if (
        type === "i32" &&
        (!Number.isInteger(value) || value < -0x80000000 || value > 0x7fffffff)
    ) {
        throw new Error(`Scalar slot "${name}" requires a valid i32 value.`);
    }
}

/**
 * @param {boolean} enabled
 * @returns {void}
 */
export function setDebugResourcesEnabled(enabled) {
    debugResourcesEnabled = enabled;
}

/**
 * @typedef {{channels:Record<string,ChannelConfigInput>,count?:number,[key:string]:unknown}} ProgramConfig
 * @typedef {ReturnType<import("./seriesPreparation.js").prepareSeries>} PreparedSeries
 */

/**
 * Resolve the same channel order and logical targets for layout requests and draws.
 * @param {import("../../../renderer.js").Renderer} renderer
 * @param {ProgramConfig} config
 * @param {Record<string,ChannelSpec>} channelSpecs
 * @param {boolean} deferred
 */
function normalizeProgramChannels(renderer, config, channelSpecs, deferred) {
    const {
        channels: visual,
        inputs: scalarInputs,
        placementIndex: placement,
        ...options
    } = config;
    const { channels, analysisByChannel } = normalizeChannels({
        channels: visual,
        context: { channelSpecs, renderer },
    });
    const visualNames = new Set(Object.keys(channels));
    const placementIndex =
        /** @type {import("../../../index.d.ts").MarkConfig["placementIndex"]} */ (
            placement
        );
    const perInstance = placementIndex && "data" in placementIndex;
    if (deferred) {
        for (const name of Object.keys(visual)) {
            if (!Object.hasOwn(channelSpecs, name) || !visualNames.has(name))
                throw new Error(`Unknown or unresolved channel: ${name}`);
        }
        if (
            perInstance &&
            typeof scalarInputs === "object" &&
            scalarInputs !== null &&
            Object.hasOwn(scalarInputs, "__placementIndex")
        ) {
            throw new Error("Placement conflicts with input __placementIndex.");
        }
    }
    const inputs = normalizeScalarInputs(
        perInstance
            ? {
                  .../** @type {object} */ (scalarInputs),
                  __placementIndex: placementIndex,
              }
            : scalarInputs,
        visualNames
    );
    for (const [name, input] of Object.entries(inputs)) {
        channels[name] = input;
        analysisByChannel.set(name, buildChannelAnalysis(name, input));
    }

    /** @type {Map<string,string>} */
    const conditions = new Map();
    for (const [name, channel] of Object.entries(channels)) {
        for (const { channelName } of channel.conditions ?? []) {
            if (channelName) {
                conditions.set(channelName, name);
                visualNames.delete(channelName);
            }
        }
    }

    /** @type {Map<string,string[]>} */
    const targets = new Map();
    for (const [name, channel] of Object.entries(channels)) {
        if (!isSeriesChannelConfig(channel)) continue;
        const key = conditions.get(name) ?? name;
        const previous = targets.get(key);
        if (deferred && (previous || channel.data !== series())) {
            throw new Error(
                `Deferred channel "${key}" must have exactly one series() source.`
            );
        }
        if (!deferred && channel.data === series())
            throw new Error("Missing prepared series.");
        if (previous) previous.push(name);
        else targets.set(key, [name]);
    }
    if (deferred && !targets.size)
        throw new Error("Expected at least one series() source.");

    return {
        options,
        channels,
        analysisByChannel,
        conditions,
        targets,
        visualNames,
        inputNames: new Set(Object.keys(inputs)),
        placementIndex,
    };
}

/**
 * @param {import("./packedSeriesLayout.js").SeriesField[]} fields
 * @param {Map<string,string>} conditions
 */
function inputFields(fields, conditions) {
    return fields.map((field) => ({
        ...field,
        key: conditions.get(field.name) ?? field.name,
    }));
}

/**
 * Base class for marks that build WGSL dynamically based on channel configs.
 * Subclasses supply channel lists, defaults, and shader bodies.
 */
/** @template {object} [TSeries=Record<string, import("../../../index.d.ts").SeriesData>] */
export default class BaseProgram {
    #destroyed = false;

    /** @type {import("./orderCompaction.js").OrderCompaction | undefined} @internal */
    _orderCompaction;

    /** @type {Record<string, import("../../../index.d.ts").ScalarSlotConfig>} */
    #scalarSlots;

    /** @type {Map<string,string>} */
    #conditionalChannelNames;

    /** @type {Map<string, string[]>} */
    #logicalSeriesTargets;

    /** @type {ScaleResourceManager} */
    #scaleResources;

    /** @type {SelectionResourceManager} */
    #selectionResources;

    /** @type {import("../../shaders/markShaderBuilder.js").ResourceLayoutEntry[]} */
    #resourceLayout;

    /** @type {import("../../../utils/uniformLayout.js").UniformSpec[]} */
    #uniformLayout;

    /** @type {GPUBuffer} */
    #uniformBuffer;

    /** @type {GPUBindGroupLayout} */
    #bindGroupLayout;

    /** @type {GPUBindGroup} */
    #bindGroup;

    /** @type {import("./pipelineBuilder.js").ProgramTemplate["getPipeline"]} */
    #getPipeline;

    /** @type {import("./pipelineBuilder.js").ProgramTemplate["getPickPipeline"]} */
    #getPickPipeline;

    /** @type {import("./pipelineBuilder.js").ProgramTemplate["diagnostics"]} */
    #programTemplateDiagnostics;

    #slotUpdateDepth = 0;

    #slotUniformsDirty = false;

    #slotBindingsDirty = false;

    /** @type {Omit<import("../../../index.d.ts").MarkHandle<TSeries, any>, "markId">} */
    #slotHandles;

    /** @param {Record<string,ChannelConfigResolved>} channels */
    static describeSeries(channels) {
        return describeSeries(channels);
    }

    /**
     * @param {import("../../../renderer.js").Renderer} renderer
     * @param {ProgramConfig} config
     */
    static seriesLayout(renderer, config) {
        const { channels, conditions } = normalizeProgramChannels(
            renderer,
            config,
            this.channelSpecs,
            true
        );
        const { fields } = this.describeSeries(channels);
        return inputFields(fields, conditions);
    }

    /** @type {{layoutKey:string,format:import("./packedSeriesLayout.js").SeriesFormat}|undefined} */
    #prepared;

    /**
     * @typedef {import("../../../index.d.ts").TypedArray} TypedArray
     * @typedef {import("../../../index.d.ts").ChannelConfigInput} ChannelConfigInput
     * @typedef {import("../../../index.d.ts").ChannelConfigResolved} ChannelConfigResolved
     * @typedef {import("../../utils/channelSpecUtils.js").ChannelSpec} ChannelSpec
     */

    /**
     * @param {import("../../../renderer.js").Renderer} renderer
     * @param {ProgramConfig} config
     * @param {import("../../../index.d.ts").MarkProgramCreationContext & {series?: PreparedSeries}} [context]
     * @param {typeof import("./orderCompaction.js").OrderCompaction} [OrderCompaction]
     */
    constructor(
        renderer,
        config,
        context = { label: "mark" },
        OrderCompaction
    ) {
        this.renderer = renderer;
        this.device = renderer.device;
        this.label = context.label;
        const Program = /** @type {typeof BaseProgram} */ (this.constructor);
        const {
            options,
            channels,
            analysisByChannel,
            conditions,
            targets,
            visualNames,
            inputNames,
            placementIndex,
        } = normalizeProgramChannels(
            renderer,
            config,
            Program.channelSpecs,
            context.series !== undefined
        );
        /** @internal @type {Record<string, unknown>} */
        this._markConfig = options;
        /** @protected */
        this._channels = channels;
        this.antialiasing = this._resolveAntialiasing();
        this.#conditionalChannelNames = conditions;
        this.#logicalSeriesTargets = targets;
        /** @internal @type {import("../../../index.d.ts").MarkProgram["_placementIndex"]} */
        this._placementIndex =
            placementIndex &&
            ("data" in placementIndex ? { source: "series" } : placementIndex);
        this.#scalarSlots = normalizeScalarSlots(config.scalarSlots);
        const cellPredicates =
            /** @type {import("../../shaders/channelIR.js").CellPredicateInputs | undefined} */ (
                config.cellPredicates
            );
        const visibleWhen = normalizeVisibilityPredicate(
            /** @type {import("../../../index.d.ts").VisibilityPredicate | undefined} */ (
                config.visibleWhen
            ),
            !cellPredicates
        );
        /** @internal */
        this._order = normalizeOrder(config.order);
        const compiledChannels = compileMarkChannels({
            channels,
            analysisByChannel,
            channelNames: visualNames,
            inputNames,
            cellPredicates,
            seriesIndexExpression:
                typeof config.seriesIndexExpression === "string"
                    ? config.seriesIndexExpression
                    : undefined,
        });
        const { fields, arrays } = Program.describeSeries(channels);
        const packet = context.series;
        if (packet !== undefined) {
            const layoutKey = JSON.stringify(inputFields(fields, conditions));
            if (
                packet?.kind !== "webgpu-series-v1" ||
                packet.layoutKey !== layoutKey ||
                !Array.isArray(packet.format) ||
                packet.format.length !== fields.length ||
                (config.count !== undefined && config.count !== packet.count)
            ) {
                throw new Error(
                    "Prepared series do not match the mark configuration."
                );
            }
            this.#prepared = { layoutKey, format: packet.format.slice() };
        }
        const format =
            this.#prepared?.format ??
            inferSeriesFormat(fields, arrays, !cellPredicates);
        /** @protected */
        this._seriesBuffers = new SeriesBufferManager(
            this.device,
            buildPackedSeriesLayout(fields, format),
            this.label
        );
        this.count = packet
            ? packet.count
            : this._resolveSeriesCount(arrays, config.count);
        const initialSeries = packet
            ? this._seriesBuffers.validateUpload(packet)
            : this._seriesBuffers.prepareSeries(arrays, this.count);
        for (const { name } of fields) releaseSeriesData(channels[name]);

        this.#scaleResources = new ScaleResourceManager({
            device: this.device,
            analysisByChannel: compiledChannels.analysisByChannel,
            label: this.label,
            getDefaultScaleRange: (name) => this.getDefaultScaleRange(name),
            getUniformSetter: (name) =>
                /** @type {UniformBuffer} */ (
                    this._uniformBufferState
                ).getSetter(name),
        });
        this.#selectionResources = new SelectionResourceManager({
            device: this.device,
            channels: this._channels,
            analysisByChannel: compiledChannels.analysisByChannel,
            visibleWhen,
            cellPredicates,
            order: this._order,
            label: this.label,
            setUniformValue: (name, value) =>
                this._setUniformValue(name, value),
        });
        /** @type {UniformBuffer | null} * @internal
         */
        this._uniformBufferState = null;

        /** @type {Map<string, { texture: GPUTexture, sampler?: GPUSampler, width: number, height: number, format: GPUTextureFormat }>} * @protected
         */
        this._extraTextures = new Map();

        /** @type {Map<string, GPUBuffer>} * @protected
         */
        this._extraBuffers = new Map();

        /** @type {Set<string>} * @protected
         */
        this._borrowedExtraTextures = new Set();

        /** @type {Set<string>} * @protected
         */
        this._borrowedExtraBuffers = new Set();

        this.#slotHandles = {
            batchUpdates: (update) => this.#batchSlotUpdates(update),
            series: {
                ...(this.#prepared && {
                    canReplace: (/** @type {PreparedSeries} */ packet) => {
                        this._assertAlive();
                        return this.#canReplace(packet);
                    },
                }),
                replace: (channels, count) => {
                    this._assertAlive();
                    if (
                        this.#prepared &&
                        "kind" in channels &&
                        typeof channels.kind === "string"
                    ) {
                        const packet = /** @type {PreparedSeries} */ (
                            /** @type {unknown} */ (channels)
                        );
                        if (count !== undefined || !this.#canReplace(packet))
                            throw new Error(
                                "Incompatible prepared series replacement."
                            );
                        this._applyPreparedSeries(
                            this._seriesBuffers.validateUpload(packet),
                            packet.count,
                            false
                        );
                    } else {
                        this.replaceSeries(channels, count);
                    }
                },
            },
            scales: {},
            values: {},
            properties: {},
            extraValues: {},
            scalarSlots: {},
            selections: {},
        };

        // Build a per-mark uniform layout. The layout can differ between marks,
        // but is stable for the lifetime of the mark.
        // Create a shader that matches the active channels (series vs values)
        // and the selected scale types. This keeps GPU programs minimal but makes
        // shader generation dynamic.
        this.#buildUniformLayout();
        this.#validateUniformBufferCapacity();
        this._initializeExtraResources();
        this.#selectionResources.initializeSelections(this._extraBuffers);
        /** @type {import("../../shaders/markShaderBuilder.js").ExtraResourceDef[]} */
        const extraResources = [
            ...this.#selectionResources.getExtraResourceDefs(),
            ...this.getExtraResourceDefs(),
        ];
        /** @type {Map<import("../../../index.d.ts").SharedScaleHandle, string>} */
        const sharedScales = new Map();
        for (const channelIR of compiledChannels.channelIRs) {
            const handle = channelIR.channel.sharedScale;
            if (!handle) continue;
            const entry = sharedScaleResources.get(handle);
            let bindingName = sharedScales.get(handle);
            if (!bindingName) {
                bindingName = "sharedScale_" + sharedScales.size;
                sharedScales.set(handle, bindingName);
                this._extraBuffers.set(bindingName, entry.buffer);
                this._borrowedExtraBuffers.add(bindingName);
                extraResources.push({
                    name: bindingName,
                    kind: "buffer",
                    role: "extraBuffer",
                    visibility: cellPredicates ? "all" : "vertex",
                    bufferType: "uniform",
                    wgslType: "array<vec4<f32>, 3>",
                });
            }
            channelIR.sharedScaleName = bindingName;
        }
        const {
            bindGroupLayout,
            getPipeline,
            getPickPipeline,
            getOrderCompactionPipelines,
            diagnostics,
            resourceLayout,
        } = buildPipelines({
            device: this.device,
            cache: renderer._programTemplateCache,
            globalBindGroupLayout: renderer._globalBindGroupLayout,
            format: renderer.format,
            pickFormat: renderer.pickFormat,
            compiledChannels,
            uniformLayout: this.#uniformLayout,
            shaderBody: this.buildShaderBody(
                compiledChannels.channelIRs,
                this.#selectionResources.selectionDefs
            ),
            usesPickingEnabledInVertex: this.usesPickingEnabledInVertex,
            orderCompaction: OrderCompaction,
            packedSeriesLayout:
                this._seriesBuffers.packedSeriesLayoutEntries ?? undefined,
            selectionDefs: this.#selectionResources.selectionDefs,
            visibleWhen: visibleWhen,
            order: this._order,
            scalarSlots: this.#scalarSlots,
            extraResources,
            primitiveTopology: this.primitiveTopology,
            placementBindGroupLayout: renderer._placementBindGroupLayout,
            placementIndex: this._placementIndex,
            specializePlacementClip: this.specializePlacementClip,
            label: this.label,
        });
        this.#resourceLayout = resourceLayout;
        this.#programTemplateDiagnostics = diagnostics;
        this.#uniformBuffer = this.device.createBuffer({
            label: gpuLabel(this.label, "uniforms"),
            size: this._uniformBufferState.byteLength,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
        this.#initializeUniforms();
        const dynamicValues =
            /** @type {Record<string, import("../../../index.d.ts").DynamicValueConfig>} */ (
                this._markConfig.dynamicValues ?? {}
            );
        for (const [name, config] of Object.entries(dynamicValues)) {
            this._setUniformValue(name, config.value);
        }
        for (const [name, config] of Object.entries(this.#scalarSlots)) {
            this._setUniformValue(scalarSlotUniformName(name), config.value);
        }
        this._writeUniforms();
        this.#buildSlotHandles();
        this.#bindGroupLayout = bindGroupLayout;
        this.#getPipeline = getPipeline;
        this.#getPickPipeline = getPickPipeline;
        if (OrderCompaction && getOrderCompactionPipelines) {
            this._orderCompaction = new OrderCompaction(
                this.device,
                this.label,
                getOrderCompactionPipelines,
                () => this.#bindGroup
            );
        }

        this._applyPreparedSeries(initialSeries, this.count, false);
        this.#scaleResources.subscribeSharedScales(
            (rebind, localResourcesChanged) => {
                if (localResourcesChanged) {
                    this._queueSlotUpdate(rebind);
                } else {
                    // A shared mapping can move points without changing any mark
                    // uniforms. Rebuild the list before drawing with the new scale.
                    this._orderCompaction?.invalidate();
                }
            }
        );
    }

    /**
     * Number of logical instances accepted by retained draw ranges.
     *
     * @returns {number}
     */
    get drawCount() {
        return this.count;
    }

    /**
     * Whether a referenced selection currently contains any selected values.
     *
     * @returns {boolean}
     * @internal
     */
    get _orderActive() {
        return this.#selectionResources.orderActive;
    }

    /**
     * Translate a logical retained draw range to GPU instance indices.
     *
     * @param {number} firstInstance
     * @param {number} instanceCount
     * @returns {{ firstInstance: number, instanceCount: number }}
     */
    resolveDrawRange(firstInstance, instanceCount) {
        return { firstInstance, instanceCount };
    }

    /**
     * Channel metadata for validation and coercion.
     *
     * @returns {Record<string, ChannelSpec>}
     * @protected
     */
    static get channelSpecs() {
        return {};
    }

    /**
     * Extra per-mark uniform fields (not tied to channels).
     *
     * @returns {{ name: string, type: import("../../../types.js").ScalarType, components: 1|2|4, arrayLength?: number }[]}
     * @protected
     */
    getExtraUniformLayout() {
        return [];
    }

    /**
     * Extra bind group resources (not tied to channels).
     *
     * @returns {import("../../shaders/markShaderBuilder.js").ExtraResourceDef[]}
     * @protected
     */
    getExtraResourceDefs() {
        return [];
    }

    /**
     * Allocate extra GPU resources before building bind groups.
     *
     * @returns {void}
     * @protected
     */
    _initializeExtraResources() {}

    /**
     * @param {string} name
     * @param {ArrayBuffer | ArrayBufferView} data
     * @param {number} minimumSize Byte size of one declared WGSL array element.
     * @returns {boolean} Whether the buffer identity changed.
     * @protected
     */
    _writeExtraBuffer(name, data, minimumSize) {
        // Zero-instance draws still validate the storage element binding size.
        const size = Math.max(minimumSize, data.byteLength);
        const previous = this._extraBuffers.get(name);
        const changed = !previous || previous.size < size;
        const buffer = changed
            ? this.device.createBuffer({
                  label: gpuLabel(this.label, name),
                  size,
                  usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
              })
            : previous;
        if (data.byteLength) {
            this.device.queue.writeBuffer(
                buffer,
                0,
                ArrayBuffer.isView(data) ? asGpuBufferSource(data) : data
            );
        }
        if (changed) {
            this._extraBuffers.set(name, buffer);
            previous?.destroy();
        }
        return changed;
    }

    /**
     * @returns {string}
     * @protected
     */
    get shaderBody() {
        return "";
    }

    /**
     * @param {import("../../shaders/channelIR.js").ChannelIR[]} _channels
     * @param {import("./selectionResources.js").SelectionDef[]} _selections
     * @protected
     */
    buildShaderBody(_channels, _selections) {
        return this.shaderBody;
    }

    /**
     * Whether the vertex shader specializes picking geometry or culling.
     *
     * WGSL override constants are set when a GPU pipeline is created. Only
     * some programs use pickingEnabled to widen hit areas or keep transparent
     * hit targets. Safari 26.5 fails native shader compilation
     * when this constant is supplied to a stage that does not use it, so the
     * pipeline builder sets it only for programs that opt in here.
     *
     * @returns {boolean}
     */
    get usesPickingEnabledInVertex() {
        return false;
    }

    /** @protected */
    get specializePlacementClip() {
        return false;
    }

    /** Whether every covered sample has source alpha 1. @protected */
    get opaque() {
        return false;
    }

    /**
     * @param {string} name
     * @protected
     */
    getScaleRangeTexture(name) {
        return this.#scaleResources.getChannelResources(name)?.rangeTexture;
    }

    /**
     * Returns the immutable edge-antialiasing strategy for this program.
     *
     * @returns {"shader" | "multisample"}
     * @protected
     */
    _resolveAntialiasing() {
        return "shader";
    }

    /**
     * Pipeline primitive topology for this mark.
     *
     * @returns {GPUPrimitiveTopology}
     * @protected
     */
    get primitiveTopology() {
        return "triangle-list";
    }

    /** @returns {number} */
    get verticesPerInstance() {
        return 6;
    }

    /**
     * Override to provide default scale ranges for specific channels.
     *
     * @param {string} _name
     * @returns {[number, number] | undefined}
     * @protected
     */
    getDefaultScaleRange(_name) {
        return undefined;
    }

    /**
     * @protected
     * @param {Record<string, TypedArray>} arrays
     * @param {number} [count]
     * @returns {number}
     */
    _resolveSeriesCount(arrays, count) {
        return (
            count ?? this._seriesBuffers.inferCount(arrays) ?? this.count ?? 1
        );
    }

    /**
     * @param {Record<string, TypedArray>} channels
     * @param {number} [count]
     * @param {boolean} [boundResourcesChanged]
     * @returns {void}
     */
    updateSeries(channels, count, boundResourcesChanged = false) {
        const nextCount = this._resolveSeriesCount(channels, count);
        this._applyPreparedSeries(
            this._seriesBuffers.prepareSeries(channels, nextCount),
            nextCount,
            boundResourcesChanged
        );
    }

    /**
     * @protected
     * @param {ReturnType<SeriesBufferManager["prepareSeries"]>} prepared
     * @param {number} count
     * @param {boolean} boundResourcesChanged
     */
    _applyPreparedSeries(prepared, count, boundResourcesChanged) {
        const packedBuffersChanged = this._seriesBuffers.applySeries(prepared);
        this.count = count;
        this._orderCompaction?.invalidate();

        if (packedBuffersChanged || boundResourcesChanged || !this.#bindGroup) {
            this._rebuildBindGroup();
        }
        this.renderer.markPickingDirty();
    }

    /**
     * Replace the complete logical series set exposed through the public handle.
     *
     * @param {TSeries} channels
     * @param {number} [count]
     * @returns {void}
     */
    replaceSeries(channels, count) {
        this.updateSeries(
            this._resolveSeries(
                /** @type {Record<string, import("../../../index.d.ts").SeriesData>} */ (
                    channels
                )
            ),
            count
        );
    }

    /**
     * Translate the complete public series set before changing GPU resources.
     * @protected
     * @param {Record<string, import("../../../index.d.ts").SeriesData>} channels
     * @returns {Record<string, TypedArray>}
     */
    _resolveSeries(channels) {
        /** @type {Record<string, TypedArray>} */
        const resolved = {};
        if (
            this.#prepared &&
            Object.keys(channels).length !== this.#logicalSeriesTargets.size
        )
            throw new Error("Expected a complete series replacement.");
        for (const [name, targets] of this.#logicalSeriesTargets) {
            if (targets.length > 1) {
                throw new Error(
                    `Series replacement for channel "${name}" is not supported because it has multiple series-backed branches.`
                );
            }
            const data = channels[name];
            if (data === undefined) {
                throw new Error(
                    `Series replacement is missing channel "${name}".`
                );
            }
            resolved[targets[0]] = /** @type {TypedArray} */ (data);
        }
        return resolved;
    }

    /** @param {PreparedSeries} packet */
    #canReplace(packet) {
        const shape = this.#prepared;
        return (
            packet?.kind === "webgpu-series-v1" &&
            packet.layoutKey === shape.layoutKey &&
            Array.isArray(packet.format) &&
            shape.format.length === packet.format.length &&
            shape.format.every((value, i) => value === packet.format[i])
        );
    }

    /** @protected */
    _rebuildBindGroup() {
        this.#bindGroup = buildBindGroup({
            device: this.device,
            label: this.label,
            layout: this.#bindGroupLayout,
            uniformBuffer: this.#uniformBuffer,
            resourceLayout: this.#resourceLayout,
            getScaleTableBuffer: () => this.#scaleResources.tableBuffer,
            getSeriesBuffer: () => this._seriesBuffers.getBuffer(),
            getScaleResources: (name) =>
                this.#scaleResources.getChannelResources(name),
            extraTextures: this._extraTextures,
            extraBuffers: this._extraBuffers,
        });
    }

    /**
     * Log reserved GPU resources for this mark to the console.
     *
     * @param {string} [label]
     * @returns {void}
     */
    debugResources(label = this.constructor.name) {
        if (!debugResourcesEnabled) {
            return;
        }
        const storage = [];
        const textures = [];
        const samplers = [];
        const packedSeriesInfo = this._seriesBuffers.getPackedSeriesInfo();

        for (const entry of this.#resourceLayout) {
            if (entry.role === "series") {
                const buffer = this._seriesBuffers.getBuffer();
                storage.push({
                    name: entry.name,
                    role: entry.role,
                    bytes: buffer?.size ?? 0,
                    packed: packedSeriesInfo.get(entry.name) ?? {
                        stride: 0,
                        channels: [],
                    },
                });
                continue;
            }
            const scaleResources = this.#scaleResources.getChannelResources(
                entry.name
            );
            if (entry.role === "scaleTables") {
                storage.push({
                    name: entry.name,
                    role: entry.role,
                    bytes: this.#scaleResources.tableBuffer.size,
                });
                continue;
            }
            if (entry.role === "rangeTexture") {
                const texture = scaleResources?.rangeTexture?.texture;
                textures.push({
                    name: entry.name,
                    role: entry.role,
                    width: texture?.width ?? 0,
                    height: texture?.height ?? 0,
                    format: texture?.format ?? "unknown",
                });
                continue;
            }
            if (entry.role === "rangeSampler") {
                samplers.push({ name: entry.name, role: entry.role });
                continue;
            }
            if (entry.role === "extraTexture") {
                const texture = this._extraTextures.get(entry.name);
                textures.push({
                    name: entry.name,
                    role: entry.role,
                    width: texture?.width ?? 0,
                    height: texture?.height ?? 0,
                    format: texture?.format ?? "unknown",
                });
                continue;
            }
            if (entry.role === "extraSampler") {
                samplers.push({ name: entry.name, role: entry.role });
                continue;
            }
            if (entry.role === "extraBuffer") {
                const buffer = this._extraBuffers.get(entry.name);
                storage.push({
                    name: entry.name,
                    role: entry.role,
                    bytes: buffer?.size ?? 0,
                });
            }
        }

        console.debug(`[webgpu-renderer] ${label} resources`, {
            programTemplate: {
                id: this.#programTemplateDiagnostics.id,
                firstBorrowerLabel:
                    this.#programTemplateDiagnostics.firstBorrowerLabel,
                borrowerLabels: Array.from(
                    this.#programTemplateDiagnostics.borrowerLabels
                ),
            },
            uniforms: this._uniformBufferState?.byteLength ?? 0,
            storageBuffers: storage,
            textures,
            samplers,
        });
    }

    /**
     * Slot handles for scale/value/selection updates (default + conditional branches).
     *
     * @returns {Omit<import("../../../index.d.ts").MarkHandle<TSeries, any>, "markId">}
     */
    getSlotHandles() {
        return this.#slotHandles;
    }

    /**
     * Build per-channel slot handles for scales and dynamic values.
     *
     * @returns {void}
     */
    #buildSlotHandles() {
        /**
         * @param {string} name Logical channel receiving the slot.
         * @param {string} source Resolved channel, possibly a synthetic branch.
         * @param {number} [index]
         */
        const add = (name, source, index) => {
            const channel = this._channels[source];
            if (!channel) return;
            if (channel.scale && !channel.sharedScale)
                addChannelSlot(
                    this.#slotHandles.scales,
                    name,
                    this.#createScaleSlot(source),
                    index
                );
            if (isValueChannelConfig(channel) && channel.dynamic)
                addChannelSlot(
                    this.#slotHandles.values,
                    name,
                    this.#createValueSlot(source),
                    index
                );
        };

        for (const [name, channel] of Object.entries(this._channels)) {
            if (this.#conditionalChannelNames.has(name)) continue;
            add(name, name);
            for (const [index, { channelName }] of (
                channel.conditions ?? []
            ).entries()) {
                if (channelName) add(name, channelName, index);
            }
        }

        const dynamicValues = /** @type {Record<string, unknown>} */ (
            this._markConfig.dynamicValues ?? {}
        );
        for (const name of Object.keys(dynamicValues)) {
            this.#slotHandles.extraValues[name] =
                this.#createExtraValueSlot(name);
        }

        for (const name of Object.keys(this.#scalarSlots)) {
            this.#slotHandles.scalarSlots[name] = this.#createScalarSlot(name);
        }

        for (const def of this.#selectionResources.selectionDefs) {
            this.#slotHandles.selections[def.name] =
                this.#createSelectionSlot(def);
        }
    }

    /**
     * @param {string} name
     * @returns {import("../../../index.d.ts").ScaleSlotHandle}
     */
    #createScaleSlot(name) {
        const updater = this.#scaleResources.getScaleUpdater(name);
        const innerUniform = SCALE_PADDING_INNER_PREFIX + name;
        const outerUniform = SCALE_PADDING_OUTER_PREFIX + name;
        return {
            setPadding: this.#slotSetter((inner, outer) => {
                const { entries } = this._uniformBufferState;
                if (!entries.has(innerUniform) || !entries.has(outerUniform))
                    throw new Error(
                        `Scale on "${name}" does not support padding updates.`
                    );
                if (!Number.isFinite(inner) || !Number.isFinite(outer))
                    throw new Error("Padding requires finite values.");
                this._setUniformValue(innerUniform, inner);
                this._setUniformValue(outerUniform, outer);
            }),
            setViewport: this.#slotSetter(updater.updateViewport),
            setGapPositions: this.#slotSetter((values) =>
                this.#scaleResources.updateGapPositions(name, values)
            ),
            setGapWidth: this.#slotSetter((width) =>
                this.#scaleResources.updateGapWidth(name, width)
            ),
            setDomain: this.#slotSetter(updater.updateDomain),
            setRange: this.#slotSetter(updater.updateRange),
        };
    }

    /**
     * Apply a live slot write and queue its upload. A writer returns true when
     * the update also requires rebuilding the bind group.
     * @template T, U
     * @param {(value: T, second?: U) => boolean | void} write
     * @returns {(value: T, second?: U) => void}
     */
    #slotSetter(write) {
        return (value, second) => {
            this._assertAlive();
            this._queueSlotUpdate(write(value, second) === true);
        };
    }

    /**
     * @param {string} name
     * @returns {import("../../../index.d.ts").ValueSlotHandle}
     */
    #createValueSlot(name) {
        const uniformName = `u_${name}`;
        if (!this._uniformBufferState?.entries.has(uniformName)) {
            throw new Error(
                `Uniform "${uniformName}" is not available for updates.`
            );
        }
        return {
            set: this.#slotSetter(
                this._uniformBufferState.getSetter(uniformName)
            ),
        };
    }

    /**
     * @param {string} name
     * @returns {import("../../../index.d.ts").ValueSlotHandle}
     */
    #createExtraValueSlot(name) {
        if (!this._uniformBufferState?.entries.has(name)) {
            throw new Error(`Uniform "${name}" is not available for updates.`);
        }
        return {
            set: this.#slotSetter((value) =>
                this._setExtraUniformValue(name, value)
            ),
        };
    }

    /**
     * @param {string} name
     * @returns {import("../../../index.d.ts").ScalarSlotHandle}
     */
    #createScalarSlot(name) {
        const config = this.#scalarSlots[name];
        if (!config) {
            throw new Error(`Unknown scalar slot "${name}".`);
        }
        const uniformName = scalarSlotUniformName(name);
        if (!this._uniformBufferState?.entries.has(uniformName)) {
            throw new Error(
                `Uniform "${uniformName}" is not available for updates.`
            );
        }
        const write = this._uniformBufferState.getSetter(uniformName);
        return {
            set: this.#slotSetter((value) => {
                validateScalarSlotValue(name, config.type, value);
                write(value);
            }),
        };
    }

    /**
     * Hook for mark programs whose draw parameters mirror an extra uniform.
     *
     * @param {string} name
     * @param {import("../../../index.d.ts").NumericValue} value
     * @internal
     */
    _setExtraUniformValue(name, value) {
        this._setUniformValue(name, value);
    }

    /**
     * @param {import("./selectionResources.js").SelectionDef} def
     * @returns {import("../../../index.d.ts").SelectionSlotHandle}
     */
    #createSelectionSlot(def) {
        const set = this.#slotSetter(
            /** @param {import("./selectionResources.js").SelectionValue} value */
            (value) =>
                this.#selectionResources.updateSelection(
                    def,
                    value,
                    this._extraBuffers
                )
        );
        return def.type === "interval"
            ? { type: def.type, components: def.components ?? [], set }
            : { type: def.type, set };
    }

    /**
     * Applies several public slot mutations as one retained-resource update.
     * Texture and buffer contents may change immediately, but uniforms, bind
     * groups, and picking invalidation are committed once at the outer edge.
     *
     * @param {() => void} update
     */
    #batchSlotUpdates(update) {
        this._assertAlive();
        this.#slotUpdateDepth++;
        try {
            update();
        } finally {
            this.#slotUpdateDepth--;
            if (this.#slotUpdateDepth === 0) {
                this.#flushSlotUpdates();
            }
        }
    }

    /** @param {boolean} needsRebind * @internal
     */
    _queueSlotUpdate(needsRebind) {
        this.#slotUniformsDirty = true;
        this.#slotBindingsDirty ||= needsRebind;
        if (this.#slotUpdateDepth === 0) {
            this.#flushSlotUpdates();
        }
    }

    #flushSlotUpdates() {
        if (!this.#slotUniformsDirty) {
            return;
        }
        this._writeUniforms();
        if (this.#slotBindingsDirty) {
            this._rebuildBindGroup();
        }
        this._orderCompaction?.invalidate();
        this.renderer.markPickingDirty();
        this.#slotUniformsDirty = false;
        this.#slotBindingsDirty = false;
    }

    /**
     * Reject a mark whose uniform block exceeds a binding or allocation limit
     * before allocating any mark GPU resources.
     *
     * @returns {void}
     */
    #validateUniformBufferCapacity() {
        const limit = Math.min(
            this.device.limits.maxUniformBufferBindingSize,
            this.device.limits.maxBufferSize
        );
        const byteLength = this._uniformBufferState.byteLength;
        if (byteLength <= limit) {
            return;
        }

        const intervalDefs = this.#selectionResources.selectionDefs.filter(
            (def) => def.type === "interval"
        );
        const details = intervalDefs
            .map(
                (def) =>
                    `"${def.name}" (${def.components?.length ?? 0} components)`
            )
            .join(", ");
        throw new Error(
            `Uniform buffer for interval selection ${details || "mark"} requires ${byteLength} bytes, exceeding the device limit of ${limit} bytes.`
        );
    }

    /**
     * @returns {void}
     */
    #buildUniformLayout() {
        /** @type {{ name: string, type: import("../../../types.js").ScalarType, components: 1|2|4, arrayLength?: number }[]} */
        const layout = [];

        // Create uniform slots for per-channel values and scale parameters.
        for (const [name, channel] of Object.entries(this._channels)) {
            if (isValueChannelConfig(channel) && channel.dynamic) {
                layout.push({
                    name: `u_${name}`,
                    type: channel.type ?? "f32",
                    components:
                        channel.inputComponents ?? channel.components ?? 1,
                });
            }
            if (channel.scale) {
                this.#scaleResources.addScaleUniforms(layout, name, channel);
            }
        }

        for (const [name, config] of Object.entries(this.#scalarSlots)) {
            layout.push({
                name: scalarSlotUniformName(name),
                type: config.type,
                components: 1,
            });
        }

        this.#selectionResources.addSelectionUniforms(layout);
        this.#uniformLayout = layout.concat(this.getExtraUniformLayout());
        if (this.#uniformLayout.length === 0) {
            // WebGPU does not allow empty uniform buffers; keep a dummy entry.
            this.#uniformLayout.push({
                name: "dummy",
                type: "f32",
                components: 1,
            });
        }
        this._uniformBufferState = new UniformBuffer(this.#uniformLayout);
    }

    /**
     * @returns {void}
     */
    #initializeUniforms() {
        for (const [name, channel] of Object.entries(this._channels)) {
            if (channel.scale) {
                const updater = this.#scaleResources.initializeScale(
                    name,
                    channel
                );
                updater?.updateDomain(
                    channel.scale.domain,
                    channel.scale.gapDomain
                );
                const rangeValue =
                    channel.scale.range ?? this.getDefaultScaleRange(name);
                if (rangeValue !== undefined) {
                    updater?.updateRange(rangeValue);
                }
            }
            if (isValueChannelConfig(channel) && channel.dynamic) {
                this._setUniformValue(`u_${name}`, channel.value);
            }
        }
        this._initializeExtraUniforms();
    }

    /**
     * Initialize non-channel uniforms after the main uniform buffer is ready.
     *
     * @returns {void}
     * @protected
     */
    _initializeExtraUniforms() {}

    /**
     * @param {string} name
     * @param {number|ArrayLike<number>|Array<number|number[]>} value
     * @returns {void}
     * @internal
     */
    _setUniformValue(name, value) {
        this._uniformBufferState?.setValue(name, value);
    }

    /**
     * @returns {void}
     * @protected
     */
    _writeUniforms() {
        if (
            !this._uniformBufferState ||
            this._uniformBufferState.byteLength === 0
        ) {
            return;
        }
        // Single uniform buffer update keeps GPU bindings stable.
        this.device.queue.writeBuffer(
            this.#uniformBuffer,
            0,
            this._uniformBufferState.data
        );
    }
    // Uniform packing lives in utils/uniformBuffer.js.

    /**
     * @param {import("../../../index.d.ts").RenderPassState} state
     * @param {import("../../../index.d.ts").ProgramDrawOptions} options
     */
    prepareDraw(state, options) {
        state.setPipeline(
            this.#getPipeline(
                options.sampleCount,
                !!options.placement?.clipMode,
                options.sampleCount === 4 && this.opaque
            )
        );
        state.setBindGroup(1, this.#bindGroup);
    }

    /**
     * @param {import("../../../index.d.ts").RenderPassState} state
     */
    preparePick(state) {
        state.setPipeline(this.#getPickPipeline());
        state.setBindGroup(1, this.#bindGroup);
    }

    /**
     * @param {GPURenderPassEncoder} pass
     * @param {import("../../../index.d.ts").ProgramDrawOptions} options
     */
    draw(pass, options) {
        pass.draw(
            this.verticesPerInstance,
            options.instanceCount,
            0,
            options.firstInstance
        );
    }

    destroy() {
        if (this.#destroyed) {
            return;
        }
        this.#destroyed = true;
        this._orderCompaction?.destroy();
        this.#uniformBuffer.destroy();
        this._seriesBuffers.destroy();
        this.#scaleResources.destroy();
        for (const [name, buffer] of this._extraBuffers) {
            if (!this._borrowedExtraBuffers.has(name)) {
                buffer.destroy();
            }
        }
        this._extraBuffers.clear();
        for (const [name, { texture }] of this._extraTextures) {
            if (!this._borrowedExtraTextures.has(name)) {
                texture.destroy();
            }
        }
        this._extraTextures.clear();
    }

    /**
     * @returns {void}
     * @internal
     */
    _assertAlive() {
        this.renderer._assertAlive();
        if (this.#destroyed) {
            throw new Error(`${this.constructor.name} has been destroyed.`);
        }
    }
    // Type guards live in src/types.js to keep runtime checks consistent across modules.
}

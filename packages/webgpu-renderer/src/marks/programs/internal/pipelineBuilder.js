import {
    globalBindings,
    placementBindings,
    validateBindingCounts,
} from "../../../utils/bindingLimits.js";
import { buildMarkShader } from "../../shaders/markShaderBuilder.js";
import { gpuLabel, RENDERER_GPU_OWNER } from "../../../utils/gpuLabel.js";

/**
 * @typedef {object} PipelineBuildParams
 * @property {GPUDevice} device
 * @property {import("./programTemplateCache.js").ProgramTemplateCache} cache
 * @property {GPUBindGroupLayout} globalBindGroupLayout
 * @property {GPUTextureFormat} format
 * @property {GPUTextureFormat} pickFormat
 * @property {import("../../shaders/channelIR.js").CompiledMarkChannels} compiledChannels
 * @property {Array<{ name: string, type: import("../../../types.js").ScalarType, components: 1|2|4, arrayLength?: number }>} uniformLayout
 * @property {string} shaderBody
 * @property {boolean} [usesPickingEnabledInVertex] Whether the vertex shader uses the pickingEnabled WGSL override.
 * @property {typeof import("./orderCompaction.js").OrderCompaction} [orderCompaction]
 * @property {Map<string, import("./packedSeriesLayout.js").PackedSeriesLayoutEntry>} [packedSeriesLayout]
 * @property {PipelineBuildParams["packedSeriesLayout"]} [localSeriesFallback]
 * @property {Array<{ name: string, type: import("../../../index.d.ts").SelectionType, targets?: Array<{ input: string, secondaryInput?: string, hitTest?: "intersects"|"encloses"|"endpoints", scalarType?: import("../../../types.js").ScalarType, secondaryScalarType?: import("../../../types.js").ScalarType }> }>} [selectionDefs]
 * @property {import("../../../index.d.ts").VisibilityPredicate} [visibleWhen]
 * @property {import("../../../index.d.ts").MarkOrder} [order]
 * @property {Record<string, import("../../../index.d.ts").ScalarSlotConfig>} [scalarSlots]
 * @property {import("../../shaders/markShaderBuilder.js").ExtraResourceDef[]} [extraResources]
 * @property {GPUPrimitiveTopology} [primitiveTopology]
 * @property {GPUBindGroupLayout} [placementBindGroupLayout]
 * @property {import("../../../index.d.ts").MarkConfig["placementIndex"]} [placementIndex]
 * @property {string} label
 *
 * @typedef {object} ProgramTemplate
 * @property {GPUBindGroupLayout} bindGroupLayout
 * @property {(sampleCount: 1 | 4) => GPURenderPipeline} getPipeline
 * @property {() => GPURenderPipeline} getPickPipeline
 * @property {() => import("./orderCompaction.js").OrderCompactionPipelines} [getOrderCompactionPipelines]
 * @property {{ id: number, firstBorrowerLabel: string, borrowerLabels: Set<string> }} diagnostics
 *
 * @typedef {ProgramTemplate & { resourceLayout: import("../../shaders/markShaderBuilder.js").ResourceLayoutEntry[], usesSharedSeries: boolean }} PipelineBuildResult
 */

/**
 * @param {GPUBindGroupLayoutEntry[]} resourceBindings
 * @param {GPUTextureFormat} format
 * @param {GPUTextureFormat} pickFormat
 * @param {GPUPrimitiveTopology} primitiveTopology
 * @param {boolean} usesPlacementLayout
 * @param {boolean} usesPickingEnabledInVertex
 * @returns {string}
 */
function createDescriptorKey(
    resourceBindings,
    format,
    pickFormat,
    primitiveTopology,
    usesPlacementLayout,
    usesPickingEnabledInVertex
) {
    return JSON.stringify([
        resourceBindings,
        format,
        pickFormat,
        primitiveTopology,
        usesPlacementLayout,
        usesPickingEnabledInVertex,
    ]);
}

/**
 * Build the shared shader resources and both render pipelines for a mark.
 *
 * @param {PipelineBuildParams} params
 * @returns {PipelineBuildResult}
 */
export function buildPipelines({
    device,
    cache,
    globalBindGroupLayout,
    format,
    pickFormat,
    compiledChannels,
    uniformLayout,
    shaderBody,
    usesPickingEnabledInVertex = false,
    orderCompaction,
    packedSeriesLayout,
    localSeriesFallback,
    selectionDefs,
    visibleWhen,
    order,
    scalarSlots = {},
    extraResources,
    primitiveTopology = "triangle-list",
    placementBindGroupLayout,
    placementIndex,
    label,
}) {
    const usesPlacementLayout = Boolean(
        placementIndex && placementBindGroupLayout
    );
    /** @param {PipelineBuildParams["packedSeriesLayout"]} layout */
    const describe = (layout) => {
        const shader = buildMarkShader({
            compiledChannels,
            uniformLayout,
            shaderBody,
            packedSeriesLayout: layout,
            selectionDefs,
            visibleWhen,
            order,
            scalarSlots,
            extraResources,
            placementIndex,
        });
        const markBindings = [
            {
                entry: {
                    binding: 0,
                    visibility: 3,
                    buffer: { type: /** @type {const} */ ("uniform") },
                },
                name: "mark uniforms",
            },
            ...shader.resourceBindings.map((entry, index) => ({
                entry,
                name:
                    shader.resourceLayout[index].role +
                    " " +
                    shader.resourceLayout[index].name,
            })),
        ];
        const entries = markBindings.map(({ entry }) => entry);
        const compaction =
            !placementIndex &&
            orderCompaction?.supportsLayout(device.limits, entries)
                ? orderCompaction
                : undefined;
        return { ...shader, markBindings, entries, compaction };
    };

    /** @param {ReturnType<typeof describe>} layout */
    const validate = ({ markBindings, entries, compaction }) => {
        if (compaction) {
            for (const entry of entries) entry.visibility |= 4;
        }
        validateBindingCounts(
            device,
            [
                globalBindings.map((entry) => ({
                    entry,
                    name: "global uniforms",
                })),
                markBindings,
                ...(usesPlacementLayout
                    ? [
                          placementBindings.map((entry) => ({
                              entry,
                              name: "placement rectangles",
                          })),
                      ]
                    : []),
            ],
            label
        );
    };

    let plan = describe(packedSeriesLayout);
    if (localSeriesFallback) {
        try {
            validate(plan);
        } catch {
            plan = describe(localSeriesFallback);
        }

        // Preserve the existing compute path when the extra storage binding
        // consumes a slot reserved for compaction scratch.
        if (
            !plan.compaction &&
            orderCompaction &&
            plan.resourceLayout.some(({ role }) => role === "sharedSeries") &&
            plan.resourceLayout.some(({ role }) => role === "series")
        ) {
            const local = describe(localSeriesFallback);
            if (local.compaction) plan = local;
        }
    }
    validate(plan);
    const {
        shaderCode,
        resourceBindings,
        resourceLayout,
        entries,
        compaction,
    } = plan;

    const descriptorKey = createDescriptorKey(
        resourceBindings,
        format,
        pickFormat,
        primitiveTopology,
        usesPlacementLayout,
        usesPickingEnabledInVertex
    );

    const code = compaction
        ? shaderCode + compaction.shader(!!order)
        : shaderCode;
    const template = cache.getOrCreate(code, descriptorKey, (id) => {
        const diagnostics = {
            id,
            firstBorrowerLabel: label,
            borrowerLabels: new Set([label]),
        };
        const labelOwner =
            `${RENDERER_GPU_OWNER} program template #${id} ` +
            `(first used by ${label})`;
        const bindGroupLayout = device.createBindGroupLayout({
            label: gpuLabel(labelOwner, "bind group layout"),
            entries,
        });

        const module = device.createShaderModule({
            label: gpuLabel(labelOwner, "shader"),
            code,
        });
        // Match WebGL helper behavior: premultiplied alpha blending.
        /** @type {GPUBlendState} */
        const blendState = {
            color: {
                srcFactor: "one",
                dstFactor: "one-minus-src-alpha",
                operation: "add",
            },
            alpha: {
                srcFactor: "one",
                dstFactor: "one-minus-src-alpha",
                operation: "add",
            },
        };
        const bindGroupLayouts = [globalBindGroupLayout, bindGroupLayout];
        if (usesPlacementLayout)
            bindGroupLayouts.push(placementBindGroupLayout);
        /** @type {GPURenderPipelineDescriptor} */
        const common = {
            layout: device.createPipelineLayout({
                label: gpuLabel(labelOwner, "pipeline layout"),
                bindGroupLayouts,
            }),
            vertex: {
                module,
                entryPoint: "vs_main",
            },
            primitive: {
                topology: primitiveTopology,
            },
            fragment: {
                module,
                entryPoint: "fs_main",
                targets: [{ format, blend: blendState }],
            },
        };
        /** @type {Map<1 | 4, GPURenderPipeline>} */
        const pipelines = new Map();
        /** @param {1 | 4} sampleCount */
        const getPipeline = (sampleCount) => {
            let pipeline = pipelines.get(sampleCount);
            if (!pipeline) {
                pipeline = device.createRenderPipeline({
                    label: gpuLabel(
                        labelOwner,
                        sampleCount == 1
                            ? "render pipeline"
                            : `${sampleCount}x render pipeline`
                    ),
                    ...common,
                    multisample: { count: sampleCount },
                });
                pipelines.set(sampleCount, pipeline);
            }
            return pipeline;
        };
        /** @type {GPURenderPipeline | undefined} */
        let pickPipeline;
        /** @param {GPUPipelineLayout | "auto"} layout @param {string} entryPoint */
        const createPick = (layout, entryPoint) => {
            // Safari fails native compilation when a stage receives an unused
            // specialization constant. All pick fragments use it, but vertex
            // geometry/culling only needs it for some marks.
            const constants = usesPickingEnabledInVertex
                ? { pickingEnabled: 1 }
                : undefined;
            return device.createRenderPipeline({
                label: gpuLabel(
                    labelOwner,
                    entryPoint === "vs_main"
                        ? "picking pipeline"
                        : "compacted picking pipeline"
                ),
                ...common,
                layout,
                vertex: { ...common.vertex, entryPoint, constants },
                fragment: {
                    module,
                    constants: { pickingEnabled: 1 },
                    entryPoint: "fs_pick",
                    targets: [
                        {
                            format: pickFormat,
                        },
                    ],
                },
            });
        };
        const getPickPipeline = () =>
            (pickPipeline ??= createPick(common.layout, "vs_main"));
        /** @type {import("./orderCompaction.js").OrderCompactionPipelines | undefined} */
        let orderPipelines;
        return {
            bindGroupLayout,
            getPipeline,
            getPickPipeline,
            getOrderCompactionPipelines: compaction
                ? () =>
                      (orderPipelines ??= compaction.createPipelines(
                          device,
                          labelOwner,
                          bindGroupLayouts,
                          common,
                          createPick
                      ))
                : undefined,
            diagnostics,
        };
    });
    template.diagnostics.borrowerLabels.add(label);
    const immutableResourceLayout = resourceLayout.map((entry) =>
        Object.freeze({ ...entry })
    );
    Object.freeze(immutableResourceLayout);

    return {
        ...template,
        resourceLayout: immutableResourceLayout,
        usesSharedSeries: resourceLayout.some(
            ({ role }) => role === "sharedSeries"
        ),
    };
}

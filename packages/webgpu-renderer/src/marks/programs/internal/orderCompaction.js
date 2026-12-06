import { gpuLabel } from "../../../utils/gpuLabel.js";
import { globalUniformByteSize } from "../../../utils/bindingLimits.js";

const WORKGROUP_SIZE = 256;

// A conservative heuristic to amortize the compute dispatches and scratch
// buffer traffic. The break-even point depends on the GPU and workload.
const MIN_COMPACTION_INSTANCES = 100_000;

const COMPUTE_BINDINGS = Array.from({ length: 4 }, (_, binding) => ({
    binding,
    visibility: 4,
    buffer: { type: /** @type {const} */ ("storage") },
}));

/**
 * Test visibility once per point before expanding quads. Scan and scatter
 * preserve paint order within each partition for blending and picking. Use a
 * single partition for visibility and two for conditional paint ordering.
 * @param {boolean} ordered
 */
const compactionShader = (ordered) => /* wgsl */ `
@group(2) @binding(0) var<storage, read_write> orderRanks: array<u32>;
@group(2) @binding(1) var<storage, read_write> orderGroups: array<vec2<u32>>;
@group(2) @binding(2) var<storage, read_write> orderOutput: array<u32>;
@group(2) @binding(3) var<storage, read_write> orderDraw: array<u32, 4>;
@group(2) @binding(4) var<storage, read> orderedRows: array<u32>;

var<workgroup> orderPrefix: array<vec2<u32>, ${WORKGROUP_SIZE}>;

fn scanOrderCounts(lane: u32, width: u32, count: vec2<u32>) -> vec2<u32> {
    orderPrefix[lane] = count;
    workgroupBarrier();
    for (var distance = 1u; distance < width; distance *= 2u) {
        var previous = vec2<u32>(0u);
        if (lane >= distance) { previous = orderPrefix[lane - distance]; }
        workgroupBarrier();
        orderPrefix[lane] += previous;
        workgroupBarrier();
    }
    return orderPrefix[lane];
}

@compute @workgroup_size(${WORKGROUP_SIZE})
fn classifyOrder(@builtin(global_invocation_id) global: vec3<u32>,
                 @builtin(workgroup_id) group: vec3<u32>,
                 @builtin(local_invocation_index) lane: u32) {
    let i = global.x;
    var bucket = 0u;
    // Keep a device pixel of headroom for rounding differences between stages.
    // The vertex shader still tests the quad for its specific pass.
    if (i < arrayLength(&orderRanks) &&
        ${ordered ? "isInstanceVisibleUnordered" : "isInstanceVisible"}(i) &&
        ((globals.cullByVisibleRange.x <= 0.5 && globals.cullByVisibleRange.y <= 0.5) ||
            !isOutsideVisibleRangePadded(pointCenter(i), pointCullRadius(i) + 1.0 / globals.dpr))) {
        bucket = 1u;
        ${
            ordered
                ? /* wgsl */ `if (globals.orderPass != 0u) {
            let matches = isInstanceOrderMatch(i);
            bucket = select(2u, 1u, matches == (globals.orderPass == 1u));
        }`
                : ""
        }
    }
    let count = vec2<u32>(u32(bucket == 1u), u32(bucket == 2u));
    let sum = scanOrderCounts(lane, ${WORKGROUP_SIZE}u, count);
    if (lane == ${WORKGROUP_SIZE - 1}u) { orderGroups[group.x] = sum; }
    if (i < arrayLength(&orderRanks)) {
        let rank = select(sum.x - count.x, sum.y - count.y, bucket == 2u);
        orderRanks[i] = (bucket << 30u) | rank;
    }
}

@compute @workgroup_size(128)
fn scanOrderGroups(@builtin(local_invocation_index) lane: u32) {
    let groupsPerLane = (arrayLength(&orderGroups) + 127u) / 128u;
    let first = lane * groupsPerLane;
    let last = min(first + groupsPerLane, arrayLength(&orderGroups));
    var count = vec2<u32>(0u);
    // Each lane owns a disjoint slice and can replace counts with local offsets.
    for (var i = first; i < last; i++) {
        let groupCount = orderGroups[i];
        orderGroups[i] = count;
        count += groupCount;
    }
    let before = scanOrderCounts(lane, 128u, count) - count;
    let total = orderPrefix[127u];
    for (var i = first; i < last; i++) {
        orderGroups[i] += before + vec2<u32>(0u, total.x);
    }
    if (lane == 0u) {
        orderDraw = array<u32, 4>(4u, total.x + total.y, 0u, 0u);
    }
}

@compute @workgroup_size(${WORKGROUP_SIZE})
fn scatterOrder(@builtin(global_invocation_id) global: vec3<u32>,
                @builtin(workgroup_id) group: vec3<u32>) {
    let i = global.x;
    if (i >= arrayLength(&orderRanks)) { return; }
    let rank = orderRanks[i];
    let bucket = rank >> 30u;
    if (bucket == 0u) { return; }
    let offsets = orderGroups[group.x];
    let offset = select(offsets.x, offsets.y, bucket == 2u);
    orderOutput[offset + (rank & 0x3fffffffu)] = i;
}

@vertex
fn vs_compacted(@builtin(vertex_index) v: u32, @builtin(instance_index) index: u32) -> VSOut {
    return pointVertex(v, orderedRows[index]);
}
`;

/** @param {GPUSupportedLimits} limits @param {GPUBindGroupLayoutEntry[]} entries */
function supportsLayout(limits, entries) {
    if (entries.some((entry) => !entry.buffer)) return false;
    const uniforms = entries.filter(
        (entry) => entry.buffer.type === "uniform"
    ).length;
    return (
        limits.maxBindGroups >= 3 &&
        limits.maxBindingsPerBindGroup >= 5 &&
        limits.maxUniformBuffersPerShaderStage >= uniforms + 1 &&
        limits.maxStorageBuffersPerShaderStage >=
            entries.length - uniforms + 4 &&
        limits.maxComputeInvocationsPerWorkgroup >= WORKGROUP_SIZE &&
        limits.maxComputeWorkgroupSizeX >= WORKGROUP_SIZE &&
        limits.maxComputeWorkgroupStorageSize >= WORKGROUP_SIZE * 8
    );
}

/**
 * @param {GPUDevice} device
 * @param {string} label
 * @param {GPUBindGroupLayout[]} layouts
 * @param {GPURenderPipelineDescriptor} drawDescriptor
 * @param {(layout: GPUPipelineLayout, entryPoint: string) => GPURenderPipeline} createPick
 */
function createPipelines(device, label, layouts, drawDescriptor, createPick) {
    const scratch = device.createBindGroupLayout({ entries: COMPUTE_BINDINGS });
    const rows = device.createBindGroupLayout({
        entries: [
            {
                binding: 4,
                visibility: 1,
                buffer: { type: "read-only-storage" },
            },
        ],
    });
    const computeLayout = device.createPipelineLayout({
        bindGroupLayouts: [...layouts, scratch],
    });
    const compute = ["classifyOrder", "scanOrderGroups", "scatterOrder"].map(
        (entryPoint) =>
            device.createComputePipeline({
                label: gpuLabel(label, entryPoint),
                layout: computeLayout,
                compute: { module: drawDescriptor.vertex.module, entryPoint },
            })
    );
    const renderLayout = device.createPipelineLayout({
        bindGroupLayouts: [...layouts, rows],
    });
    const render = device.createRenderPipeline({
        ...drawDescriptor,
        label: gpuLabel(label, "compacted order pipeline"),
        layout: renderLayout,
        vertex: { ...drawDescriptor.vertex, entryPoint: "vs_compacted" },
    });
    /** @type {GPURenderPipeline | undefined} */
    let pick;
    return {
        scratch,
        rows,
        compute,
        render,
        getPick: () => (pick ??= createPick(renderLayout, "vs_compacted")),
    };
}

/** @typedef {ReturnType<typeof createPipelines>} OrderCompactionPipelines */

/** Per-mark resources for one complete, single-occurrence draw. */
export class OrderCompaction {
    static shader = compactionShader;
    static supportsLayout = supportsLayout;
    static createPipelines = createPipelines;

    /** @type {GPUBuffer[]} */
    #buffers = [];

    /** @type {GPUBindGroup} */
    #scratch;

    /** @type {GPUBindGroup} */
    #rows;

    /** @type {OrderCompactionPipelines} */
    #pipelines;

    #boundCount = 0;
    #cached = false;
    #globals = new Uint32Array(globalUniformByteSize / 4);

    /**
     * @param {GPUDevice} device
     * @param {string} label
     * @param {() => OrderCompactionPipelines} getPipelines
     * @param {() => GPUBindGroup} getMarkBindGroup
     */
    constructor(device, label, getPipelines, getMarkBindGroup) {
        this.device = device;
        this.label = label;
        this.getPipelines = getPipelines;
        this.getMarkBindGroup = getMarkBindGroup;
    }

    /** @param {number} count */
    supportsCount(count) {
        const limits = this.device.limits;
        return (
            count >= MIN_COMPACTION_INSTANCES &&
            count * 4 <=
                Math.min(
                    limits.maxBufferSize,
                    limits.maxStorageBufferBindingSize
                ) &&
            Math.ceil(count / WORKGROUP_SIZE) <=
                limits.maxComputeWorkgroupsPerDimension
        );
    }

    /** @param {number} count @param {number} groups */
    #prepare(count, groups) {
        if (this.#boundCount === count) return;
        const { device, label } = this;
        this.#pipelines ??= this.getPipelines();
        const sizes = [count * 4, groups * 8, count * 4, 16];
        if (!this.#buffers.length || this.#buffers[0].size < sizes[0]) {
            this.destroy();
            this.#buffers = sizes.map((size, binding) =>
                device.createBuffer({
                    label: gpuLabel(
                        label,
                        [
                            "order ranks",
                            "order groups",
                            "ordered rows",
                            "order draw arguments",
                        ][binding]
                    ),
                    size,
                    usage:
                        GPUBufferUsage.STORAGE |
                        (binding === 3 ? GPUBufferUsage.INDIRECT : 0),
                })
            );
            this.#rows = device.createBindGroup({
                layout: this.#pipelines.rows,
                entries: [
                    { binding: 4, resource: { buffer: this.#buffers[2] } },
                ],
            });
        }
        this.#scratch = device.createBindGroup({
            layout: this.#pipelines.scratch,
            entries: this.#buffers.map((buffer, binding) => ({
                binding,
                resource: { buffer, size: sizes[binding] },
            })),
        });
        this.#boundCount = count;
    }

    /** @param {number} count @param {Uint32Array} words @param {number} offset In bytes. */
    needsEncode(count, words, offset) {
        // The same staged inputs let drawing and picking share a list. A new
        // viewport, DPR, or partition order changes these words. Changes to
        // retained mark data and uniforms invalidate the list separately.
        return (
            !this.#cached ||
            this.#boundCount !== count ||
            this.#globals.some((word, i) => word !== words[offset / 4 + i])
        );
    }

    /** @param {GPUComputePassEncoder} pass @param {GPUBindGroup} globals @param {number} offset @param {number} count @param {Uint32Array} words */
    encode(pass, globals, offset, count, words) {
        const groups = Math.ceil(count / WORKGROUP_SIZE);
        this.#prepare(count, groups);
        this.invalidate();
        this.#globals.set(
            words.subarray(offset / 4, offset / 4 + this.#globals.length)
        );
        pass.setBindGroup(0, globals, [offset]);
        pass.setBindGroup(1, this.getMarkBindGroup());
        pass.setBindGroup(2, this.#scratch);
        for (const [index, pipeline] of this.#pipelines.compute.entries()) {
            pass.setPipeline(pipeline);
            pass.dispatchWorkgroups(index === 1 ? 1 : groups);
        }
    }

    commit() {
        this.#cached = true;
    }

    invalidate() {
        this.#cached = false;
    }

    /** @param {import("../../../index.d.ts").RenderPassState} state @param {GPURenderPassEncoder} pass @param {boolean} picking */
    draw(state, pass, picking) {
        state.setPipeline(
            picking ? this.#pipelines.getPick() : this.#pipelines.render
        );
        state.setBindGroup(1, this.getMarkBindGroup());
        state.setBindGroup(2, this.#rows);
        pass.drawIndirect(this.#buffers[3], 0);
    }

    destroy() {
        this.invalidate();
        for (const buffer of this.#buffers) buffer.destroy();
        this.#buffers = [];
        this.#boundCount = 0;
    }
}

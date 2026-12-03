import { mockGpuLimits } from "../../../testUtils/mockRenderer.js";
import { describe, expect, it, vi } from "vitest";

import { SelectionResourceManager as DefinedSelectionResourceManager } from "./selectionResources.js";
import { analyzeTestChannels } from "../../../../testUtils/scaleDefinitions.js";
import { HASH_EMPTY_KEY, hash32 } from "../../../utils/hashTable.js";
import { packHighPrecisionU32 } from "../../../utils/highPrecision.js";
import { UniformBuffer } from "../../../utils/uniformBuffer.js";
import {
    intervalSelectionActiveName,
    intervalSelectionBoundsName,
    SELECTION_BUFFER_PREFIX,
} from "../../../wgsl/prefixes.js";

class SelectionResourceManager extends DefinedSelectionResourceManager {
    /** @param {string} name */
    selection(name) {
        const def = this.selectionDefs.find((def) => def.name === name);
        if (!def) throw new Error("Unknown fixture selection: " + name);
        return def;
    }

    /**
     * @param {Omit<ConstructorParameters<typeof DefinedSelectionResourceManager>[0], "analysisByChannel">} params
     */
    constructor(params) {
        super({
            ...params,
            analysisByChannel: analyzeTestChannels(params.channels),
        });
    }
}

/**
 * @param {Array<{ component?: string, input: string, secondaryInput?: string, hitTest?: "intersects"|"encloses"|"endpoints" }>} targets
 */
function makeIntervalChannels(targets) {
    return /** @type {Record<string, import("../../../index.d.ts").ChannelConfigResolved>} */ (
        /** @type {unknown} */ ({
            x: {
                data: new Float32Array([0, 1]),
                type: "f32",
                components: 1,
            },
            x2: {
                data: new Float32Array([1, 2]),
                type: "f32",
                components: 1,
            },
            y: {
                data: new Uint32Array([0, 1]),
                type: "u32",
                components: 1,
            },
            z: {
                data: new Int32Array([0, 1]),
                type: "i32",
                components: 1,
            },
            vec: {
                data: new Float32Array([0, 1, 2, 3]),
                type: "f32",
                components: 2,
            },
            fill: {
                value: 0,
                type: "f32",
                components: 1,
                conditions: [
                    {
                        when: {
                            selection: "brush",
                            type: "interval",
                            projections: targets.map((target) => ({
                                component: target.component ?? target.input,
                                ...target,
                            })),
                        },
                        value: 1,
                    },
                ],
            },
        })
    );
}

function makeMultiChannels() {
    return /** @type {Record<string, import("../../../index.d.ts").ChannelConfigResolved>} */ (
        /** @type {unknown} */ ({
            uniqueId: {
                data: new Uint32Array([0]),
                type: "u32",
                components: 1,
            },
            fill: {
                value: [0, 0, 0, 1],
                type: "f32",
                components: 4,
                conditions: [
                    {
                        when: { selection: "chosen", type: "multi" },
                        channel: {
                            value: [1, 0, 0, 1],
                            type: "f32",
                            components: 4,
                        },
                        channelName: "fill__cond0",
                    },
                ],
            },
            fill__cond0: {
                value: [1, 0, 0, 1],
                type: "f32",
                components: 4,
            },
        })
    );
}

function createDevice() {
    return /** @type {GPUDevice} */ (
        /** @type {unknown} */ ({
            limits: mockGpuLimits,
            createBuffer: (/** @type {GPUBufferDescriptor} */ { size }) => ({
                size,
                destroy: vi.fn(),
            }),
            queue: { writeBuffer: vi.fn() },
        })
    );
}

/**
 * Matches the shader's lookup using the storage buffer's full capacity.
 *
 * @param {Uint32Array} table
 * @param {number} key
 */
function contains(table, key) {
    const capacity = table.length / 2;
    const mask = capacity - 1;
    let index = hash32(key) & mask;
    for (let probe = 0; probe < capacity; probe += 1) {
        const entryKey = table[index * 2];
        if (entryKey === key) {
            return true;
        }
        if (entryKey === HASH_EMPTY_KEY) {
            return false;
        }
        index = (index + 1) & mask;
    }
    return false;
}

describe("SelectionResourceManager", () => {
    it("binds integer sets to explicit scalar inputs and rejects incompatible bindings", () => {
        const channels = makeMultiChannels();
        delete channels.uniqueId;
        channels.group = {
            data: new Uint32Array([0]),
            type: "u32",
            components: 1,
        };
        channels.fill.conditions[0].when = {
            selection: "chosen",
            type: "multi",
            input: "group",
        };
        const create = () =>
            new SelectionResourceManager({
                device: createDevice(),
                channels,
                setUniformValue: vi.fn(),
            });
        expect(create().selectionDefs[0].input).toBe("group");

        channels.group = {
            data: new Float32Array([0]),
            type: "f32",
            components: 1,
        };
        expect(create).toThrow(/scalar u32/);
        delete channels.group;
        expect(create).toThrow(/unknown input/);
    });

    it("discovers every leaf of a selection union once", () => {
        const channels = /** @type {any} */ ({
            uniqueId: { value: 1, type: "u32", components: 1 },
            x: { data: new Float32Array([0]), type: "f32", components: 1 },
            fill: {
                value: 0,
                type: "f32",
                components: 1,
                conditions: [
                    {
                        when: {
                            any: [
                                { selection: "a", type: "single" },
                                {
                                    selection: "b",
                                    type: "interval",
                                    projections: [
                                        { component: "x", input: "x" },
                                    ],
                                },
                                { selection: "a", type: "single" },
                            ],
                        },
                        value: 1,
                    },
                ],
            },
        });
        const manager = new SelectionResourceManager({
            channels,
            device: createDevice(),
            setUniformValue: vi.fn(),
        });

        expect(manager.selectionDefs.map(({ name }) => name)).toEqual([
            "a",
            "b",
        ]);
    });

    it("discovers unions used only in a visibility tree", () => {
        const channels = makeIntervalChannels([{ input: "x" }]);
        // No channel condition may supply the visibility predicate's resources.
        delete channels.fill.conditions;
        channels.uniqueId = { value: 1, type: "u32", components: 1 };
        const manager = new SelectionResourceManager({
            device: createDevice(),
            channels,
            visibleWhen: {
                any: [
                    {
                        any: [
                            { selection: "picked", type: "multi" },
                            {
                                selection: "brush",
                                type: "interval",
                                projections: [{ component: "x", input: "x" }],
                            },
                        ],
                    },
                ],
            },
            setUniformValue: vi.fn(),
        });

        expect(manager.selectionDefs.map(({ name }) => name)).toEqual([
            "picked",
            "brush",
        ]);
        expect(manager.selectionDefs[1].projections).toEqual([
            {
                component: "x",
                input: "x",
                hitTest: "intersects",
                scalarType: "f32",
                inputComponents: 1,
            },
        ]);
    });

    it("caches activity for the selections referenced by order", () => {
        const channels = makeIntervalChannels([{ input: "x" }, { input: "y" }]);
        channels.uniqueId = { value: 1, type: "u32", components: 1 };
        channels.fill.conditions = [
            {
                when: { selection: "unrelated", type: "single" },
                value: 1,
            },
            {
                when: {
                    selection: "brush",
                    type: "interval",
                    projections: [
                        { component: "x", input: "x" },
                        { component: "y", input: "y" },
                    ],
                },
                value: 1,
            },
        ];
        const manager = new SelectionResourceManager({
            device: createDevice(),
            channels,
            order: /** @type {any} */ ({
                when: {
                    any: [
                        { selection: "picked", type: "single" },
                        { selection: "chosen", type: "multi" },
                        {
                            selection: "brush",
                            type: "interval",
                            projections: [
                                { component: "x", input: "x" },
                                { component: "y", input: "y" },
                            ],
                        },
                    ],
                },
                matching: "last",
            }),
            setUniformValue: vi.fn(),
        });
        const extraBuffers = new Map();
        manager.initializeSelections(extraBuffers);

        manager.updateSelection(
            manager.selection("unrelated"),
            1,
            extraBuffers
        );
        expect(manager.orderActive).toBe(false);

        manager.updateSelection(manager.selection("picked"), 1, extraBuffers);
        manager.updateSelection(
            manager.selection("chosen"),
            new Uint32Array([2]),
            extraBuffers
        );
        expect(manager.orderActive).toBe(true);

        manager.updateSelection(manager.selection("picked"), 0, extraBuffers);
        expect(manager.orderActive).toBe(true);

        manager.updateSelection(
            manager.selection("chosen"),
            new Uint32Array(),
            extraBuffers
        );
        expect(manager.orderActive).toBe(false);
        manager.updateSelection(
            manager.selection("brush"),
            { x: [0, 1] },
            extraBuffers
        );
        expect(manager.orderActive).toBe(false);
        manager.updateSelection(
            manager.selection("brush"),
            { x: [0, 1], y: [0, 1] },
            extraBuffers
        );
        expect(manager.orderActive).toBe(true);
        manager.updateSelection(manager.selection("brush"), {}, extraBuffers);
        expect(manager.orderActive).toBe(false);
    });

    it("discovers visibility-only and shared interval selections", () => {
        const visibleWhen =
            /** @type {import("../../../index.d.ts").VisibilityPredicate} */ ({
                selection: "brush",
                type: "interval",
                projections: [{ component: "x", input: "x" }],
            });
        const manager = new SelectionResourceManager({
            device: createDevice(),
            channels: makeIntervalChannels([{ input: "x" }]),
            visibleWhen,
            setUniformValue: vi.fn(),
        });

        expect(manager.selectionDefs).toHaveLength(1);
        expect(manager.selectionDefs[0].projections).toEqual([
            {
                component: "x",
                input: "x",
                hitTest: "intersects",
                scalarType: "f32",
                inputComponents: 1,
            },
        ]);
    });

    it("rejects conflicting visibility-only selection declarations", () => {
        expect(
            () =>
                new SelectionResourceManager({
                    device: createDevice(),
                    channels: makeIntervalChannels([{ input: "x" }]),
                    visibleWhen: {
                        selection: "brush",
                        type: "interval",
                        projections: [{ component: "x", input: "y" }],
                    },
                    setUniformValue: vi.fn(),
                })
        ).toThrow("uses incompatible comparison types");
    });

    it("allocates independently typed fields for an N-target interval", () => {
        const setUniformValue = vi.fn();
        const manager = new SelectionResourceManager({
            device: createDevice(),
            channels: makeIntervalChannels([
                { input: "x" },
                { input: "y" },
                { input: "z" },
            ]),
            setUniformValue,
        });
        const layout =
            /** @type {Array<{ name: string, type: import("../../../types.js").ScalarType, components: 1|2|4 }>} */ ([]);

        manager.addSelectionUniforms(layout);

        expect(layout).toEqual([
            {
                name: intervalSelectionActiveName("brush", 0),
                type: "u32",
                components: 1,
            },
            {
                name: intervalSelectionBoundsName("brush", 0),
                type: "f32",
                components: 2,
            },
            {
                name: intervalSelectionActiveName("brush", 1),
                type: "u32",
                components: 1,
            },
            {
                name: intervalSelectionBoundsName("brush", 1),
                type: "u32",
                components: 2,
            },
            {
                name: intervalSelectionActiveName("brush", 2),
                type: "u32",
                components: 1,
            },
            {
                name: intervalSelectionBoundsName("brush", 2),
                type: "i32",
                components: 2,
            },
        ]);

        const extraBuffers = new Map();
        manager.initializeSelections(extraBuffers);
        expect(setUniformValue).toHaveBeenCalledWith(
            intervalSelectionActiveName("brush", 0),
            0
        );
        expect(setUniformValue).toHaveBeenCalledWith(
            intervalSelectionBoundsName("brush", 2),
            [0, 0]
        );
    });

    it("updates all interval targets atomically without a rebind", () => {
        const setUniformValue = vi.fn();
        const manager = new SelectionResourceManager({
            device: createDevice(),
            channels: makeIntervalChannels([{ input: "x" }, { input: "y" }]),
            setUniformValue,
        });
        manager.addSelectionUniforms([]);
        manager.initializeSelections(new Map());
        setUniformValue.mockClear();

        expect(
            manager.updateSelection(
                manager.selection("brush"),
                { x: [4, 1], y: null },
                new Map()
            )
        ).toBe(false);

        expect(setUniformValue).toHaveBeenCalledTimes(4);
        expect(setUniformValue).toHaveBeenCalledWith(
            intervalSelectionActiveName("brush", 0),
            1
        );
        expect(setUniformValue).toHaveBeenCalledWith(
            intervalSelectionBoundsName("brush", 0),
            [4, 1]
        );
        expect(setUniformValue).toHaveBeenCalledWith(
            intervalSelectionActiveName("brush", 1),
            0
        );
    });

    it("rejects invalid interval updates before mutating uniforms", () => {
        const setUniformValue = vi.fn();
        const manager = new SelectionResourceManager({
            device: createDevice(),
            channels: makeIntervalChannels([{ input: "x" }, { input: "y" }]),
            setUniformValue,
        });
        manager.addSelectionUniforms([]);
        manager.initializeSelections(new Map());
        setUniformValue.mockClear();

        expect(() =>
            manager.updateSelection(
                manager.selection("brush"),
                { unknown: [0, 1] },
                new Map()
            )
        ).toThrow('cannot update unknown component "unknown"');
        expect(setUniformValue).not.toHaveBeenCalled();

        const invalidUpdate =
            /** @type {import("./selectionResources.js").SelectionValue} */ (
                /** @type {unknown} */ ({
                    x: [1, 2],
                    y: [0],
                })
            );
        expect(() =>
            manager.updateSelection(
                manager.selection("brush"),
                invalidUpdate,
                new Map()
            )
        ).toThrow("requires two numeric bounds or null");
        expect(setUniformValue).not.toHaveBeenCalled();
    });

    it("rejects inconsistent duplicate interval declarations", () => {
        const channels = makeIntervalChannels([{ input: "x" }]);
        channels.y = {
            data: new Uint32Array([0, 1, 2, 3]),
            type: "u32",
            components: 2,
        };
        channels.fill.conditions.push({
            when: {
                selection: "brush",
                type: "interval",
                projections: [{ component: "x", input: "y" }],
            },
            value: 2,
        });

        expect(
            () =>
                new SelectionResourceManager({
                    device: createDevice(),
                    channels,
                    setUniformValue: vi.fn(),
                })
        ).toThrow(
            'component "x" uses incompatible comparison types (f32 × 1 and u32 × 2)'
        );
    });

    it("rejects unknown and non-scalar interval inputs", () => {
        expect(
            () =>
                new SelectionResourceManager({
                    device: createDevice(),
                    channels: makeIntervalChannels([
                        { input: "x", secondaryInput: "missing" },
                    ]),
                    setUniformValue: vi.fn(),
                })
        ).toThrow('references unknown input "missing"');

        expect(
            () =>
                new SelectionResourceManager({
                    device: createDevice(),
                    channels: makeIntervalChannels([{ input: "vec" }]),
                    setUniformValue: vi.fn(),
                })
        ).toThrow('requires a scalar or packed numeric input "vec"');
    });

    it("retains an opaque activity-only component without bounds", () => {
        const setUniformValue = vi.fn();
        const manager = new SelectionResourceManager({
            device: createDevice(),
            channels: {
                fill: {
                    value: 0,
                    type: "f32",
                    components: 1,
                    conditions: [
                        {
                            when: {
                                selectionActive: {
                                    selection: "brush",
                                    type: "interval",
                                    components: ["range0"],
                                },
                            },
                            value: 1,
                        },
                    ],
                },
            },
            setUniformValue,
        });
        /** @type {Array<{ name: string, type: import("../../../types.js").ScalarType, components: 1|2|4 }>} */
        const layout = [];
        manager.addSelectionUniforms(layout);
        expect(layout).toEqual([
            {
                name: intervalSelectionActiveName("brush", 0),
                type: "u32",
                components: 1,
            },
        ]);

        manager.initializeSelections(new Map());
        setUniformValue.mockClear();
        manager.updateSelection(
            manager.selection("brush"),
            { range0: [2, 4] },
            new Map()
        );
        expect(setUniformValue).toHaveBeenCalledTimes(1);
        expect(setUniformValue).toHaveBeenCalledWith(
            intervalSelectionActiveName("brush", 0),
            1
        );
    });

    it("shares one component state across two input projections", () => {
        const channels = makeIntervalChannels([{ input: "x" }]);
        channels.fill.conditions = [
            {
                when: {
                    all: [
                        {
                            selection: "brush",
                            type: "interval",
                            projections: [{ component: "range0", input: "x" }],
                        },
                        {
                            selection: "brush",
                            type: "interval",
                            projections: [{ component: "range0", input: "x2" }],
                        },
                    ],
                },
                value: 1,
            },
        ];
        const manager = new SelectionResourceManager({
            device: createDevice(),
            channels,
            setUniformValue: vi.fn(),
        });
        expect(manager.selectionDefs).toHaveLength(1);
        expect(manager.selectionDefs[0].components).toEqual(["range0"]);
        expect(manager.selectionDefs[0].projections).toHaveLength(2);
        /** @type {Array<{ name: string, type: import("../../../types.js").ScalarType, components: 1|2|4 }>} */
        const layout = [];
        manager.addSelectionUniforms(layout);
        expect(layout).toHaveLength(2);
    });

    it("packs high-precision bounds for two-component u32 inputs", () => {
        const setUniformValue = vi.fn();
        const manager = new SelectionResourceManager({
            device: createDevice(),
            channels: /** @type {any} */ ({
                packed: {
                    data: new Uint32Array([1, 0]),
                    type: "u32",
                    components: 2,
                    inputComponents: 2,
                },
                fill: {
                    value: 0,
                    type: "f32",
                    components: 1,
                    conditions: [
                        {
                            when: {
                                selection: "brush",
                                type: "interval",
                                projections: [
                                    { component: "range0", input: "packed" },
                                ],
                            },
                            value: 1,
                        },
                    ],
                },
            }),
            setUniformValue,
        });
        /** @type {Array<{ name: string, type: import("../../../types.js").ScalarType, components: 1|2|4 }>} */
        const layout = [];
        manager.addSelectionUniforms(layout);
        expect(layout[1]).toEqual({
            name: intervalSelectionBoundsName("brush", 0),
            type: "u32",
            components: 4,
        });

        const uniforms = new UniformBuffer(layout);
        setUniformValue.mockImplementation((name, value) =>
            uniforms.setValue(name, value)
        );
        const boundsEntry = uniforms.entries.get(
            intervalSelectionBoundsName("brush", 0)
        );
        if (!boundsEntry) throw new Error("Missing interval bounds");
        const bounds = new Uint32Array(uniforms.data, boundsEntry.offset, 4);
        manager.initializeSelections(new Map());
        setUniformValue.mockClear();
        const lower = 2 ** 32 + 1;
        const upper = 2 ** 32 + 3;
        manager.updateSelection(
            manager.selection("brush"),
            { range0: [lower, upper] },
            new Map()
        );
        expect(Array.from(bounds)).toEqual([
            ...packHighPrecisionU32(lower),
            ...packHighPrecisionU32(upper),
        ]);
        manager.updateSelection(
            manager.selection("brush"),
            { range0: [upper, lower] },
            new Map()
        );
        expect(Array.from(bounds)).toEqual([
            ...packHighPrecisionU32(upper),
            ...packHighPrecisionU32(lower),
        ]);
        setUniformValue.mockClear();
        expect(() =>
            manager.updateSelection(
                manager.selection("brush"),
                { range0: [-1, upper] },
                new Map()
            )
        ).toThrow("High-precision values must be non-negative safe integers");
        expect(setUniformValue).not.toHaveBeenCalled();
    });

    it("destroys a superseded multi-selection buffer", () => {
        /** @type {Array<{ size: number, destroy: ReturnType<typeof vi.fn> }>} */
        const buffers = [];
        const device = /** @type {GPUDevice} */ (
            /** @type {unknown} */ ({
                limits: mockGpuLimits,
                createBuffer: (/** @type {GPUBufferDescriptor} */ { size }) => {
                    const buffer = { size, destroy: vi.fn() };
                    buffers.push(buffer);
                    return buffer;
                },
                queue: { writeBuffer: vi.fn() },
            })
        );
        const manager = new SelectionResourceManager({
            device,
            channels: makeMultiChannels(),
            setUniformValue: vi.fn(),
        });
        const extraBuffers = new Map();
        manager.initializeSelections(extraBuffers);

        const needsRebind = manager.updateSelection(
            manager.selection("chosen"),
            new Uint32Array([1, 2, 3, 4]),
            extraBuffers
        );

        expect(needsRebind).toBe(true);
        expect(buffers[0].destroy).toHaveBeenCalledOnce();
        expect(extraBuffers.get(SELECTION_BUFFER_PREFIX + "chosen")).toBe(
            buffers[1]
        );
    });

    it("preserves multi-selection lookup capacity when the selection shrinks", () => {
        /** @type {Array<{ size: number, data: Uint32Array, destroy: ReturnType<typeof vi.fn> }>} */
        const buffers = [];
        const device = /** @type {GPUDevice} */ (
            /** @type {unknown} */ ({
                limits: mockGpuLimits,
                createBuffer: (/** @type {GPUBufferDescriptor} */ { size }) => {
                    const buffer = {
                        size,
                        data: new Uint32Array(
                            size / Uint32Array.BYTES_PER_ELEMENT
                        ),
                        destroy: vi.fn(),
                    };
                    buffers.push(buffer);
                    return buffer;
                },
                queue: {
                    writeBuffer: (
                        /** @type {{ data: Uint32Array }} */ buffer,
                        /** @type {number} */ offset,
                        /** @type {Uint32Array} */ source
                    ) => {
                        buffer.data.set(
                            source,
                            offset / Uint32Array.BYTES_PER_ELEMENT
                        );
                    },
                },
            })
        );
        const manager = new SelectionResourceManager({
            device,
            channels: makeMultiChannels(),
            setUniformValue: vi.fn(),
        });
        const extraBuffers = new Map();
        manager.initializeSelections(extraBuffers);
        manager.updateSelection(
            manager.selection("chosen"),
            new Uint32Array([10000, 10001, 10002]),
            extraBuffers
        );

        expect(
            manager.updateSelection(
                manager.selection("chosen"),
                new Uint32Array([10000, 10002]),
                extraBuffers
            )
        ).toBe(false);

        const table = buffers.at(-1).data;
        expect(contains(table, 10000)).toBe(true);
        expect(contains(table, 10001)).toBe(false);
        expect(contains(table, 10002)).toBe(true);
    });
});

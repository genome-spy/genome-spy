import { describe, expect, it, vi } from "vitest";

import { identityScale } from "../../scales/identity.js";
import { linearScale } from "../../scales/linear.js";
import { thresholdScale } from "../../scales/threshold.js";
import { createMockRenderer } from "../../testUtils/mockRenderer.js";
import RectProgram, { determineRectAntialiasing } from "./rectProgram.js";

const EDGE_CHANNELS = [
    "strokeWidth",
    "cornerRadiusTopRight",
    "cornerRadiusBottomRight",
    "cornerRadiusTopLeft",
    "cornerRadiusBottomLeft",
    "shadowOpacity",
    "hatchPattern",
];

function plainChannels() {
    return Object.fromEntries(
        EDGE_CHANNELS.map((name) => [name, { value: 0 }])
    );
}

describe("rectangle antialiasing", () => {
    it("uses multisampling only for static plain rectangles", () => {
        expect(determineRectAntialiasing(plainChannels())).toBe("multisample");

        for (const name of EDGE_CHANNELS) {
            expect(
                determineRectAntialiasing({
                    ...plainChannels(),
                    [name]: { value: 1 },
                })
            ).toBe("shader");
        }
    });

    it.each([
        ["uniform", { value: 0, dynamic: true }],
        ["series", { data: new Float32Array([0]), type: "f32" }],
        [
            "conditional",
            {
                value: 0,
                conditions: [
                    { when: { selection: "x" }, channel: { value: 1 } },
                ],
            },
        ],
        [
            "scaled",
            {
                value: 0,
                scale: { type: "identity", definition: {} },
            },
        ],
    ])("uses shader coverage for a %s edge channel", (_name, channel) => {
        expect(
            determineRectAntialiasing({
                ...plainChannels(),
                strokeWidth: /** @type {any} */ (channel),
            })
        ).toBe("shader");
    });
});

it.each(["threshold", "linear"])(
    "selects blending from uploaded %s colors and opacity",
    (scaleType) => {
        const renderer = createMockRenderer();
        const createPipeline = vi.spyOn(
            renderer.device,
            "createRenderPipeline"
        );
        const opaqueRange = ["#1a94ee", "#ee5a1a"];
        const program = new RectProgram(renderer, {
            channels: {
                x: { value: 0, scale: identityScale() },
                x2: { value: 1, scale: identityScale() },
                y: { value: 0, scale: identityScale() },
                y2: { value: 1, scale: identityScale() },
                strokeWidth: { value: 0 },
                minWidth: { value: 1, dynamic: true },
                minOpacity: { value: 1, dynamic: true },
                fill: {
                    value: [0.8, 0.8, 0.8, 1],
                    dynamic: true,
                    conditions: [
                        {
                            when: { selection: "picked", type: "single" },
                            channel: {
                                data: new Float32Array([0.6]),
                                type: "f32",
                                scale:
                                    scaleType === "threshold"
                                        ? thresholdScale({
                                              domain: [0.5],
                                              range: opaqueRange,
                                          })
                                        : linearScale({
                                              domain: [0, 1],
                                              range: opaqueRange,
                                              clamp: true,
                                          }),
                            },
                        },
                    ],
                },
                uniqueId: { value: 1 },
            },
            selections: { picked: { type: "single" } },
        });
        const slots = program.getSlotHandles();
        const state = { setPipeline: vi.fn(), setBindGroup: vi.fn() };
        const drawsWithBlend = () => {
            program.prepareDraw(state, {
                firstInstance: 0,
                instanceCount: 1,
                sampleCount: 4,
            });
            const index = createPipeline.mock.results.findIndex(
                (result) => result.value === state.setPipeline.mock.lastCall[0]
            );
            return !!createPipeline.mock.calls[index][0].fragment.targets[0]
                .blend;
        };

        expect(drawsWithBlend()).toBe(false);
        const palette = slots.scales.fill.conditions[0];
        slots.batchUpdates(() => {
            palette.setRange(["transparent", opaqueRange[1]]);
            // Ramp textures are uploaded during a batch. Threshold uniforms wait for its end.
            expect(drawsWithBlend()).toBe(scaleType === "linear");
        });
        expect(drawsWithBlend()).toBe(true);
        palette.setRange(opaqueRange);
        expect(drawsWithBlend()).toBe(false);

        if (scaleType === "linear") {
            palette.setRange((t) =>
                t > 0.4 && t < 0.6 ? "transparent" : opaqueRange[0]
            );
            expect(drawsWithBlend()).toBe(true);
            palette.setRange(opaqueRange);
            palette.setDomain([0, 0]);
            expect(drawsWithBlend()).toBe(true);
            palette.setDomain([0, 1]);
            slots.series.replace({ fill: new Float32Array([NaN]) });
            expect(drawsWithBlend()).toBe(true);
            // Spare capacity after the live prefix must not affect blending.
            slots.series.replace({ fill: new Float32Array([0.6, NaN]) }, 1);
            expect(drawsWithBlend()).toBe(false);
        }

        slots.values.fill.set([0.8, 0.8, 0.8, 0.5]);
        expect(drawsWithBlend()).toBe(true);
        slots.batchUpdates(() => {
            slots.values.fill.set([0.8, 0.8, 0.8, 1]);
            expect(drawsWithBlend()).toBe(true);
        });
        expect(drawsWithBlend()).toBe(false);

        slots.values.minOpacity.set(0);
        expect(drawsWithBlend()).toBe(true);
        slots.values.minWidth.set(0);
        expect(drawsWithBlend()).toBe(false);
        slots.values.minOpacity.set(2);
        expect(drawsWithBlend()).toBe(true);
        expect(createPipeline).toHaveBeenCalledTimes(2);
    }
);

import { describe, expect, it } from "vitest";
import PointProgram, { POINT_CHANNEL_SPECS } from "./pointProgram.js";
import { normalizeChannels } from "./internal/channelConfigResolver.js";
import { linearScale } from "../../scales/linear.js";

/** @param {Record<string, import("../../index.d.ts").ChannelConfigInput>} [channels] */
function buildShader(channels) {
    const normalized = normalizeChannels({
        channels,
        context: { channelSpecs: POINT_CHANNEL_SPECS },
    });
    return Object.getOwnPropertyDescriptor(
        PointProgram.prototype,
        "shaderBody"
    ).get.call({ _channels: normalized.channels });
}

describe("PointProgram", () => {
    it.each(["strokeWidth", "strokeOpacity"])(
        "compiles out circle strokes when %s is statically zero",
        (name) => {
            const shaderBody = buildShader({ [name]: { value: 0 } });
            expect(shaderBody).toContain("const HAS_STROKE = false;");
            expect(shaderBody).toContain("if (HAS_STROKE &&");
        }
    );

    it("retains circle strokes when a channel can produce a nonzero value", () => {
        /** @type {import("../../index.d.ts").ChannelConfigInput[]} */
        const strokeWidths = [
            { value: 2 },
            { value: 0, dynamic: true },
            { data: new Float32Array([0]) },
            { value: 0, scale: linearScale({ domain: [0, 1], range: [1, 2] }) },
            {
                value: 0,
                conditions: [
                    {
                        when: { selection: "picked", type: "single" },
                        channel: { value: 2 },
                    },
                ],
            },
        ];
        for (const strokeWidth of strokeWidths) {
            expect(buildShader({ strokeWidth })).toContain(
                "const HAS_STROKE = true;"
            );
        }
    });

    it("suppresses circle strokes with zero runtime opacity", () => {
        const shaderBody = buildShader({
            strokeOpacity: { value: 0, dynamic: true },
        });
        expect(shaderBody).toContain("const HAS_STROKE = true;");
        expect(shaderBody).toContain("if (strokeOpacity <= 0.0)");
        expect(shaderBody).toContain("strokeWidth = 0.0;");
    });

    it("reads draw-wide paint directly alongside conditional paint", () => {
        const shaderBody = buildShader({
            opacity: { value: 0.5, dynamic: true },
            fillOpacity: {
                value: 0.3,
                conditions: [
                    {
                        when: { selection: "picked", type: "single" },
                        channel: { value: 0.7 },
                    },
                ],
            },
        });
        expect(shaderBody).toContain("select(getScaled_opacity(0u),");
        expect(shaderBody).toContain("fillColor.a * in.fillOpacity");
        expect(shaderBody).toContain(
            "gradientStrength = getScaled_gradientStrength(0u)"
        );
    });

    it("derives fragment radii from a shared size for fill-only circles", () => {
        const fillOnly = { strokeWidth: { value: 0 } };
        expect(
            buildShader({ ...fillOnly, size: { value: 4, dynamic: true } })
        ).toContain("sqrt(getScaled_size(0u))");
        expect(
            buildShader({ ...fillOnly, size: { data: new Float32Array([4]) } })
        ).toContain("let radiusWithPadding = in.radiusWithPadding;");
        expect(buildShader()).toContain(
            "let radiusWithPadding = in.radiusWithPadding;"
        );
    });

    it("does not read a per-instance shape on the analytic route", () => {
        const shaderBody = buildShader();
        expect(shaderBody).not.toContain("getScaled_shape");
        expect(shaderBody).not.toContain("fn square");
        expect(shaderBody).not.toContain("fn crossShape");
        expect(shaderBody).toContain("let d = circle(p, r);");
    });
});

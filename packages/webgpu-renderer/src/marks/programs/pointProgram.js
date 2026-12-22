import {
    POSITION_CLAMP_CHANNEL_SPECS,
    POSITION_CLAMP_WGSL,
} from "./positionClamping.js";
import { describeSeries } from "./internal/packedSeriesLayout.js";
import BaseProgram from "./internal/baseProgram.js";
import { linearScale } from "../../scales/linear.js";
import { isValueChannelConfig } from "../../types.js";

/**
 * @typedef {import("../../index.js").ChannelConfigInput} ChannelConfigInput
 */

/** @type {Record<string, import("../utils/channelSpecUtils.js").ChannelSpec>} */
export const POINT_CHANNEL_SPECS = {
    ...POSITION_CLAMP_CHANNEL_SPECS,
    uniqueId: { type: "u32", components: 1, optional: true },
    x: { components: 1, scale: linearScale(), default: 0.5 },
    y: { components: 1, scale: linearScale(), default: 0.5 },
    xOffset: { type: "f32", components: 1, default: 0.0 },
    yOffset: { type: "f32", components: 1, default: 0.0 },
    size: { type: "f32", components: 1, default: 100.0 },
    shape: { type: "u32", components: 1, default: 0 },
    strokeWidth: { type: "f32", components: 1, default: 2.0 },
    dx: { type: "f32", components: 1, default: 0.0 },
    dy: { type: "f32", components: 1, default: 0.0 },
    fill: { type: "f32", components: 4, default: [0.3, 0.5, 0.7, 1.0] },
    stroke: { type: "f32", components: 4, default: [0.0, 0.0, 0.0, 1.0] },
    opacity: { type: "f32", components: 1, default: 1.0 },
    fillOpacity: { type: "f32", components: 1, default: 1.0 },
    strokeOpacity: { type: "f32", components: 1, default: 1.0 },
    angle: { type: "f32", components: 1, default: 0.0 },
    gradientStrength: { type: "f32", components: 1, default: 0.0 },
    strokeAlign: { type: "u32", components: 1, default: 1 },
    strokeOnlyAlign: { type: "u32", components: 1, optional: true },
    minPickingSize: { type: "f32", components: 1, default: 2.0 },
};

/**
 * Direct fragment reads use the same getter as the vertex shader. Restrict
 * them to unscaled literals and uniforms with no per-point conditions, so
 * the getter returns the same value for any instance index.
 *
 * @param {import("../../index.d.ts").ChannelConfigResolved} channel
 * @returns {channel is import("../../index.d.ts").ValueChannelConfigWithoutScale}
 */
export function isDrawWideValue(channel) {
    return (
        isValueChannelConfig(channel) &&
        !channel.scale &&
        !channel.conditions?.length
    );
}

/** @param {import("../../index.d.ts").ChannelConfigResolved} channel */
export function isStaticZero(channel) {
    return isDrawWideValue(channel) && channel.value === 0 && !channel.dynamic;
}

/**
 * @param {boolean} hasStroke
 * @param {boolean} sharedSize
 * @param {(name: string) => string} fragmentValue
 */
function buildPointShader(hasStroke, sharedSize, fragmentValue) {
    return /* wgsl */ `
const HAS_STROKE = ${hasStroke};
${POSITION_CLAMP_WGSL}

fn distanceToRatio(d: f32) -> f32 {
    return clamp(d * globals.dpr + 0.5, 0.0, 1.0);
}

fn circle(p: vec2<f32>, r: f32) -> f32 {
    return length(p) - r;
}

struct VSOut {
#if defined(PLACEMENT_ENABLED)
    @location(15) @interpolate(flat) placementClip: vec4<f32>,
#endif
    @builtin(position) pos: vec4<f32>,
    @location(0) local: vec2<f32>,
    @location(1) radius: f32,
    @location(2) radiusWithPadding: f32,
    @location(3) fill: vec4<f32>,
    @location(4) stroke: vec4<f32>,
    @location(5) fillOpacity: f32,
    @location(6) strokeOpacity: f32,
    @location(7) halfStrokeWidth: f32,
    @location(8) gradientStrength: f32,
    @location(9) @interpolate(flat) strokeAlign: u32,
    @location(10) @interpolate(flat) pickId: u32,
    @location(11) opacity: f32,
};

fn culledPoint() -> VSOut {
    var out: VSOut;
#if defined(PLACEMENT_ENABLED)
    out.placementClip = vec4<f32>(-1e9);
#endif
    out.pos = vec4<f32>(0.0);
    out.local = vec2<f32>(0.0);
    out.radius = 0.0;
    out.radiusWithPadding = 0.0;
    out.fill = vec4<f32>(0.0);
    out.stroke = vec4<f32>(0.0);
    out.opacity = 0.0;
    out.fillOpacity = 0.0;
    out.strokeOpacity = 0.0;
    out.halfStrokeWidth = 0.0;
    out.gradientStrength = 0.0;
    out.strokeAlign = 0u;
    out.pickId = 0u;
    return out;
}

@vertex
fn vs_main(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> VSOut {
    if (!isInstanceVisible(i) || !isPlacementVisible(i)) {
        return culledPoint();
    }
    return pointVertex(v, i);
}

fn pointCenter(i: u32) -> vec2<f32> {
    return projectClampedPosition(
        vec2<f32>(getScaled_x(i), getScaled_y(i)),
        vec2<f32>(getScaled_xOffset(i) + getScaled_dx(i), getScaled_yOffset(i) + getScaled_dy(i)), i);
}

fn pointQuadPadding(i: u32, strokeWidth: f32) -> f32 {
    return strokeWidth * f32(getScaled_strokeAlign(i)) + 1.0 / globals.dpr;
}

fn pointCullRadius(i: u32) -> f32 {
    // The draw list is shared with picking. Bound the enlarged picking quad
    // and allow the full stroke width even when a particular row hides it.
    let pixel = 1.0 / globals.dpr;
    let diameter = sqrt(max(getScaled_size(i), pixel * pixel));
    let strokeWidth = select(0.0, abs(getScaled_strokeWidth(i)), HAS_STROKE);
    return 0.5 * max(diameter + pointQuadPadding(i, strokeWidth), getScaled_minPickingSize(i));
}

fn pointVertex(v: u32, i: u32) -> VSOut {
    var quad = array<vec2<f32>, 4>(
        vec2<f32>(0.0, 0.0),
        vec2<f32>(1.0, 0.0),
        vec2<f32>(0.0, 1.0),
        vec2<f32>(1.0, 1.0)
    );

    let size = getScaled_size(i);
    if (size < 0.0) { return culledPoint(); }
    var diameter = sqrt(size);

    var strokeWidth = getScaled_strokeWidth(i);
    let strokeOpacity = getScaled_strokeOpacity(i);

    if (strokeOpacity <= 0.0) {
        strokeWidth = 0.0;
    }

    // WebGL clamps subpixel fill geometry before enlarging the picking sprite.
    if (pickingEnabled && (strokeWidth <= 0.0 || getScaled_strokeAlign(i) == 0u)) {
        diameter = max(diameter, 1.0 / globals.dpr);
    }

    let padding = pointQuadPadding(i, strokeWidth);

    // Match WebGL's enlarged point sprite without expanding its silhouette
    // into the corners of the bounding quad.
    let total = select(diameter + padding,
        max(diameter + padding, getScaled_minPickingSize(i)), pickingEnabled);
    let center = pointCenter(i);
    if (isOutsideVisibleRangePadded(center, 0.5 * abs(total))) {
        return culledPoint();
    }

    let local = quad[v];
    let clip = localPixelToClip(center + (local - vec2<f32>(0.5)) * total);

    var out: VSOut;
#if defined(PLACEMENT_ENABLED)
    out.placementClip = placementClipBounds(i);
#endif
    out.pos = vec4<f32>(clip, 0.0, 1.0);
    out.local = local;
    out.radius = diameter * 0.5;
    out.radiusWithPadding = out.radius + padding * 0.5;
    out.fill = getScaled_fill(i);
    out.stroke = getScaled_stroke(i);
    out.opacity = getScaled_opacity(i);
    out.fillOpacity = getScaled_fillOpacity(i);
    out.strokeOpacity = strokeOpacity;
    out.halfStrokeWidth = strokeWidth * 0.5;
    out.gradientStrength = getScaled_gradientStrength(i);
    out.strokeAlign = getScaled_strokeAlign(i);
    out.pickId = 0u;
#if defined(uniqueId_DEFINED)
    out.pickId = getScaled_uniqueId(i) + 1u;
#endif
    return out;
}

fn shade(in: VSOut) -> vec4<f32> {
    ${
        sharedSize
            ? /* wgsl */ `let diameter = sqrt(getScaled_size(0u));
    let pixel = 1.0 / globals.dpr;
    // Match the vertex shader's one-device-pixel minimum for picking,
    // and add the same antialiasing padding to the reconstructed radius.
    let r = select(diameter, max(diameter, pixel), pickingEnabled) * 0.5;
    let radiusWithPadding = r + pixel * 0.5;`
            : /* wgsl */ `let r = in.radius;
    let radiusWithPadding = in.radiusWithPadding;`
    }
    let p = (in.local * 2.0 - vec2<f32>(1.0)) * radiusWithPadding;
    let d = circle(p, r);

    if (pickingEnabled) {
        if (d > in.halfStrokeWidth * select(1.0, 2.0, in.strokeAlign == 2u)) { discard; }
        return vec4<f32>(1.0);
    }

    var fillColor = in.fill;
    fillColor.a = fillColor.a * ${fragmentValue("fillOpacity")};

    let gradientStrength = ${fragmentValue("gradientStrength")};
    if (gradientStrength > 0.0) {
        fillColor = mix(fillColor, vec4<f32>(vec3<f32>(1.0), fillColor.a), -d * gradientStrength / max(r, 0.0001));
    }

    fillColor = premultiplyAlpha(fillColor);

    let fillCoverage = distanceToRatio(-d);
    var color = fillColor * fillCoverage;
    if (HAS_STROKE && in.halfStrokeWidth > 0.0) {
        var strokeColor = in.stroke;
        strokeColor.a = strokeColor.a * in.strokeOpacity;
        strokeColor = premultiplyAlpha(strokeColor);
        let outset = in.halfStrokeWidth * f32(in.strokeAlign);
        let inset = 2.0 * in.halfStrokeWidth - outset;
        let innerCoverage = distanceToRatio(-d - inset);
        let outerCoverage = distanceToRatio(outset - d);
        color = innerCoverage * fillColor
            + (fillCoverage - innerCoverage) * (strokeColor + (1.0 - strokeColor.a) * fillColor)
            + (outerCoverage - fillCoverage) * strokeColor;
    }

    if (color.a == 0.0) {
        discard;
    }
    return color;
}

@fragment
fn fs_main(in: VSOut) -> @location(0) vec4<f32> {
#if defined(PLACEMENT_ENABLED)
    if (!isInsidePlacementClip(in.pos, in.placementClip)) { discard; }
#endif
    return shade(in) * select(${fragmentValue("opacity")}, 1.0, pickingEnabled);
}
`;
}

// Score inputs, position, and footprint all share the geometry region.
const POINT_PAINT_CHANNELS = new Set([
    "fill",
    "stroke",
    "opacity",
    "fillOpacity",
    "strokeOpacity",
    "gradientStrength",
    "uniqueId",
]);

export default class PointProgram extends BaseProgram {
    /** @override @param {Parameters<typeof describeSeries>[0]} channels */
    static describeSeries(channels) {
        return describeSeries(channels, POINT_PAINT_CHANNELS);
    }

    get usesPickingEnabledInVertex() {
        return true;
    }

    /** @returns {GPUPrimitiveTopology} */
    get primitiveTopology() {
        return "triangle-strip";
    }

    /** @returns {number} */
    get verticesPerInstance() {
        return 4;
    }

    /**
     * @returns {Record<string, import("../utils/channelSpecUtils.js").ChannelSpec>}
     */
    static get channelSpecs() {
        return POINT_CHANNEL_SPECS;
    }

    /**
     * @returns {string}
     */
    get shaderBody() {
        // A runtime width check keeps stroke varyings live even for fill-only
        // circles. A compile-time guard lets the driver eliminate that overhead
        // on dense scatterplot redraws (see #789).
        const hasStroke =
            !isStaticZero(this._channels.strokeWidth) &&
            !isStaticZero(this._channels.strokeOpacity);

        // Even shared values occupy interstage slots when read through VSOut.
        // Direct reads let the compiler drop those slots. Removing multiple
        // paint and radius varyings together cut GPU time on dense scatterplots.
        // Fill-only geometry lets us reconstruct both radii from size and DPR.
        const sharedSize = !hasStroke && isDrawWideValue(this._channels.size);
        /** @param {string} name */
        const fragmentValue = (name) =>
            isDrawWideValue(this._channels[name])
                ? `getScaled_${name}(0u)`
                : `in.${name}`;
        return buildPointShader(hasStroke, sharedSize, fragmentValue);
    }

    /**
     * @param {string} name
     * @returns {[number, number] | undefined}
     */
    getDefaultScaleRange(name) {
        if (!this.renderer?._globals) {
            return undefined;
        }
        if (name === "x") {
            return [0, this.renderer._globals.width];
        }
        if (name === "y") {
            return [0, this.renderer._globals.height];
        }
        return undefined;
    }
}

import {
    POSITION_CLAMP_CHANNEL_SPECS,
    POSITION_CLAMP_WGSL,
} from "./positionClamping.js";
import { describeSeries } from "./internal/packedSeriesLayout.js";
import BaseProgram from "./internal/baseProgram.js";
import { linearScale } from "../../scales/linear.js";
import { isSeriesChannelConfig, isValueChannelConfig } from "../../types.js";
import { linearScaleDef } from "../scales/defs/linear.js";
import { thresholdScaleDef } from "../scales/defs/threshold.js";
import { DOMAIN_PREFIX, RANGE_PREFIX } from "../../wgsl/prefixes.js";

/**
 * @typedef {import("../../index.js").ChannelConfigInput} ChannelConfigInput
 */

/** @type {Record<string, import("../utils/channelSpecUtils.js").ChannelSpec>} */
export const RECT_CHANNEL_SPECS = {
    ...POSITION_CLAMP_CHANNEL_SPECS,
    uniqueId: { type: "u32", components: 1, optional: true },
    x: { type: "f32", components: 1, scale: linearScale(), default: 0 },
    x2: { type: "f32", components: 1, scale: linearScale(), default: 10 },
    y: { type: "f32", components: 1, scale: linearScale(), default: 0 },
    y2: { type: "f32", components: 1, scale: linearScale(), default: 10 },
    xOffset: { type: "f32", components: 1, default: 0 },
    x2Offset: { type: "f32", components: 1, default: 0 },
    yOffset: { type: "f32", components: 1, default: 0 },
    y2Offset: { type: "f32", components: 1, default: 0 },
    fill: { type: "f32", components: 4, default: [0.27, 0.49, 0.8, 1.0] },
    stroke: { type: "f32", components: 4, default: [0.0, 0.0, 0.0, 1.0] },
    opacity: { type: "f32", components: 1, default: 1.0 },
    fillOpacity: { type: "f32", components: 1, default: 1.0 },
    strokeOpacity: { type: "f32", components: 1, default: 1.0 },
    strokeWidth: { type: "f32", components: 1, default: 1.0 },
    strokeAlign: { type: "u32", components: 1, default: 1 },
    cornerRadiusTopRight: { type: "f32", components: 1, default: 0.0 },
    cornerRadiusBottomRight: { type: "f32", components: 1, default: 0.0 },
    cornerRadiusTopLeft: { type: "f32", components: 1, default: 0.0 },
    cornerRadiusBottomLeft: { type: "f32", components: 1, default: 0.0 },
    minWidth: { type: "f32", components: 1, default: 0.0 },
    minHeight: { type: "f32", components: 1, default: 0.0 },
    minOpacity: { type: "f32", components: 1, default: 0.0 },
    shadowOffsetX: { type: "f32", components: 1, default: 0.0 },
    shadowOffsetY: { type: "f32", components: 1, default: 0.0 },
    shadowBlur: { type: "f32", components: 1, default: 0.0 },
    shadowOpacity: { type: "f32", components: 1, default: 0.0 },
    shadowColor: { type: "f32", components: 4, default: [0.0, 0.0, 0.0, 1.0] },
    hatchPattern: { type: "u32", components: 1, default: 0 },
};

/**
 * @param {string} name
 * @param {import("../../index.d.ts").ChannelConfigResolved} channel
 */
function isFillRamp(name, channel) {
    return (
        (name === "fill" || name.startsWith("fill__cond")) &&
        isSeriesChannelConfig(channel) &&
        channel.type === "f32" &&
        channel.scale?.definition === linearScaleDef &&
        channel.scale.clamp
    );
}

const EDGE_CHANNELS = [
    "strokeWidth",
    "cornerRadiusTopRight",
    "cornerRadiusBottomRight",
    "cornerRadiusTopLeft",
    "cornerRadiusBottomLeft",
    "shadowOpacity",
    "hatchPattern",
];

/**
 * Selects one stable edge-antialiasing strategy from the normalized channels.
 * Dynamic edge properties always use shader coverage so live updates cannot
 * change render-layer topology.
 *
 * @param {Record<string, import("../../index.d.ts").ChannelConfigResolved>} channels
 * @returns {"shader" | "multisample"}
 */
export function determineRectAntialiasing(channels) {
    for (const name of EDGE_CHANNELS) {
        const channel = channels[name];
        if (
            !isValueChannelConfig(channel) ||
            channel.dynamic ||
            channel.scale ||
            channel.conditions?.length
        ) {
            return "shader";
        }
    }

    const isPlain = EDGE_CHANNELS.every(
        (name) => Number(channels[name].value) === 0
    );
    return isPlain ? "multisample" : "shader";
}

const RECT_SHADER_BODY = /* wgsl */ `
${POSITION_CLAMP_WGSL}

#if defined(PLACEMENT_ENABLED)
override clipToPlacement: bool = true;
#endif

fn clampMinSize(pos: ptr<function, f32>, frac: f32, size: f32, minSize: f32) -> f32 {
    if (minSize > 0.0 && size < minSize) {
        (*pos) = (*pos) + (frac - 0.5) * (minSize - size);
        return size / minSize;
    }
    return 1.0;
}

fn sdRoundedBox(p: vec2<f32>, b: vec2<f32>, r: vec4<f32>) -> f32 {
    let pair = select(r.zw, r.xy, p.x > 0.0);
    // Screen-space Y grows downward; negative local Y selects the top radius.
    let radius = select(pair.y, pair.x, p.y < 0.0);
    let q = abs(p) - b + radius;
    return min(max(q.x, q.y), 0.0) + length(max(q, vec2<f32>(0.0))) - radius;
}

fn sdSharpBox(p: vec2<f32>, b: vec2<f32>) -> f32 {
    let q = abs(p) - b;
    return max(q.x, q.y);
}

fn distanceToRatio(d: f32) -> f32 {
    return clamp(d * globals.dpr + 0.5, 0.0, 1.0);
}

fn distanceToColor(d: f32, strokeDistance: f32, fill: vec4<f32>, stroke: vec4<f32>, background: vec4<f32>, strokeExtents: vec2<f32>, opacityFactor: f32) -> vec4<f32> {
    let cf = distanceToRatio(-d);
    var color = cf * fill;
    if (any(strokeExtents > vec2<f32>(0.0))) {
        let ci = distanceToRatio(-strokeDistance - strokeExtents.x);
        let co = distanceToRatio(-d + strokeExtents.y);
        color = ci * fill + (cf - ci) * (stroke + (1.0 - stroke.a) * fill)
            + (co - cf) * stroke;
    }
    color *= opacityFactor;
    return color + (1.0 - color.a) * background;
}

fn gaussian(x: f32, sigma: f32) -> f32 {
    let pi = 3.141592653589793;
    return exp(-(x * x) / (2.0 * sigma * sigma)) /
        (sqrt(2.0 * pi) * sigma);
}

fn erf(x: vec2<f32>) -> vec2<f32> {
    let s = sign(x);
    var a = abs(x);
    a = 1.0 + (0.278393 + (0.230389 + 0.078108 * (a * a)) * a) * a;
    a = a * a;
    return s - s / (a * a);
}

fn roundedBoxShadowX(
    x: f32,
    y: f32,
    sigma: f32,
    corner: f32,
    halfSize: vec2<f32>
) -> f32 {
    let delta = min(halfSize.y - corner - abs(y), 0.0);
    let curved = halfSize.x - corner +
        sqrt(max(0.0, corner * corner - delta * delta));
    let integral = 0.5 + 0.5 * erf((x + vec2<f32>(-curved, curved)) *
        (sqrt(0.5) / sigma));
    return integral.y - integral.x;
}

fn roundedBoxShadow(
    lower: vec2<f32>,
    upper: vec2<f32>,
    point: vec2<f32>,
    sigma: f32,
    corner: f32
) -> f32 {
    let center = (lower + upper) * 0.5;
    let halfSize = (upper - lower) * 0.5;
    let centeredPoint = point - center;
    let low = centeredPoint.y - halfSize.y;
    let high = centeredPoint.y + halfSize.y;
    let start = clamp(-3.0 * sigma, low, high);
    let end = clamp(3.0 * sigma, low, high);
    let sampleStep = (end - start) / 4.0;
    var y = start + sampleStep * 0.5;
    var value = 0.0;
    for (var i = 0; i < 4; i++) {
        value += roundedBoxShadowX(
            centeredPoint.x,
            centeredPoint.y - y,
            sigma,
            corner,
            halfSize
        ) * gaussian(y, sigma) * sampleStep;
        y += sampleStep;
    }
    return value;
}

fn modf(x: f32, y: f32) -> f32 {
    return x - y * floor(x / y);
}

fn diagonalPattern(uv: vec2<f32>, spacing: f32, halfStrokeWidth: f32) -> f32 {
    // Using 1.5 to approximate sqrt(2.0) to reduce aliasing artifacts.
    let divisor = spacing * halfStrokeWidth * 2.0 * 1.5;
    return abs(modf(uv.x - uv.y, divisor) - 0.5 * divisor) / 1.5;
}

fn verticalPattern(x: f32, spacing: f32, halfStrokeWidth: f32) -> f32 {
    let divisor = spacing * halfStrokeWidth * 2.0;
    // Distance to the periodic stripe centered at halfStrokeWidth; both repeat edges agree.
    return abs(modf(x - halfStrokeWidth + 0.5 * divisor, divisor) - 0.5 * divisor);
}

fn circle(p: vec2<f32>, r: f32) -> f32 {
    return length(p) - r;
}

fn masonryCirclePattern(uv: vec2<f32>, spacing: f32, radius: f32) -> f32 {
    let halfSpacing = 0.5 * spacing;
    let row = floor(uv.y / spacing);
    let shift = (row % 2.0) * halfSpacing;

    let shifted = vec2<f32>(uv.x + shift, uv.y + halfSpacing);
    let cell = vec2<f32>(
        modf(shifted.x + 0.5 * spacing, spacing),
        modf(shifted.y + 0.5 * spacing, spacing)
    ) - halfSpacing;

    return abs(circle(cell, radius));
}

fn hatchPattern(uv: vec2<f32>, halfStrokeWidth: f32, patternType: i32) -> f32 {
    let spacing = 4.0;

    if (patternType == 1) {
        return diagonalPattern(vec2<f32>(uv.x, -uv.y), spacing, halfStrokeWidth);
    }
    if (patternType == 2) {
        return diagonalPattern(uv, spacing, halfStrokeWidth);
    }
    if (patternType == 3) {
        return min(
            diagonalPattern(uv, spacing, halfStrokeWidth),
            diagonalPattern(vec2<f32>(uv.x, -uv.y), spacing, halfStrokeWidth)
        );
    }
    if (patternType == 4) {
        return verticalPattern(uv.x, spacing, halfStrokeWidth);
    }
    if (patternType == 5) {
        return verticalPattern(uv.y, spacing, halfStrokeWidth);
    }
    if (patternType == 6) {
        return min(
            verticalPattern(uv.x, spacing, halfStrokeWidth),
            verticalPattern(uv.y, spacing, halfStrokeWidth)
        );
    }
    if (patternType == 7 || patternType == 8 || patternType == 9) {
        let spacing = halfStrokeWidth * 14.0;
        let radius = spacing * select(0.07, select(0.2, 0.35, patternType == 9), patternType == 8);
        return masonryCirclePattern(uv, spacing, radius);
    }

    return 1.0e20;
}

struct VSOut {
#if defined(PLACEMENT_ENABLED)
    @location(15) @interpolate(flat) placementClip: vec4<f32>,
#endif
    @builtin(position) pos: vec4<f32>,
    @location(0) local: vec2<f32>,
    @location(1) size: vec2<f32>,
    @location(2) fill: vec4<f32>,
    @location(3) stroke: vec4<f32>,
    @location(4) fillOpacity: f32,
    @location(5) strokeOpacity: f32,
    @location(6) strokeExtents: vec2<f32>,
    @location(7) cornerRadii: vec4<f32>,
    @location(8) shadowOffset: vec2<f32>,
    @location(9) shadowBlur: f32,
    @location(10) shadowOpacity: f32,
    @location(11) shadowColor: vec4<f32>,
    @location(12) @interpolate(flat) hatchPattern: u32,
    @location(13) @interpolate(flat) pickId: u32,
    @location(14) opacityFactors: vec2<f32>,
};

fn culledRect() -> VSOut {
    var out: VSOut;
#if defined(PLACEMENT_ENABLED)
    out.placementClip = vec4<f32>(-1e9);
#endif
    out.pos = vec4<f32>(0.0);
    out.local = vec2<f32>(0.0);
    out.size = vec2<f32>(0.0);
    out.fill = vec4<f32>(0.0);
    out.stroke = vec4<f32>(0.0);
    out.opacityFactors = vec2<f32>(0.0);
    out.fillOpacity = 0.0;
    out.strokeOpacity = 0.0;
    out.strokeExtents = vec2<f32>(0.0);
    out.cornerRadii = vec4<f32>(0.0);
    out.shadowOffset = vec2<f32>(0.0);
    out.shadowBlur = 0.0;
    out.shadowOpacity = 0.0;
    out.shadowColor = vec4<f32>(0.0);
    out.hatchPattern = 0u;
    out.pickId = 0u;
    return out;
}

@vertex
fn vs_main(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> VSOut {
    if (!isInstanceVisible(i) || !isPlacementVisible(i)) {
        return culledRect();
    }

    let a = projectClampedPosition(vec2<f32>(getScaled_x(i), getScaled_y(i)),
        vec2<f32>(getScaled_xOffset(i), getScaled_yOffset(i)), i);
    let b = projectClampedPosition(vec2<f32>(getScaled_x2(i), getScaled_y2(i)),
        vec2<f32>(getScaled_x2Offset(i), getScaled_y2Offset(i)), i);
    var x = min(a.x, b.x);
    var x2 = max(a.x, b.x);
    let y = min(a.y, b.y);
    let y2 = max(a.y, b.y);
#if defined(xClampRange_DEFINED)
    if (x == x2) { return culledRect(); }
#endif
#if defined(yClampRange_DEFINED)
    if (y == y2) { return culledRect(); }
#endif
#if !defined(xClampRange_DEFINED)
    // Keep far-off endpoints close enough to avoid triangle precision loss.
    let left = -globals.viewportOrigin.x - 1.0;
    let right = globals.canvasSize.x - globals.viewportOrigin.x + 1.0;
    x = clamp(x, left, right);
    x2 = clamp(x2, left, right);
#endif

    var w = x2 - x;
    var h = y2 - y;

    // Visit the top pair, then the bottom pair. The strip shares their diagonal.
    let local = vec2<f32>(f32(v & 1u), f32(v >> 1u));
    var px = x + local.x * w;
    var py = y + local.y * h;

    let minW = getScaled_minWidth(i);
    let minH = getScaled_minHeight(i);
    let minOpacity = getScaled_minOpacity(i);
    var opaFactor = max(minOpacity,
        clampMinSize(&px, local.x, w, minW) *
        clampMinSize(&py, local.y, h, minH));

    w = max(w, minW);
    h = max(h, minH);

    let strokeWidth = getScaled_strokeWidth(i);
    let outset = strokeWidth * f32(getScaled_strokeAlign(i)) * 0.5;
    let shadowOffset = vec2<f32>(
        getScaled_shadowOffsetX(i),
        getScaled_shadowOffsetY(i)
    );
    let shadowBlur = getScaled_shadowBlur(i);
    let shadowOpacity = getScaled_shadowOpacity(i);
    let cornerRadii = vec4<f32>(
        getScaled_cornerRadiusTopRight(i),
        getScaled_cornerRadiusBottomRight(i),
        getScaled_cornerRadiusTopLeft(i),
        getScaled_cornerRadiusBottomLeft(i)
    );
    let hatchPattern = getScaled_hatchPattern(i);
    let hasDecoration = any(cornerRadii > vec4<f32>(0.0)) ||
        strokeWidth > 0.0 || shadowOpacity > 0.0;
    let shadowPadding = shadowBlur + max(abs(shadowOffset.x), abs(shadowOffset.y));
    var decorationPadding = 0.0;
    if (hasDecoration) {
        // Keep the SDF decoration outside the nominal rectangle. WebGL expands
        // decorated rects for stroke antialiasing and the shadow kernel's support.
        decorationPadding = outset * 2.0 + 1.0 / globals.dpr + shadowPadding * 2.0;
    }
    if (!USE_MULTISAMPLE_EDGE_COVERAGE) {
        // Shader coverage needs geometry on both sides of a currently plain
        // edge. The AA strategy is immutable even when decorations are dynamic.
        decorationPadding = max(decorationPadding, 2.0 / globals.dpr);
    }
    let centeredFrac = local - vec2<f32>(0.5);
    let expansion = centeredFrac * decorationPadding;
    px += expansion.x;
    py += expansion.y;

    let clip = localPixelToClip(vec2<f32>(px, py));

    var out: VSOut;
#if defined(PLACEMENT_ENABLED)
    out.placementClip = placementClipBounds(i);
#endif
    out.pos = vec4<f32>(clip, 0.0, 1.0);
    out.local = centeredFrac * vec2<f32>(w, h) + expansion;
    out.size = vec2<f32>(w, h);
    out.fill = getScaled_fill(i);
    out.stroke = getScaled_stroke(i);
    out.opacityFactors = vec2<f32>(opaFactor, getScaled_opacity(i));
    out.fillOpacity = getScaled_fillOpacity(i);
    out.strokeOpacity = getScaled_strokeOpacity(i);
    out.strokeExtents = vec2<f32>(strokeWidth - outset, outset);
    let halfMinSize = min(w, h) * 0.5;
    out.cornerRadii = min(cornerRadii, vec4<f32>(halfMinSize));
    out.shadowOffset = shadowOffset;
    out.shadowBlur = shadowBlur;
    out.shadowOpacity = shadowOpacity;
    out.shadowColor = getScaled_shadowColor(i);
    out.hatchPattern = hatchPattern;
    out.pickId = 0u;
#if defined(uniqueId_DEFINED)
    out.pickId = getScaled_uniqueId(i) + 1u;
#endif
    return out;
}

fn shade(in: VSOut) -> vec4<f32> {
    var fillColor = in.fill;
    fillColor.a = fillColor.a * in.fillOpacity;
    fillColor = premultiplyAlpha(fillColor);

    // Adjacent plain rectangles must share an exact rasterized edge. Applying
    // SDF coverage here would introduce translucent seams in dense heatmaps.
    // This mode is selected only for statically undecorated rectangles.
    // The compile-time check lets the compiler drop the decoration varyings.
    if (USE_MULTISAMPLE_EDGE_COVERAGE) {
        return select(fillColor * in.opacityFactors.x, vec4<f32>(1.0), pickingEnabled);
    }

    let halfSize = in.size * 0.5;
    let centered = in.local;
    var d: f32;
    if (all(in.cornerRadii <= vec4<f32>(0.0))) {
        d = sdSharpBox(centered, halfSize);
    } else {
        d = sdRoundedBox(centered, halfSize, in.cornerRadii);
    }

    if (pickingEnabled) {
        if (d >= in.strokeExtents.y) { discard; }
        return vec4<f32>(1.0);
    }

    var strokeColor = in.stroke;
    strokeColor.a = strokeColor.a * in.strokeOpacity;
    strokeColor = premultiplyAlpha(strokeColor);

    var background = vec4<f32>(0.0, 0.0, 0.0, 0.0);
    if (in.shadowOpacity > 0.0) {
        let maxCornerRadius = max(
            in.cornerRadii.x,
            max(in.cornerRadii.y, max(in.cornerRadii.z, in.cornerRadii.w))
        );
        let sigma = max(in.shadowBlur / 2.5, 0.25);
        if (d >= in.strokeExtents.y - 1.0) {
            let shadow = roundedBoxShadow(
                -halfSize - vec2<f32>(in.strokeExtents.y),
                halfSize + vec2<f32>(in.strokeExtents.y),
                centered - in.shadowOffset,
                sigma,
                maxCornerRadius + in.strokeExtents.y
            ) * in.shadowOpacity;
            background = vec4<f32>(in.shadowColor.rgb * shadow, shadow);
        }
    }

    let halfStrokeWidth = (in.strokeExtents.x + in.strokeExtents.y) * 0.5;
    // Hatches affect the stroke band, never the nominal fill beneath it.
    let fillDistance = d;
    let patternType = i32(in.hatchPattern);
    if (halfStrokeWidth > 0.0 && patternType > 0) {
        // Hatch coordinates in Core's GLSL rect shader use a bottom-left Y
        // axis, while WebGPU's pixel coordinates grow downward.
        d = max(
            d,
            halfStrokeWidth - in.strokeExtents.x - hatchPattern(
                vec2<f32>(centered.x, -centered.y),
                halfStrokeWidth,
                patternType
            )
        );
    }

    return distanceToColor(fillDistance, d, fillColor, strokeColor, background, in.strokeExtents, in.opacityFactors.x);
}

@fragment
fn fs_main(in: VSOut) -> @location(0) vec4<f32> {
#if defined(PLACEMENT_ENABLED)
    if (clipToPlacement && !isInsidePlacementClip(in.pos, in.placementClip)) { discard; }
#endif
    return shade(in) * select(in.opacityFactors.y, 1.0, pickingEnabled);
}
`;

export default class RectProgram extends BaseProgram {
    /** @type {(() => boolean) | undefined} @protected */
    _checkOpaqueUniforms;

    #opaqueUniforms = false;

    /** @override @param {Parameters<typeof describeSeries>[0]} channels */
    static describeSeries(channels) {
        return describeSeries(
            channels,
            undefined,
            determineRectAntialiasing(channels) === "multisample"
                ? isFillRamp
                : undefined
        );
    }

    /** @type {import("./internal/scaleResources.js").RangeTexture[]} */
    #ramps = [];

    /** @param {ConstructorParameters<typeof BaseProgram>} args */
    constructor(...args) {
        super(...args);

        if (this.antialiasing !== "multisample") return;

        const test = this.#checkChannelComponent.bind(this);
        const fills = [
            test("fill", 1, 3),
            test("fillOpacity", 1),
            test("opacity", 1),
        ];
        const fullMinOpacity = test("minOpacity", 1);
        const noExpansion = [
            test("minOpacity", 0),
            test("minWidth", 0),
            test("minHeight", 0),
        ];
        this._checkOpaqueUniforms = () =>
            fills.every((check) => check()) &&
            (fullMinOpacity() || noExpansion.every((check) => check()));
        this.#opaqueUniforms = this._checkOpaqueUniforms();
    }

    /** @override @protected */
    get opaque() {
        // Texture writes take effect immediately, even inside a slot batch.
        if (!this.#opaqueUniforms || !this._seriesBuffers.finite) return false;
        for (const texture of this.#ramps) {
            if (!texture.opaque) return false;
        }
        return true;
    }

    /** @override @protected */
    get specializePlacementClip() {
        return true;
    }

    /**
     * @override
     * @protected
     * @returns {GPUPrimitiveTopology}
     */
    get primitiveTopology() {
        return "triangle-strip";
    }

    /** @override */
    get verticesPerInstance() {
        return 4;
    }

    /** @override */
    _writeUniforms() {
        super._writeUniforms();
        // Uniform-based eligibility follows the values uploaded at the batch boundary.
        if (this._checkOpaqueUniforms)
            this.#opaqueUniforms = this._checkOpaqueUniforms();
    }

    /**
     * Track palette alpha for draw-time checks and return the domain check for
     * uniform uploads.
     * @param {string} name
     * @param {Float32Array} values
     * @returns {(() => boolean) | undefined}
     */
    #registerRamp(name, values) {
        const texture = this.getScaleRangeTexture(name);
        const domain = this._uniformBufferState.entries.get(
            DOMAIN_PREFIX + name
        );
        if (!texture || !domain?.arrayLength) return;

        this.#ramps.push(texture);
        const start = domain.offset / 4;
        const stops = values.subarray(start, start + domain.arrayLength * 4);
        return () => isFiniteLinearDomain(stops);
    }

    /**
     * A selection can activate any branch. Capture literal values at program
     * creation and inspect live values in the same uniform data sent to WGSL.
     * @param {string} name
     * @param {number} expected
     * @param {number} [component]
     * @returns {() => boolean}
     */
    #checkChannelComponent(name, expected, component = 0) {
        const { data, entries } = this._uniformBufferState;
        const values = new Float32Array(data);
        /** @type {(() => boolean)[]} */
        const checks = [];
        /** @type {Pick<import("../../index.d.ts").ChannelCondition, "channelName"|"value">[]} */
        const branches = [
            { channelName: name },
            ...(this._channels[name].conditions ?? []),
        ];
        for (const { channelName, value: literal } of branches) {
            const channel = channelName
                ? this._channels[channelName]
                : undefined;
            const scale = channel?.scale;
            if (channel && isFillRamp(channelName, channel)) {
                const checkDomain = this.#registerRamp(channelName, values);
                if (!checkDomain) return () => false;
                checks.push(checkDomain);
                continue;
            }
            let value = channel ? undefined : literal;
            let uniform;
            // The built-in threshold shader returns exactly one range entry.
            if (
                scale?.type === "threshold" &&
                scale.definition === thresholdScaleDef
            ) {
                uniform = entries.get(RANGE_PREFIX + channelName);
            } else if (channel) {
                if (
                    !isValueChannelConfig(channel) ||
                    (scale && scale.type !== "identity")
                )
                    return () => false;
                if (channel.dynamic) uniform = entries.get("u_" + channelName);
                else value = channel.value;
            }
            if (value !== undefined) {
                const components = typeof value === "number" ? [value] : value;
                if ((components[component] ?? 0) !== expected)
                    return () => false;
                continue;
            }
            if (uniform?.type !== "f32" || component >= uniform.components)
                return () => false;
            const { offset, stride = 0, arrayLength = 1 } = uniform;
            const start = offset / 4 + component;
            checks.push(() => {
                for (let i = 0; i < arrayLength; i++) {
                    if (values[start + i * (stride / 4)] !== expected)
                        return false;
                }
                return true;
            });
        }
        return () => checks.every((check) => check());
    }

    /** @override * @protected
     */
    _resolveAntialiasing() {
        return determineRectAntialiasing(this._channels);
    }

    /**
     * @returns {Record<string, import("../utils/channelSpecUtils.js").ChannelSpec>}
     */
    static get channelSpecs() {
        return RECT_CHANNEL_SPECS;
    }

    /**
     * @returns {string}
     */
    get shaderBody() {
        return `const USE_MULTISAMPLE_EDGE_COVERAGE = ${
            this.antialiasing === "multisample"
        };\n${RECT_SHADER_BODY}`;
    }

    /**
     * @param {string} name
     * @returns {[number, number] | undefined}
     */
    getDefaultScaleRange(name) {
        if (!this.renderer?._globals) {
            return undefined;
        }
        if (name === "x" || name === "x2") {
            return [0, this.renderer._globals.width];
        }
        if (name === "y" || name === "y2") {
            return [0, this.renderer._globals.height];
        }
        return undefined;
    }
}

/**
 * Clamping to monotone, distinct f32 stops keeps the ramp coordinate finite.
 * @param {Float32Array} stops Domain uniforms store one stop per vec4.
 */
function isFiniteLinearDomain(stops) {
    const span = Math.fround(stops.at(-4) - stops[0]);
    if (!Number.isFinite(span)) return false;
    const direction = Math.sign(span);
    const minNormalF32 = 2 ** -126;
    for (let i = 4; i < stops.length; i += 4) {
        if (!(direction * (stops[i] - stops[i - 4]) >= minNormalF32))
            return false;
    }
    return true;
}

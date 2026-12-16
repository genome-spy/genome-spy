import {
    POSITION_CLAMP_CHANNEL_SPECS,
    POSITION_CLAMP_WGSL,
} from "./positionClamping.js";
import BaseProgram from "./internal/baseProgram.js";
import { initializePropertySlots } from "./internal/propertySlots.js";

/** @type {Record<string, import("../utils/channelSpecUtils.js").ChannelSpec>} */
const RIBBON_CHANNEL_SPECS = {
    ...POSITION_CLAMP_CHANNEL_SPECS,
    uniqueId: { type: "u32", components: 1, optional: true },
    x: { type: "f32", components: 1 },
    x2: { type: "f32", components: 1 },
    y: { type: "f32", components: 1 },
    y2: { type: "f32", components: 1 },
    xOffset: { type: "f32", components: 1, default: 0 },
    x2Offset: { type: "f32", components: 1, default: 0 },
    yOffset: { type: "f32", components: 1, default: 0 },
    y2Offset: { type: "f32", components: 1, default: 0 },
    fill: { type: "f32", components: 4, default: [0, 0, 0, 1] },
    stroke: { type: "f32", components: 4, default: [0, 0, 0, 1] },
    opacity: { type: "f32", components: 1, default: 1 },
    fillOpacity: { type: "f32", components: 1, default: 1 },
    strokeOpacity: { type: "f32", components: 1, default: 1 },
    strokeWidth: { type: "f32", components: 1, default: 0 },

    xEnd: { type: "f32", components: 1, optional: true },
    x2End: { type: "f32", components: 1, optional: true },
    yEnd: { type: "f32", components: 1, optional: true },
    y2End: { type: "f32", components: 1, optional: true },
};

const SECTIONS = 24;
const RIBBON_SHADER_BODY = /* wgsl */ `
${POSITION_CLAMP_WGSL}

struct VSOut {
    @builtin(position) pos: vec4<f32>,
    @location(0) point: vec2<f32>,
    @location(1) @interpolate(flat) edges: vec4<f32>,
    @location(2) @interpolate(flat) height: f32,
    @location(3) @interpolate(flat) radius: f32,
    @location(4) @interpolate(flat) fill: vec4<f32>,
    @location(5) @interpolate(flat) stroke: vec4<f32>,
    @location(6) @interpolate(flat) pickId: u32,
    @location(7) @interpolate(flat) opacity: f32,
#if defined(PLACEMENT_ENABLED)
    @location(15) @interpolate(flat) placementClip: vec4<f32>,
#endif
};

@vertex
fn vs_main(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> VSOut {
    var out: VSOut;
    if (!isInstanceVisible(i) || !isPlacementVisible(i)) { return out; }
    let off = vec2<f32>(getScaled_xOffset(i), getScaled_yOffset(i));
    let off2 = vec2<f32>(getScaled_x2Offset(i), getScaled_y2Offset(i));
    let start = projectClampedPosition(vec2<f32>(getScaled_x(i), getScaled_y(i)), off, i);
    let finish = projectClampedPosition(vec2<f32>(getScaled_x2(i), getScaled_y2(i)), off2, i);
#if defined(xEnd_DEFINED)
    let a = start;
    let c = finish;
    let b = projectClampedPosition(vec2<f32>(getScaled_xEnd(i), getScaled_y(i)), off, i).x;
    let d = projectClampedPosition(vec2<f32>(getScaled_x2End(i), getScaled_y2(i)), off2, i).x;
#endif
#if defined(yEnd_DEFINED)
    let a = start.yx;
    let c = finish.yx;
    let b = projectClampedPosition(vec2<f32>(getScaled_x(i), getScaled_yEnd(i)), off, i).y;
    let d = projectClampedPosition(vec2<f32>(getScaled_x2(i), getScaled_y2End(i)), off2, i).y;
#endif
    let h = abs(c.y - a.y);
    if (h == 0.0 || (a.x == b && c.x == d)) { return out; }
    out.height = h;
    out.edges = vec4<f32>(a.x, b, c.x, d);
    let fill = getScaled_fill(i);
    let stroke = getScaled_stroke(i);
    out.fill = premultiplyAlpha(vec4<f32>(fill.rgb, fill.a * getScaled_fillOpacity(i)));
    out.stroke = premultiplyAlpha(vec4<f32>(stroke.rgb, stroke.a * getScaled_strokeOpacity(i)));
    out.opacity = getScaled_opacity(i);
    out.radius = max(0.0, getScaled_strokeWidth(i)) * 0.5;
#if defined(uniqueId_DEFINED)
    out.pickId = getScaled_uniqueId(i) + 1u;
#endif
#if defined(PLACEMENT_ENABLED)
    out.placementClip = placementClipBounds(i);
#endif

    // Cover both monotone sides throughout each strip cell. Expand the
    // parameter range by the stroke fringe divided by the minimum slope.
    let stepT = 1.0 / ${SECTIONS}.0;
    let t = f32(v / 2u) * stepT;
    let pad = out.radius + 1.0 / globals.dpr;
    let reach = stepT + 1.34 * pad / h;
    var bounds = clamp(t + vec2<f32>(-reach, reach), vec2<f32>(0.0), vec2<f32>(1.0));
    if (params.uCurved != 0u) { bounds = bounds * bounds * (3.0 - 2.0 * bounds); }
    let xs = mix(out.edges.xyxy, out.edges.zwzw, bounds.xxyy);
    let x = select(max(max(xs.x, xs.y), max(xs.z, xs.w)) + pad,
        min(min(xs.x, xs.y), min(xs.z, xs.w)) - pad, v % 2u == 0u);
    let u = select(t, (3.0 * t - smoothstep(0.0, 1.0, t)) * 0.5, params.uCurved != 0u);
    let y = u * h + select(select(0.0, pad, t >= 1.0), -pad, t == 0.0);
    out.point = vec2<f32>(x, y);
    var p = vec2<f32>(x, a.y + sign(c.y - a.y) * y);
#if defined(yEnd_DEFINED)
    p = p.yx;
#endif
    out.pos = vec4<f32>(localPixelToClip(p), 0.0, 1.0);
    return out;
}

fn capDistance(p: vec2<f32>, ends: vec2<f32>) -> f32 {
    return length(vec2<f32>(p.x - clamp(p.x, min(ends.x, ends.y), max(ends.x, ends.y)), p.y));
}

fn ribbonDistance(p: vec2<f32>, edges: vec4<f32>, h: f32) -> f32 {
    // Invert the common longitudinal cubic, whose derivative is at least 0.75.
    let curved = params.uCurved != 0u;
    let u = clamp(p.y / h, 0.0, 1.0);
    var t = u;
    if (curved) {
        for (var k = 0; k < 3; k++) {
            t -= (3.0 * t - smoothstep(0.0, 1.0, t) - 2.0 * u) / (3.0 - 6.0 * t * (1.0 - t));
        }
    }
    let sides = mix(edges.xy, edges.zw, select(t, smoothstep(0.0, 1.0, t), curved));
    let inside = p.y >= 0.0 && p.y <= h &&
        p.x >= min(sides.x, sides.y) && p.x <= max(sides.x, sides.y);

    // Invert the dominant axis to start near shallow bends, even at a cap.
    let span = edges.zw - edges.xy;
    var q = vec2<f32>(t);
    let shallow = abs(span) > vec2<f32>(h);
    if (curved && any(shallow)) {
        let s = clamp((p.x - edges.xy) * sign(span) / max(abs(span), vec2<f32>(h)), vec2<f32>(0.0), vec2<f32>(1.0));
        q = select(q, 0.5 - sin(asin(1.0 - 2.0 * s) / 3.0), shallow);
    }
    // Keep positive curvature in the Newton denominator on tight bends.
    var squared: vec2<f32>;
    for (var k = 0; k <= 3; k++) {
        let s = select(q, q * q * (3.0 - 2.0 * q), curved);
        let dx = mix(edges.xy, edges.zw, s) - p.x;
        let dy = select(q, (3.0 * q - s) * 0.5, curved) * h - p.y;
        squared = dx * dx + dy * dy;
        let ds = select(vec2<f32>(1.0), 6.0 * q * (1.0 - q), curved);
        let vx = ds * span;
        let vy = (3.0 - ds) * 0.5 * h;
        let bend = select(vec2<f32>(0.0), (6.0 - 12.0 * q) * (dx * span - dy * h * 0.5), curved);
        q = clamp(q - (dx * vx + dy * vy) / (vx * vx + vy * vy + max(bend, vec2<f32>(0.0))), vec2<f32>(0.0), vec2<f32>(1.0));
    }
    let d = min(sqrt(min(squared.x, squared.y)), min(
        capDistance(p, edges.xy),
        capDistance(p - vec2<f32>(0.0, h), edges.zw)));
    return select(d, -d, inside);
}

fn shade(in: VSOut) -> vec4<f32> {
    let d = ribbonDistance(in.point, in.edges, in.height);
    if (pickingEnabled) {
        if (!(d <= 0.0 && in.fill.a > 0.0) &&
            !(abs(d) <= in.radius && in.radius > 0.0 && in.stroke.a > 0.0)) { discard; }
        return vec4<f32>(1.0);
    }
    let ci = clamp((-d - in.radius) * globals.dpr + 0.5, 0.0, 1.0);
    let cf = clamp(-d * globals.dpr + 0.5, 0.0, 1.0);
    let co = clamp((in.radius - d) * globals.dpr + 0.5, 0.0, 1.0);
    return (in.fill * (cf - (cf - ci) * in.stroke.a) + in.stroke * (co - ci)) * in.opacity;
}

@fragment
fn fs_main(in: VSOut) -> @location(0) vec4<f32> {
#if defined(PLACEMENT_ENABLED)
    if (!isInsidePlacementClip(in.pos, in.placementClip)) { discard; }
#endif
    return shade(in);
}
`;

export default class RibbonProgram extends BaseProgram {
    get propertySlotDefinitions() {
        return {
            linkShape: {
                uniform: "uCurved",
                default: "diagonal",
                encode: (/** @type {string} */ shape) => {
                    if (shape !== "line" && shape !== "diagonal")
                        throw new Error(
                            "Unsupported ribbon linkShape: " + shape
                        );
                    return shape === "diagonal" ? 1 : 0;
                },
            },
        };
    }

    /** @protected */
    _initializeExtraUniforms() {
        initializePropertySlots(this, this.propertySlotDefinitions);
    }

    get channelSpecs() {
        return RIBBON_CHANNEL_SPECS;
    }
    get shaderBody() {
        return RIBBON_SHADER_BODY;
    }

    /** @returns {GPUPrimitiveTopology} */
    get primitiveTopology() {
        return "triangle-strip";
    }

    get verticesPerInstance() {
        return (SECTIONS + 1) * 2;
    }

    /** @returns {{ name: string, type: import("../../types.js").ScalarType, components: 1|2|4 }[]} */
    getExtraUniformLayout() {
        return [{ name: "uCurved", type: "u32", components: 1 }];
    }
}

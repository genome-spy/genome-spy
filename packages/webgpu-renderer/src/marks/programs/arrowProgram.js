import { SPAN_CHANNEL_SPECS } from "./spanChannels.js";
import { POSITION_CLAMP_WGSL } from "./positionClamping.js";
import BaseProgram from "./internal/baseProgram.js";
import { initializePropertySlots } from "./internal/propertySlots.js";

/** @typedef {import("../../index.js").ChannelConfigInput} ChannelConfigInput */

const HEAD_SHAPES = ["triangle", "open"];
const HEAD_PLACEMENTS = ["inside", "outside"];

/** @param {number} angle */
function headAngleToSlope(angle) {
    const clamped = Math.min(Math.max(angle, 1), 90);
    return 1 / Math.max(Math.tan((clamped * Math.PI) / 180), 1e-6);
}

/** @param {string} value */
function encodeHeadShape(value) {
    const index = HEAD_SHAPES.indexOf(value);
    if (index < 0) {
        throw new Error(`Unknown arrow head shape: ${String(value)}`);
    }
    return index;
}

/** @param {string} value */
function encodeHeadPlacement(value) {
    const index = HEAD_PLACEMENTS.indexOf(value);
    if (index < 0) {
        throw new Error(`Unknown arrow head placement: ${String(value)}`);
    }
    return index;
}

/** @type {Record<string, import("../utils/channelSpecUtils.js").ChannelSpec>} */
export const ARROW_CHANNEL_SPECS = {
    ...SPAN_CHANNEL_SPECS,
    fill: { type: "f32", components: 4, default: [0, 0, 0, 1] },
    stroke: { type: "f32", components: 4, default: [0, 0, 0, 1] },
    opacity: { type: "f32", components: 1, default: 1 },
    fillOpacity: { type: "f32", components: 1, default: 1 },
    strokeOpacity: { type: "f32", components: 1, default: 1 },
    strokeWidth: { type: "f32", components: 1, default: 1 },
    strokeAlign: { type: "u32", components: 1, default: 1 },
    size: { type: "f32", components: 1, default: 8 },
    direction: { type: "u32", components: 1, default: 0 },
};

const ARROW_SHADER_BODY = /* wgsl */ `
${POSITION_CLAMP_WGSL}

const DIRECTION_FORWARD: u32 = 0u;
const DIRECTION_REVERSE: u32 = 1u;
const DIRECTION_BOTH: u32 = 2u;
const DIRECTION_NONE: u32 = 3u;
const HEAD_TRIANGLE: u32 = 0u;
const HEAD_OPEN: u32 = 1u;
const PLACEMENT_INSIDE: u32 = 0u;

struct VSOut {
#if defined(PLACEMENT_ENABLED)
    @location(15) @interpolate(flat) placementClip: vec4<f32>,
#endif
    @builtin(position) pos: vec4<f32>,
    @location(0) local: vec2<f32>,
    @location(1) @interpolate(flat) halfLength: f32,
    @location(2) @interpolate(flat) headHalfWidth: f32,
    @location(3) @interpolate(flat) stemHalfWidth: f32,
    @location(4) @interpolate(flat) headSlope: f32,
    @location(5) @interpolate(flat) notchSlope: f32,
    @location(6) @interpolate(flat) fill: vec4<f32>,
    @location(7) @interpolate(flat) stroke: vec4<f32>,
    @location(8) @interpolate(flat) strokeExtents: vec2<f32>,
    @location(9) @interpolate(flat) direction: u32,
    @location(10) @interpolate(flat) headSpacing: f32,
    @location(11) @interpolate(flat) pickId: u32,
    @location(12) @interpolate(flat) headStrokeWidth: f32,
    @location(13) @interpolate(flat) opacity: f32,
    @location(14) @interpolate(flat) projectedTip: f32,
};

fn culledArrow() -> VSOut {
    var out: VSOut;
#if defined(PLACEMENT_ENABLED)
    out.placementClip = vec4<f32>(-1e9);
#endif
    out.pos = vec4<f32>(0.0);
    out.local = vec2<f32>(0.0);
    out.halfLength = 0.0;
    out.headHalfWidth = 0.0;
    out.stemHalfWidth = 0.0;
    out.headSlope = 0.0;
    out.notchSlope = 0.0;
    out.fill = vec4<f32>(0.0);
    out.stroke = vec4<f32>(0.0);
    out.strokeExtents = vec2<f32>(0.0);
    out.direction = 0u;
    out.headSpacing = 0.0;
    out.projectedTip = 0.0;
    out.pickId = 0u;
    out.headStrokeWidth = 0.0;
    out.opacity = 0.0;
    return out;
}

fn distanceToRatio(d: f32) -> f32 {
    return clamp(d * globals.dpr + 0.5, 0.0, 1.0);
}

fn distanceToColor(d: f32, fill: vec4<f32>, stroke: vec4<f32>, strokeExtents: vec2<f32>) -> vec4<f32> {
    let fillColor = premultiplyAlpha(fill);
    let strokeColor = premultiplyAlpha(stroke);
    if (strokeExtents.x + strokeExtents.y > 0.0) {
        let ci = distanceToRatio(-d - strokeExtents.x);
        let cf = distanceToRatio(-d);
        let co = distanceToRatio(strokeExtents.y - d);
        return ci * fillColor
            + (cf - ci) * (strokeColor + (1.0 - strokeColor.a) * fillColor)
            + (co - cf) * strokeColor;
    }
    return fillColor * distanceToRatio(-d);
}

fn boxDistance(p: vec2<f32>, halfSize: vec2<f32>) -> f32 {
    let q = abs(p) - halfSize;
    return length(max(q, vec2<f32>(0.0))) + min(max(q.x, q.y), 0.0);
}

fn stemDistance(
    p: vec2<f32>,
    halfLength: f32,
    halfWidth: f32,
    headSlope: f32,
    bidirectional: bool
) -> f32 {
    if (halfWidth <= 0.0) {
        return 1e20;
    }
    let headSideLength = halfWidth * headSlope;
    var startNotchLength = 0.0;
    if (params.uStartNotch != 0u) {
        startNotchLength = min(
            halfWidth * headSlope,
            max(2.0 * halfLength - params.uMinStemLength, 0.0)
        );
    }
    if (bidirectional) {
        return polygonDistance(
            p,
            array<vec2<f32>, 6>(
                vec2<f32>(halfLength, 0.0),
                vec2<f32>(halfLength - headSideLength, halfWidth),
                vec2<f32>(-halfLength + headSideLength, halfWidth),
                vec2<f32>(-halfLength, 0.0),
                vec2<f32>(-halfLength + headSideLength, -halfWidth),
                vec2<f32>(halfLength - headSideLength, -halfWidth)
            )
        );
    }
    return polygonDistance(
        p,
        array<vec2<f32>, 6>(
            vec2<f32>(halfLength, 0.0),
            vec2<f32>(halfLength - headSideLength, halfWidth),
            vec2<f32>(-halfLength, halfWidth),
            vec2<f32>(-halfLength + startNotchLength, 0.0),
            vec2<f32>(-halfLength, -halfWidth),
            vec2<f32>(halfLength - headSideLength, -halfWidth)
        )
    );
}

fn polygonDistance(p: vec2<f32>, vertices: array<vec2<f32>, 6>) -> f32 {
    var distance = length(p - vertices[0]);
    var inside = false;
    for (var i = 0u; i < 6u; i++) {
        let j = (i + 1u) % 6u;
        let a = vertices[i];
        let b = vertices[j];
        let edge = b - a;
        let projection = a + edge * clamp(dot(p - a, edge) / max(dot(edge, edge), 0.0001), 0.0, 1.0);
        distance = min(distance, length(p - projection));
        if ((a.y > p.y) != (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) {
            inside = !inside;
        }
    }
    return select(distance, -distance, inside);
}

fn headNotchOffset(
    halfWidth: f32,
    headSlope: f32,
    notchSlope: f32,
    strokeWidth: f32
) -> f32 {
    if (halfWidth <= 0.0) {
        return 0.0;
    }
    let headAxisLength = halfWidth * headSlope;
    let topOuter = vec2<f32>(headAxisLength, halfWidth);
    let normalOffset = strokeWidth * normalize(vec2<f32>(halfWidth, -headAxisLength));
    let topInner = topOuter + normalOffset;
    return topInner.x - topInner.y * notchSlope;
}

fn headDistance(
    p: vec2<f32>,
    tip: f32,
    halfWidth: f32,
    headSlope: f32,
    notchSlope: f32,
    strokeWidth: f32
) -> f32 {
    if (halfWidth <= 0.0) {
        return 1e20;
    }
    let headAxisLength = halfWidth * headSlope;
    let topOuter = vec2<f32>(headAxisLength, halfWidth);
    let bottomOuter = vec2<f32>(headAxisLength, -halfWidth);
    let normalOffset = strokeWidth * normalize(vec2<f32>(halfWidth, -headAxisLength));
    let topInner = topOuter + normalOffset;
    let bottomInner = bottomOuter + vec2<f32>(normalOffset.x, -normalOffset.y);
    let notch = headNotchOffset(
        halfWidth,
        headSlope,
        notchSlope,
        strokeWidth
    );
    let headPosition = vec2<f32>(tip - p.x, p.y);
    if (strokeWidth <= 0.0) {
        return polygonDistance(
            headPosition,
            array<vec2<f32>, 6>(
                vec2<f32>(0.0, 0.0),
                topOuter,
                vec2<f32>(notch, 0.0),
                bottomOuter,
                vec2<f32>(-0.0001, -0.0001),
                vec2<f32>(-0.0001, 0.0001)
            )
        );
    }
    return polygonDistance(
        headPosition,
        array<vec2<f32>, 6>(
            vec2<f32>(0.0, 0.0),
            topOuter,
            topInner,
            vec2<f32>(notch, 0.0),
            bottomInner,
            bottomOuter
        )
    );
}

fn triangleHeadStemJoinLength(
    stemHalfWidth: f32,
    headHalfWidth: f32,
    headSlope: f32,
    notchSlope: f32
) -> f32 {
    let clampedNotchSlope = min(notchSlope, headSlope);
    return headHalfWidth * headSlope
        - (headHalfWidth - stemHalfWidth) * clampedNotchSlope;
}

fn effectiveHeadSlope(
    halfLength: f32,
    headHalfWidth: f32,
    stemHalfWidth: f32,
    configuredHeadSlope: f32,
    configuredNotchSlope: f32,
    headRepeat: bool,
    bidirectional: bool
) -> f32 {
    if (headRepeat || stemHalfWidth < 0.0) {
        return configuredHeadSlope;
    }
    if (params.uHeadPlacement != PLACEMENT_INSIDE) {
        if (
            bidirectional
            || params.uStartNotch == 0u
            || stemHalfWidth <= 0.0
        ) {
            return configuredHeadSlope;
        }
        let maxStartNotchLength = max(
            halfLength * 2.0 - params.uMinStemLength,
            0.0
        );
        return min(configuredHeadSlope, maxStartNotchLength / stemHalfWidth);
    }
    if (params.uHeadShape != HEAD_TRIANGLE) {
        return configuredHeadSlope;
    }

    let availableJoinLength = max(
        halfLength * 2.0 - params.uMinStemLength,
        0.0
    );
    let maxJoinLength = select(
        availableJoinLength,
        availableJoinLength * 0.5,
        bidirectional
    );
    let configuredJoinLength = triangleHeadStemJoinLength(
        stemHalfWidth,
        headHalfWidth,
        configuredHeadSlope,
        configuredNotchSlope
    );
    if (configuredJoinLength <= maxJoinLength) {
        return configuredHeadSlope;
    }

    let boundaryJoinLength = stemHalfWidth * configuredNotchSlope;
    if (maxJoinLength < boundaryJoinLength) {
        return clamp(maxJoinLength / stemHalfWidth, 0.0, configuredHeadSlope);
    }
    return clamp(
        (maxJoinLength + (headHalfWidth - stemHalfWidth) * configuredNotchSlope)
            / headHalfWidth,
        0.0,
        configuredHeadSlope
    );
}

fn arrowDistance(in: VSOut) -> f32 {
    if (in.direction == DIRECTION_NONE) {
        return boxDistance(in.local, vec2<f32>(in.halfLength, in.stemHalfWidth));
    }
    var p = in.local;
    let bidirectional = in.direction == DIRECTION_BOTH;
    if (in.direction == DIRECTION_REVERSE) {
        p.x = -p.x;
    }

    var stem = 1e20;
    if (in.stemHalfWidth > 0.0) {
        stem = stemDistance(
            p,
            in.halfLength,
            in.stemHalfWidth,
            in.headSlope,
            bidirectional
        );
    }

    var head = 1e20;
    if (in.headSpacing >= 0.0) {
        let headAxisLength = in.headHalfWidth * in.headSlope;
        let headStrokeLength = in.headStrokeWidth
            / length(vec2<f32>(in.headSlope, 1.0));
        let footprint = headAxisLength + headStrokeLength;
        let spacing = max(in.headSpacing, footprint);
        if (spacing <= 0.0) { return stem; }
        var offset = 0.0;
        if (params.uHeadAnchor == 1u) {
            // Align head centers, including on the reverse strand.
            let center = in.projectedTip - footprint * 0.5;
            offset = center - floor(center / spacing) * spacing;
            if (offset + footprint > in.halfLength * 2.0) { return stem; }
        }
        let firstTip = in.halfLength - offset;
        let lastHead = floor(max(firstTip + in.halfLength - footprint, 0.0) / spacing);
        let distanceFromStart = firstTip - p.x;
        // Nominal footprints do not overlap. The two bracketing admitted heads
        // suffice; clamping also retains their borders beyond either endpoint.
        let index = clamp(floor((distanceFromStart - footprint * 0.5) / spacing), 0.0, lastHead);
        for (var neighbor = 0u; neighbor < 2u; neighbor++) {
            let headIndex = min(index + f32(neighbor), lastHead);
            head = min(head, headDistance(
                p,
                firstTip - headIndex * spacing,
                in.headHalfWidth,
                in.headSlope,
                in.notchSlope,
                in.headStrokeWidth
            ));
        }
    } else {
        head = headDistance(
            p,
            in.halfLength,
            in.headHalfWidth,
            in.headSlope,
            in.notchSlope,
            in.headStrokeWidth
        );
        if (bidirectional) {
            head = min(
                head,
                headDistance(
                    vec2<f32>(-p.x, p.y),
                    in.halfLength,
                    in.headHalfWidth,
                    in.headSlope,
                    in.notchSlope,
                    in.headStrokeWidth
                )
            );
        }
    }

    return min(stem, head);
}

fn shade(in: VSOut) -> vec4<f32> {
    let d = arrowDistance(in);
    if (pickingEnabled) {
        if (d >= in.strokeExtents.y) { discard; }
        return vec4<f32>(1.0);
    }
    var fill = in.fill;
    var stroke = in.stroke;
    return distanceToColor(d, fill, stroke, in.strokeExtents);
}

@vertex
fn vs_main(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> VSOut {
    if (!isInstanceVisible(i) || !isPlacementVisible(i)) {
        return culledArrow();
    }

    var quad = array<vec2<f32>, 6>(
        vec2<f32>(0, 0), vec2<f32>(1, 0), vec2<f32>(0, 1),
        vec2<f32>(0, 1), vec2<f32>(1, 0), vec2<f32>(1, 1)
    );
    let local = quad[v];
    let a = projectClampedPosition(vec2<f32>(getScaled_x(i), getScaled_y(i)),
        vec2<f32>(getScaled_xOffset(i), getScaled_yOffset(i)), i);
    let b = projectClampedPosition(vec2<f32>(getScaled_x2(i), getScaled_y2(i)),
        vec2<f32>(getScaled_x2Offset(i), getScaled_y2Offset(i)), i);
    var tangent = b - a;
    let lengthInPixels = length(tangent);
    let direction = u32(getScaled_direction(i));
    let headless = direction == DIRECTION_NONE;
    if (lengthInPixels == 0.0 || (headless && params.uStem == 0u)) {
        return culledArrow();
    }
    let axis = normalize(tangent);
    let normal = vec2<f32>(-axis.y, axis.x);
    let arrowSize = max(getScaled_size(i), params.uMinSize);
    let headHalfWidth = select(max(params.uHeadWidth * arrowSize * 0.5, 0.0), 0.0, headless);
    let stemHalfWidth = select(-arrowSize * 0.5, arrowSize * 0.5, params.uStem != 0u);
    let bidirectional = direction == DIRECTION_BOTH;
    let headRepeat = params.uHeadSpacing >= 0.0 && !bidirectional && !headless;
    let headSlope = effectiveHeadSlope(
        lengthInPixels * 0.5,
        headHalfWidth,
        stemHalfWidth,
        params.uHeadSlope,
        params.uHeadNotchSlope,
        headRepeat,
        bidirectional
    );
    let notchSlope = select(
        min(params.uHeadNotchSlope, headSlope),
        headSlope,
        params.uHeadShape == HEAD_OPEN
    );
    let headStrokeWidth = select(0.0, abs(stemHalfWidth) * 2.0, params.uHeadShape == HEAD_OPEN && !headless);
    let outsideHeadOffset = select(
        0.0,
        headNotchOffset(
            headHalfWidth,
            headSlope,
            notchSlope,
            headStrokeWidth
        ),
        params.uHeadPlacement != PLACEMENT_INSIDE
    );
    let strokeWidth = max(getScaled_strokeWidth(i), 0.0);
    let outset = strokeWidth * f32(getScaled_strokeAlign(i)) * 0.5;
    let padding = 1.0 / globals.dpr + outset + max(headHalfWidth, abs(stemHalfWidth));
    var startExpansion = 0.0;
    var endExpansion = 0.0;
    if (direction == DIRECTION_REVERSE) {
        startExpansion = outsideHeadOffset;
    } else if (direction == DIRECTION_FORWARD) {
        endExpansion = outsideHeadOffset;
    } else {
        startExpansion = outsideHeadOffset;
        endExpansion = outsideHeadOffset;
    }
    let geometryStart = -lengthInPixels * 0.5 - startExpansion;
    let geometryEnd = lengthInPixels * 0.5 + endExpansion;
    let geometryHalfLength = (geometryEnd - geometryStart) * 0.5;
    let geometryCenter = (geometryStart + geometryEnd) * 0.5;
    let quadHalfLength = geometryHalfLength + padding;
    let centre = (a + b) * 0.5;
    let axisPosition = geometryCenter + (local.x - 0.5) * (quadHalfLength * 2.0);
    let normalPosition = (local.y - 0.5) * (max(headHalfWidth, abs(stemHalfWidth)) * 2.0 + padding * 2.0);
    let position = centre + axis * axisPosition + normal * normalPosition;
    let clip = localPixelToClip(position);
    var out: VSOut;
#if defined(PLACEMENT_ENABLED)
    out.placementClip = placementClipBounds(i);
#endif
    out.pos = vec4<f32>(clip, 0.0, 1.0);
    out.local = vec2<f32>(axisPosition - geometryCenter, normalPosition);
    out.halfLength = geometryHalfLength;
    out.headHalfWidth = headHalfWidth;
    out.stemHalfWidth = stemHalfWidth;
    out.headSlope = headSlope;
    out.notchSlope = notchSlope;
    let fill = getScaled_fill(i);
    let stroke = getScaled_stroke(i);
    out.fill = vec4<f32>(fill.rgb, fill.a * getScaled_fillOpacity(i));
    out.stroke = vec4<f32>(stroke.rgb, stroke.a * getScaled_strokeOpacity(i));
    out.strokeExtents = vec2<f32>(strokeWidth - outset, outset);
    out.direction = direction;
    out.headSpacing = select(-1.0, params.uHeadSpacing * arrowSize, headRepeat);
    out.projectedTip = select(dot(b, axis) + endExpansion,
        dot(a, -axis) + startExpansion, direction == DIRECTION_REVERSE);
    out.headStrokeWidth = headStrokeWidth;
    out.opacity = getScaled_opacity(i);
    out.pickId = 0u;
#if defined(uniqueId_DEFINED)
    out.pickId = getScaled_uniqueId(i) + 1u;
#endif
    return out;
}

@fragment
fn fs_main(in: VSOut) -> @location(0) vec4<f32> {
#if defined(PLACEMENT_ENABLED)
    if (!isInsidePlacementClip(in.pos, in.placementClip)) { discard; }
#endif
    return shade(in) * select(in.opacity, 1.0, pickingEnabled);
}
`;

export default class ArrowProgram extends BaseProgram {
    get propertySlotDefinitions() {
        return {
            headAngle: {
                uniform: "uHeadSlope",
                default: 45,
                encode: headAngleToSlope,
            },
            headNotchAngle: {
                uniform: "uHeadNotchSlope",
                default: 90,
                encode: headAngleToSlope,
            },
            minSize: { uniform: "uMinSize", default: 1 },
            headWidth: { uniform: "uHeadWidth", default: 3 },
            startNotch: {
                uniform: "uStartNotch",
                default: false,
                encode: (/** @type {boolean} */ value) => (value ? 1 : 0),
            },
            minStemLength: { uniform: "uMinStemLength", default: 0 },
            headSpacing: {
                uniform: "uHeadSpacing",
                default: /** @type {number | null} */ (null),
                encode: (/** @type {number | null} */ value) => value ?? -1,
            },
            stem: {
                uniform: "uStem",
                default: true,
                encode: (/** @type {boolean} */ value) =>
                    value === false ? 0 : 1,
            },
            headShape: {
                uniform: "uHeadShape",
                default: "triangle",
                encode: encodeHeadShape,
            },
            headAnchor: {
                uniform: "uHeadAnchor",
                default: "endpoint",
                encode: (/** @type {string} */ value) => {
                    if (value === "endpoint") return 0;
                    if (value === "viewport") return 1;
                    throw new Error("Unknown arrow head anchor: " + value);
                },
            },
            headPlacement: {
                uniform: "uHeadPlacement",
                default: "inside",
                encode: encodeHeadPlacement,
            },
        };
    }

    /** @protected */
    _initializeExtraUniforms() {
        initializePropertySlots(this, this.propertySlotDefinitions);
    }

    static get channelSpecs() {
        return ARROW_CHANNEL_SPECS;
    }

    get shaderBody() {
        return ARROW_SHADER_BODY;
    }

    /** @returns {GPUPrimitiveTopology} */
    get primitiveTopology() {
        return "triangle-list";
    }

    /** @returns {{ name: string, type: import("../../types.js").ScalarType, components: 1|2|4 }[]} */
    getExtraUniformLayout() {
        return [
            { name: "uHeadSlope", type: "f32", components: 1 },
            { name: "uHeadNotchSlope", type: "f32", components: 1 },
            { name: "uMinSize", type: "f32", components: 1 },
            { name: "uHeadWidth", type: "f32", components: 1 },
            { name: "uStartNotch", type: "u32", components: 1 },
            { name: "uMinStemLength", type: "f32", components: 1 },
            { name: "uHeadAnchor", type: "u32", components: 1 },
            { name: "uHeadSpacing", type: "f32", components: 1 },
            { name: "uStem", type: "u32", components: 1 },
            { name: "uHeadShape", type: "u32", components: 1 },
            { name: "uHeadPlacement", type: "u32", components: 1 },
        ];
    }
}

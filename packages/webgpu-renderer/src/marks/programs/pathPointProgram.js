import { POSITION_CLAMP_WGSL } from "./positionClamping.js";
import PointProgram, { isDrawWideValue, isStaticZero } from "./pointProgram.js";
import { getMsdfAtlasGenerator } from "../../symbols/sparseGpuPathAtlas.js";
import { asGpuBufferSource } from "../../utils/webgpuTextureUtils.js";
import { gpuLabel } from "../../utils/gpuLabel.js";

/**
 * @typedef {object} InstalledPathAtlas
 * @property {number} width
 * @property {number} height
 * @property {number} tileSize
 * @property {number} shapePixels
 * @property {number} spread
 * @property {number} pathCount
 * @property {Float32Array} entries
 */

/** @param {boolean} sharedFill */
function buildPathPointShader(sharedFill) {
    return /* wgsl */ `
${POSITION_CLAMP_WGSL}

const PI: f32 = 3.141592653589793;
const AA_COVERAGE_RADIUS_PIXELS: f32 = 0.5;
const FILL_RASTER_SAFETY_PIXELS: f32 = 0.5;
const STROKE_RASTER_SAFETY_PIXELS: f32 = 3.0;

struct PathAtlasEntry {
    uvBounds: vec4<f32>,
    localBounds: vec4<f32>,
    strokePadding: vec4<f32>,
};

struct VSOut {
#if defined(PLACEMENT_ENABLED)
    @location(15) @interpolate(flat) placementClip: vec4<f32>,
#endif
    @builtin(position) pos: vec4<f32>,
    @location(0) uv: vec2<f32>,
    @location(1) fill: vec4<f32>,
    @location(6) @interpolate(flat) pickId: u32,
    @location(14) @interpolate(flat) atlasBounds: vec4<f32>,
    ${
        sharedFill
            ? ""
            : /* wgsl */ `@location(2) stroke: vec4<f32>,
    @location(3) fillOpacity: f32,
    @location(4) strokeOpacity: f32,
    @location(5) halfStrokeWidth: f32,
    @location(7) @interpolate(flat) devicePixelsPerAtlas: f32,
    @location(8) @interpolate(flat) strokeAlign: u32,
    @location(9) gradientStrength: f32,
    @location(10) @interpolate(flat) deviceRadius: f32,
    @location(13) opacity: f32,`
    }
};

fn culledPoint() -> VSOut {
    var out: VSOut;
#if defined(PLACEMENT_ENABLED)
    out.placementClip = vec4<f32>(-1e9);
#endif
    return out;
}

fn pathDiameter(i: u32, clampForPicking: bool) -> f32 {
    let diameter = sqrt(max(getScaled_size(i), 0.0));
    return select(diameter, max(diameter, 1.0 / globals.dpr), pickingEnabled && clampForPicking);
}

fn pathPixelsPerAtlas(diameter: f32) -> f32 {
    return max(diameter * globals.dpr / params.uShapePixels, 1.0 / params.uSpread);
}

@vertex
fn vs_main(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> VSOut {
    if (!isInstanceVisible(i) || !isPlacementVisible(i)) {
        return culledPoint();
    }

    let shape = u32(getScaled_shape(i));
    if (shape >= params.uPathCount) {
        return culledPoint();
    }

    var quad = array<vec2<f32>, 4>(
        vec2<f32>(0.0, 0.0),
        vec2<f32>(1.0, 0.0),
        vec2<f32>(0.0, 1.0),
        vec2<f32>(1.0, 1.0)
    );

    let entry = pathAtlasEntries[shape];
    ${
        sharedFill
            ? /* wgsl */ `let strokeWidth = 0.0;
    let strokeAlign = 0u;`
            : /* wgsl */ `var strokeWidth = max(getScaled_strokeWidth(i), 0.0);
    let strokeOpacity = getScaled_strokeOpacity(i);
    if (strokeOpacity <= 0.0) {
        strokeWidth = 0.0;
    }
    let strokeAlign = resolveStrokeAlign(i, shape);`
    }
    let diameter = pathDiameter(i, strokeWidth <= 0.0 || strokeAlign == 0u);
    if (diameter <= 0.0) {
        return culledPoint();
    }
    ${
        sharedFill
            ? /* wgsl */ `let halfStrokeWidth = 0.0;`
            : /* wgsl */ `let devicePixelsPerAtlas = pathPixelsPerAtlas(diameter);
    // The generated field saturates at uSpread. Clamp effects before their AA
    // transition reaches that boundary; otherwise tiny marks with thick
    // strokes sample the saturated tile edge and produce malformed contours.
    let strokeDistanceMultiplier = max(f32(strokeAlign), 2.0 - f32(strokeAlign));
    let maxHalfStrokeWidth = max(
        params.uSpread * devicePixelsPerAtlas - AA_COVERAGE_RADIUS_PIXELS,
        0.0
    ) / (strokeDistanceMultiplier * globals.dpr);
    let halfStrokeWidth = min(strokeWidth * 0.5, maxHalfStrokeWidth);`
    }
    let outwardStroke = halfStrokeWidth > 0.0 && strokeAlign > 0u;
    // The antialiased outer contour is another offset curve, so its radius
    // must use the path-specific miter extent too. Keep the remaining
    // pixel-center and rasterization safety isotropic.
    let coverageRadius = halfStrokeWidth * f32(strokeAlign) +
        AA_COVERAGE_RADIUS_PIXELS / globals.dpr;
    let rasterSafety = select(
        FILL_RASTER_SAFETY_PIXELS,
        STROKE_RASTER_SAFETY_PIXELS,
        outwardStroke
    ) / globals.dpr;
    let localMin = entry.localBounds.xy * diameter -
        entry.strokePadding.xy * coverageRadius - rasterSafety;
    let localMax = entry.localBounds.zw * diameter +
        entry.strokePadding.zw * coverageRadius + rasterSafety;
    // WebGL enlarges the padded sprite while retaining its local silhouette.
    let paddedDiameter = diameter + strokeWidth * f32(strokeAlign) + 1.0 / globals.dpr;
    let pickingScale = select(1.0,
        max(1.0, getScaled_minPickingSize(i) / paddedDiameter), pickingEnabled);
    let center = projectClampedPosition(
        vec2<f32>(getScaled_x(i), getScaled_y(i)),
        vec2<f32>(getScaled_xOffset(i) + getScaled_dx(i), getScaled_yOffset(i) + getScaled_dy(i)), i);

    // The farthest quad corner bounds every rotation, including 45° for a square.
    if (any(globals.cullByVisibleRange.xy > vec2<f32>(0.5)) &&
        isOutsideVisibleRangePadded(center, length(max(abs(localMin), abs(localMax))) * pickingScale)) {
        return culledPoint();
    }

    let localScreen = mix(localMin, localMax, quad[v]);
    // Local point coordinates use screen-space axes, so positive angles rotate
    // clockwise, matching Canvas, SVG, and the WebGPU text mark.
    let angle = getScaled_angle(i) * PI / 180.0;
    let sinTheta = sin(angle);
    let cosTheta = cos(angle);
    let rot = mat2x2<f32>(cosTheta, sinTheta, -sinTheta, cosTheta);
    let clip = localPixelToClip(center + rot * localScreen * pickingScale);

    let atlasPixelsPerScreen = params.uShapePixels / max(diameter, 0.001);
    let tileCenter = vec2<f32>(params.uTileSize * 0.5);
    // Clamp at sampling: clamped quad corners would stretch the nominal shape.
    let tilePixel = tileCenter + localScreen * atlasPixelsPerScreen;
    let tileUnit = (tilePixel - vec2<f32>(0.5)) /
        max(params.uTileSize - 1.0, 1.0);

    var out: VSOut;
#if defined(PLACEMENT_ENABLED)
    out.placementClip = placementClipBounds(i);
#endif
    out.pos = vec4<f32>(clip, 0.0, 1.0);
    out.uv = mix(entry.uvBounds.xy, entry.uvBounds.zw, tileUnit);
    out.atlasBounds = entry.uvBounds;
    out.fill = getScaled_fill(i);
    ${
        sharedFill
            ? ""
            : /* wgsl */ `out.stroke = getScaled_stroke(i);
    out.opacity = getScaled_opacity(i);
    out.fillOpacity = getScaled_fillOpacity(i);
    out.strokeOpacity = strokeOpacity;
    out.halfStrokeWidth = halfStrokeWidth;
    out.devicePixelsPerAtlas = devicePixelsPerAtlas;
    out.strokeAlign = strokeAlign;
    out.gradientStrength = getScaled_gradientStrength(i);
    out.deviceRadius = diameter * globals.dpr * 0.5;`
    }
    out.pickId = 0u;
#if defined(uniqueId_DEFINED)
    out.pickId = getScaled_uniqueId(i) + 1u;
#endif
    return out;
}

fn median3(value: vec3<f32>) -> f32 {
    return max(min(value.r, value.g), min(max(value.r, value.g), value.b));
}

fn signedDistanceInDevicePixels(
    uv: vec2<f32>,
    bounds: vec4<f32>,
    devicePixelsPerAtlas: f32
) -> f32 {
    let sampleUv = clamp(uv, bounds.xy, bounds.zw);
    let sample = textureSample(pathAtlas, pathAtlasSampler, sampleUv).rgb;
    let median = median3(sample);
    return median * devicePixelsPerAtlas;
}

fn shade(in: VSOut) -> vec4<f32> {
    ${
        sharedFill
            ? /* wgsl */ `// Use the same one-device-pixel minimum as the picking vertices.
    let diameter = pathDiameter(0u, true);
    let devicePixelsPerAtlas = pathPixelsPerAtlas(diameter);
    let deviceRadius = diameter * globals.dpr * 0.5;
    let fillOpacity = getScaled_fillOpacity(0u);
    let gradientStrength = getScaled_gradientStrength(0u);`
            : /* wgsl */ `let devicePixelsPerAtlas = in.devicePixelsPerAtlas;
    let deviceRadius = in.deviceRadius;
    let fillOpacity = in.fillOpacity;
    let gradientStrength = in.gradientStrength;`
    }
    let distance = signedDistanceInDevicePixels(in.uv, in.atlasBounds, devicePixelsPerAtlas);
    if (pickingEnabled) {
        if (distance${sharedFill ? "" : " + in.halfStrokeWidth * globals.dpr * select(1.0, 2.0, in.strokeAlign == 2u)"} < 0.0) { discard; }
        return vec4<f32>(1.0);
    }
    let shapeCoverage = clamp(distance + 0.5, 0.0, 1.0);
    var fillColor = in.fill;
    fillColor.a *= fillOpacity;
    if (gradientStrength > 0.0) {
        let gradient = max(distance, 0.0) * gradientStrength /
            max(deviceRadius, 0.0001);
        fillColor = mix(fillColor, vec4<f32>(vec3<f32>(1.0), fillColor.a), gradient);
    }
    fillColor = premultiplyAlpha(fillColor);

    ${
        sharedFill
            ? /* wgsl */ `let color = fillColor * shapeCoverage;`
            : /* wgsl */ `var color = fillColor * shapeCoverage;
    if (in.halfStrokeWidth > 0.0) {
        var strokeColor = in.stroke;
        strokeColor.a *= in.strokeOpacity;
        strokeColor = premultiplyAlpha(strokeColor);
        let width = in.halfStrokeWidth * globals.dpr;
        let outset = width * f32(in.strokeAlign);
        let inset = 2.0 * width - outset;
        let innerCoverage = clamp(distance - inset + 0.5, 0.0, 1.0);
        let outerCoverage = clamp(distance + outset + 0.5, 0.0, 1.0);
        color = innerCoverage * fillColor
            + (shapeCoverage - innerCoverage) * (strokeColor + (1.0 - strokeColor.a) * fillColor)
            + (outerCoverage - shapeCoverage) * strokeColor;
    }`
    }
    if (color.a <= 0.0) {
        discard;
    }
    return color;
}

@fragment
fn fs_main(in: VSOut) -> @location(0) vec4<f32> {
#if defined(PLACEMENT_ENABLED)
    if (!isInsidePlacementClip(in.pos, in.placementClip)) { discard; }
#endif
    return shade(in) * select(${sharedFill ? "getScaled_opacity(0u)" : "in.opacity"}, 1.0, pickingEnabled);
}
`;
}

export const PATH_POINT_SHADER_BODY = buildPathPointShader(false);
const SHARED_FILL_PATH_POINT_SHADER_BODY = buildPathPointShader(true);

/** Point program backed by a finite SVG-path MSDF atlas. */
export default class PathPointProgram extends PointProgram {
    /** @returns {string} */
    get shaderBody() {
        // Even draw-wide paint values occupy varying slots when passed through
        // VSOut. For fill-only paths, reading them in the fragment shader and
        // reconstructing coverage from size cuts interstage traffic on dense
        // scatterplots (see #789).
        const sharedFill =
            (isStaticZero(this._channels.strokeWidth) ||
                isStaticZero(this._channels.strokeOpacity)) &&
            ["size", "opacity", "fillOpacity", "gradientStrength"].every(
                (name) => isDrawWideValue(this._channels[name])
            );
        if (sharedFill) {
            return SHARED_FILL_PATH_POINT_SHADER_BODY;
        }

        // The override preserves the compatibility paint of the two reserved
        // symbols. All filled paths take their alignment from the regular channel.
        const strokeOnlyShapes = /** @type {number[] | undefined} */ (
            this._markConfig.strokeOnlyShapes
        );
        const isStrokeOnly = strokeOnlyShapes
            ?.map((index) => `shape == ${index}u`)
            .join(" || ");
        return /* wgsl */ `
fn resolveStrokeAlign(i: u32, shape: u32) -> u32 {
#if defined(strokeOnlyAlign_DEFINED)
    ${isStrokeOnly ? `if (${isStrokeOnly}) { return getScaled_strokeOnlyAlign(i); }` : ""}
#endif
    return getScaled_strokeAlign(i);
}
${PATH_POINT_SHADER_BODY}
`;
    }

    /**
     * @returns {{ name: string, type: import("../../types.js").ScalarType, components: 1|2|4 }[]}
     */
    getExtraUniformLayout() {
        return [
            { name: "uTileSize", type: "f32", components: 1 },
            { name: "uShapePixels", type: "f32", components: 1 },
            { name: "uSpread", type: "f32", components: 1 },
            { name: "uPathCount", type: "u32", components: 1 },
        ];
    }

    /**
     * @returns {import("../shaders/markShaderBuilder.js").ExtraResourceDef[]}
     */
    getExtraResourceDefs() {
        return [
            {
                name: "pathAtlasEntries",
                role: "extraBuffer",
                kind: "buffer",
                bufferType: "read-only-storage",
                visibility: "vertex",
                wgslName: "pathAtlasEntries",
                wgslType: "array<PathAtlasEntry>",
            },
            {
                name: "pathAtlas",
                role: "extraTexture",
                kind: "texture",
                sampleType: "float",
                dimension: "2d",
                visibility: "fragment",
                wgslName: "pathAtlas",
            },
            {
                name: "pathAtlas",
                role: "extraSampler",
                kind: "sampler",
                samplerType: "filtering",
                visibility: "fragment",
                wgslName: "pathAtlasSampler",
            },
        ];
    }

    /** @returns {void} * @protected
     */
    _initializeExtraResources() {
        const paths = this._markConfig.paths;
        if (!Array.isArray(paths)) {
            throw new Error("PathPoint config requires a paths array.");
        }
        const atlasOptions =
            /** @type {{ tileSize?: number, spread?: number, shapePadding?: number, gutter?: number, cubicTolerance?: number, normalizationSpan?: number }} */ (
                this._markConfig.atlasOptions ?? {}
            );
        const atlas = getMsdfAtlasGenerator(this.renderer).acquireAtlas(
            paths,
            atlasOptions,
            gpuLabel(this.label, "path atlas")
        );
        // Resource cleanup is tied to queue completion. Keep the rejection
        // observed here; GPU validation still reports the original error.
        atlas.completion.catch(() => {});
        this._installPathAtlas(atlas, atlas.texture, atlas.entryBuffer, true);
    }

    /**
     * @param {InstalledPathAtlas} atlas
     * @param {GPUTexture} texture
     * @param {GPUBuffer | null} sharedEntries
     * @param {boolean} borrowed
     * @param {GPUTextureFormat} atlasFormat
     * @protected Used by development oracle subclasses.
     */
    _installPathAtlas(
        atlas,
        texture,
        sharedEntries = null,
        borrowed = false,
        atlasFormat = "rgba16float"
    ) {
        const sampler = this.device.createSampler({
            label: gpuLabel(this.label, "path atlas sampler"),
            addressModeU: "clamp-to-edge",
            addressModeV: "clamp-to-edge",
            magFilter: "linear",
            minFilter: "linear",
            mipmapFilter: "nearest",
        });
        const entries =
            sharedEntries ?? this._createPathAtlasEntries(atlas.entries);
        this._extraBuffers.set("pathAtlasEntries", entries);
        this._extraTextures.set("pathAtlas", {
            texture,
            sampler,
            width: atlas.width,
            height: atlas.height,
            format: atlasFormat,
        });
        if (borrowed) {
            this._borrowedExtraBuffers.add("pathAtlasEntries");
            this._borrowedExtraTextures.add("pathAtlas");
        }
        this._setUniformValue("uTileSize", atlas.tileSize);
        this._setUniformValue("uShapePixels", atlas.shapePixels);
        this._setUniformValue("uSpread", atlas.spread);
        this._setUniformValue("uPathCount", atlas.pathCount);
    }

    /** @param {Float32Array} data * @internal Called by initialization hooks during super(), before private branding.
     */
    _createPathAtlasEntries(data) {
        const entries = this.device.createBuffer({
            label: gpuLabel(this.label, "path atlas entries"),
            size: data.byteLength,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        this.device.queue.writeBuffer(entries, 0, asGpuBufferSource(data));
        return entries;
    }
}

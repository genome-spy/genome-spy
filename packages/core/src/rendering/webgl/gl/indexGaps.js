import { gapRank } from "../../../genome/indexGapMapping.js";

/** Generate helpers only for structurally enabled scales.
 * @param {string} name
 * @param {boolean} [categorical]
 * @param {boolean} [shared]
 */
export function groupingGapGlsl(name, categorical = false, shared = false) {
    const axis =
        name === "y" || name === "y2"
            ? "(uViewportSize.y * getSampleFacetPos().height)"
            : "uViewportSize.x";
    const helpers = `
uniform highp usampler2D uGapCuts_${name};
${
    shared
        ? ""
        : `uniform highp int uGapCount_${name};
uniform highp vec4 uGapGeometry_${name};`
}

bool gapFits_${name}(vec2 range) {
    return abs(range.y - range.x) * ${axis} >
        uGapGeometry_${name}.x * (uGapGeometry_${name}.z - uGapGeometry_${name}.y);
}

int gapRank_${name}(uvec2 value, bool before) {
    int lo = 0;
    int hi = uGapCount_${name};
    int width = textureSize(uGapCuts_${name}, 0).x;
    while (lo < hi) {
        int mid = (lo + hi) / 2;
        uvec2 cut = texelFetch(uGapCuts_${name}, ivec2(mid % width, mid / width), 0).rg;
        bool less = cut.x < value.x || (cut.x == value.x && cut.y < value.y);
        if (less || (!before && all(equal(cut, value)))) lo = mid + 1;
        else hi = mid;
    }
    return lo;
}
`;

    return (
        helpers +
        `
float scaleGaps_${name}(uvec2 value, vec3 domain, vec2 range,
    float paddingInner, float paddingOuter, float align, float band, bool before) {
    vec4 geometry = uGapGeometry_${name};
    float gap = geometry.x / ${axis} * sign(range.y - range.x);
    float available = range.y - range.x - gap * (geometry.z - geometry.y);
    float space = max(geometry.w > 0.5 ? 1e-9 : ${categorical ? "0.0" : "1.0"}, domain.z - paddingInner + 2.0 * paddingOuter);
    float step = available / (space > 0.0 ? space : 1.0);
    float start = range.x + (available - step * (domain.z - paddingInner)) * align;
    float inf = 1.0 / uZero;
    float hi = max(float(value.x) * 4096.0 - domain.x, -inf);
    float lo = max(float(value.y) - domain.y, -inf);
    float rank = float(gapRank_${name}(value, before));
    return start + hi * step + lo * step + gap * (rank - geometry.y) + step * (1.0 - paddingInner) * band;
}

float scaleGaps_${name}(uint value, vec3 domain, vec2 range,
    float paddingInner, float paddingOuter, float align, float band, bool before) {
    return scaleGaps_${name}(uvec2(value >> 12u, value & 4095u), domain, range,
        paddingInner, paddingOuter, align, band, before);
}
` +
        (categorical
            ? `
float scaleBandGaps_${name}(uint value, vec2 domain, vec2 range,
    float paddingInner, float paddingOuter, float align, float band) {
    bool reverse = range.y < range.x;
    return scaleGaps_${name}(value, vec3(domain.x, 0.0, domain.y - domain.x), range,
        paddingInner, paddingOuter, reverse ? 1.0 - align : align,
        reverse ? 1.0 - band : band, false);
}
`
            : "")
    );
}

/**
 * @param {import("../../../scales/scaleResolution.js").default} resolution
 * @param {Float32Array} geometry
 */
export function writeGroupingGapGeometry(resolution, geometry) {
    const scale =
        /** @type {(import("../../../genome/scaleIndex.js").ScaleIndex | import("../../../scales/scaleBand.js").CategoricalGapScale) & {type: string}} */ (
            resolution.getScale()
        );
    const viewport = "viewport" in scale ? scale.viewport() : null;
    const domain =
        scale.type === "band" || scale.type === "point"
            ? viewport?.interval
            : scale.domain();
    const start = domain ? Number(domain[0]) : 0;
    const end = domain
        ? Number(domain[1])
        : resolution.getDomainRef().get().length;
    const cuts = scale.gapPositions();
    const ranks = "gapDomain" in scale ? scale.gapDomain() : viewport?.gapRanks;
    geometry[0] = scale.gapWidth();
    geometry[1] = ranks?.[0] ?? gapRank(cuts, start);
    geometry[2] = ranks?.[1] ?? gapRank(cuts, end, true);
    geometry[3] = ranks ? 1 : 0;
    return cuts.length;
}

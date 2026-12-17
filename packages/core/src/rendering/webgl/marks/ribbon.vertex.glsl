flat out vec4 vEdges;
flat out float vHeight;
flat out vec4 vFill;
flat out vec4 vStroke;
flat out float vRadius;
out vec2 vPoint;

vec2 attachment(vec2 pos, vec2 offset) {
    vec2 p = clampPosition(applyOffset(applySampleFacet(pos), offset)) * uViewportSize;
#ifdef HORIZONTAL
    return p.yx;
#else
    return p;
#endif
}

void main() {
#pragma orderGuard
    vec2 offset = vec2(getScaled_xOffset(), getScaled_yOffset());
    vec2 offset2 = vec2(getScaled_x2Offset(), getScaled_y2Offset());
    vec2 a = attachment(vec2(getScaled_x(), getScaled_y()), offset);
    vec2 c = attachment(vec2(getScaled_x2(), getScaled_y2()), offset2);
#ifdef HORIZONTAL
    float b = attachment(vec2(getScaled_x(), getScaled_yEnd()), offset).x;
    float d = attachment(vec2(getScaled_x2(), getScaled_y2End()), offset2).x;
#else
    float b = attachment(vec2(getScaled_xEnd(), getScaled_y()), offset).x;
    float d = attachment(vec2(getScaled_x2End(), getScaled_y2()), offset2).x;
#endif
    vHeight = abs(c.y - a.y);
    if (vHeight == 0.0 || (a.x == b && c.x == d)) {
        gl_Position = vec4(0.0);
        return;
    }
    vEdges = vec4(a.x, b, c.x, d);
    vFill = premultiplyColor(getScaled_fill(), getScaled_fillOpacity());
    vStroke = premultiplyColor(getScaled_stroke(), getScaled_strokeOpacity());
    vRadius = max(0.0, getScaled_strokeWidth()) * 0.5;
    setupPicking();

    // Conservative strip: adjacent sections cover both monotone sides
    // including the stroke fringe. The fragment computes the actual shape.
    const float stepT = 1.0 / RIBBON_SECTIONS;
    float t = float(gl_VertexID / 2) * stepT;
    float pad = vRadius + 1.0 / uDevicePixelRatio;
    float reach = stepT + 1.34 * pad / vHeight;
    vec2 bounds = clamp(t + vec2(-reach, reach), 0.0, 1.0);
    if (uCurved) bounds = smoothstep(0.0, 1.0, bounds);
    vec4 xs = mix(vEdges.xyxy, vEdges.zwzw, bounds.xxyy);
    float x = gl_VertexID % 2 == 0
        ? min(min(xs.x, xs.y), min(xs.z, xs.w)) - pad
        : max(max(xs.x, xs.y), max(xs.z, xs.w)) + pad;
    float u = uCurved ? (3.0 * t - smoothstep(0.0, 1.0, t)) * 0.5 : t;
    float y = u * vHeight + (t == 0.0 ? -pad : t >= 1.0 ? pad : 0.0);
    vPoint = vec2(x, y);
    vec2 p = vec2(x, a.y + sign(c.y - a.y) * y);
#ifdef HORIZONTAL
    p = p.yx;
#endif
    gl_Position = pixelsToNdc(p);
}

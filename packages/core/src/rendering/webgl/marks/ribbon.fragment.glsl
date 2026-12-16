flat in vec4 vEdges;
flat in float vHeight;
flat in vec4 vFill;
flat in vec4 vStroke;
flat in float vRadius;
in vec2 vPoint;
out lowp vec4 fragColor;

float capDistance(vec2 p, vec2 ends) {
    return length(vec2(p.x - clamp(p.x, min(ends.x, ends.y), max(ends.x, ends.y)), p.y));
}

float ribbonDistance() {
    // Invert the common longitudinal cubic. Its derivative is at least 0.75.
    float u = clamp(vPoint.y / vHeight, 0.0, 1.0);
    float t = u;
    if (uCurved) {
        for (int k = 0; k < 3; k++) {
            t -= (3.0 * t - smoothstep(0.0, 1.0, t) - 2.0 * u) / (3.0 - 6.0 * t * (1.0 - t));
        }
    }
    vec2 sides = mix(vEdges.xy, vEdges.zw, uCurved ? smoothstep(0.0, 1.0, t) : t);
    bool inside = vPoint.y >= 0.0 && vPoint.y <= vHeight &&
        vPoint.x >= min(sides.x, sides.y) && vPoint.x <= max(sides.x, sides.y);

    // Start from the dominant axis. A shallow bend can reach the cap's
    // row a long way from its endpoint, where the x derivative is zero.
    vec2 span = vEdges.zw - vEdges.xy;
    vec2 q = vec2(t);
    bvec2 shallow = greaterThan(abs(span), vec2(vHeight));
    if (uCurved && any(shallow)) {
        vec2 s = clamp((vPoint.x - vEdges.xy) * sign(span) / max(abs(span), vHeight), 0.0, 1.0);
        q = mix(q, 0.5 - sin(asin(1.0 - 2.0 * s) / 3.0), shallow);
    }
    // Newton steps for squared distance. Limit steps on tight bends
    // by keeping positive curvature in the denominator.
    vec2 squared;
    for (int k = 0; k <= 3; k++) {
        vec2 s = uCurved ? smoothstep(0.0, 1.0, q) : q;
        vec2 dx = mix(vEdges.xy, vEdges.zw, s) - vPoint.x;
        vec2 dy = (uCurved ? (3.0 * q - s) * 0.5 : q) * vHeight - vPoint.y;
        squared = dx * dx + dy * dy;
        vec2 ds = uCurved ? 6.0 * q * (1.0 - q) : vec2(1.0);
        vec2 vx = ds * span;
        vec2 vy = (3.0 - ds) * 0.5 * vHeight;
        vec2 bend = uCurved ? (6.0 - 12.0 * q) * (dx * span - dy * vHeight * 0.5) : vec2(0.0);
        q = clamp(q - (dx * vx + dy * vy) / (vx * vx + vy * vy + max(bend, 0.0)), 0.0, 1.0);
    }
    float d = min(sqrt(min(squared.x, squared.y)), min(
        capDistance(vPoint, vEdges.xy),
        capDistance(vPoint - vec2(0.0, vHeight), vEdges.zw)));
    return inside ? -d : d;
}

void main() {
    float d = ribbonDistance();
    if (uPickingEnabled) {
        if (!(d <= 0.0 && vFill.a > 0.0) &&
            !(abs(d) <= vRadius && vRadius > 0.0 && vStroke.a > 0.0)) discard;
        fragColor = vPickingColor;
        return;
    }
    float ci = distanceToRatio(-d - vRadius);
    float cf = distanceToRatio(-d);
    float co = distanceToRatio(vRadius - d);
    fragColor = (vFill * (cf - (cf - ci) * vStroke.a) + vStroke * (co - ci)) * uViewOpacity;
    if (fragColor.a == 0.0) discard;
}

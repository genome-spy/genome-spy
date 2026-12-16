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

    // Refine the closest point on each side by projecting onto its tangent.
    vec2 q = vec2(t);
    vec2 dx, dy;
    for (int k = 0; k <= 2; k++) {
        vec2 s = uCurved ? smoothstep(0.0, 1.0, q) : q;
        dx = mix(vEdges.xy, vEdges.zw, s) - vPoint.x;
        dy = (uCurved ? (3.0 * q - s) * 0.5 : q) * vHeight - vPoint.y;
        vec2 ds = uCurved ? 6.0 * q * (1.0 - q) : vec2(1.0);
        vec2 vx = ds * (vEdges.zw - vEdges.xy);
        vec2 vy = (3.0 - ds) * 0.5 * vHeight;
        q = clamp(q - (dx * vx + dy * vy) / (vx * vx + vy * vy), 0.0, 1.0);
    }
    vec2 squared = dx * dx + dy * dy;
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

in vec2 vPosInPixels;

flat in lowp vec4 vFillColor;
flat in lowp vec4 vStrokeColor;
flat in float vHalfStrokeWidth;
flat in float vArrowHalfLengthInPixels;
flat in float vHeadHalfWidth;
flat in float vStemHalfWidth;
flat in float vHeadStrokeWidth;
flat in float vRHeadSlope;
flat in float vRHeadNotchSlope;
flat in float vRStartNotchSlope;
flat in float vHeadRepeatFootprintLength;
flat in float vHeadSpacing;
flat in float vFirstHeadOffset;
flat in float vDirection;

out lowp vec4 fragColor;

const int N = 6;

// Adapted from: https://iquilezles.org/articles/distfunctions2d/
float sdPolygon(vec2[N] v, vec2 p) {
    float d = dot(p-v[0],p-v[0]);
    float s = 1.0;
    for( int i=0, j=N-1; i<N; j=i, i++ ) {
        vec2 e = v[j] - v[i];
        vec2 w =    p - v[i];
        vec2 b = w - e*clamp( dot(w,e)/max(dot(e,e), 1e-12), 0.0, 1.0 );
        d = min( d, dot(b,b) );
        bvec3 c = bvec3(p.y>=v[i].y,p.y<v[j].y,e.x*w.y>e.y*w.x);
        if( all(c) || all(not(c)) ) s*=-1.0;  
    }
    return s*sqrt(d);
}

float sdStem(
    vec2 p,
    float halfLength,
    float halfWidth,
    float rHeadSlope,
    float rStartNotchSlope,
    bool bidirectional
) {
    if (halfWidth < 0.0) {
        return INFINITY_SUBSTITUTE;
    }

    float headSideLength = halfWidth * rHeadSlope;
    float startNotchLength = halfWidth * rStartNotchSlope;
    vec2 vertices[6];
    if (bidirectional) {
        vertices = vec2[6](
            vec2(-halfLength, 0.0),
            vec2(-halfLength + headSideLength, halfWidth),
            vec2(halfLength - headSideLength, halfWidth),
            vec2(halfLength, 0.0),
            vec2(halfLength - headSideLength, -halfWidth),
            vec2(-halfLength + headSideLength, -halfWidth)
        );
    } else {
        vertices = vec2[6](
            vec2(-halfLength, 0.0),
            vec2(-halfLength + headSideLength, halfWidth),
            vec2(halfLength, halfWidth),
            vec2(halfLength - startNotchLength, 0.0),
            vec2(halfLength, -halfWidth),
            vec2(-halfLength + headSideLength, -halfWidth)
        );
    }

    return sdPolygon(vertices, p);
}

// Inner corner of an open head, offset perpendicular to the outer edge.
vec2 headInnerCorner(float halfWidth, float rHeadSlope, float headStrokeWidth) {
    float headAxisLength = halfWidth * rHeadSlope;
    vec2 topOuter = vec2(headAxisLength, halfWidth);
    vec2 normal = vec2(halfWidth, -headAxisLength);
    vec2 normalOffset = length(normal) > 0.0
        ? headStrokeWidth * normalize(normal)
        : vec2(0.0);
    return topOuter + normalOffset;
}

// X coordinate where the arrowhead notch edge crosses the centerline.
float headNotchX(
    float halfWidth,
    float rHeadSlope,
    float rHeadNotchSlope,
    float headStrokeWidth
) {
    vec2 topInner = headInnerCorner(halfWidth, rHeadSlope, headStrokeWidth);
    return topInner.x - topInner.y * rHeadNotchSlope;
}

float sdArrowHead(
    vec2 p,
    float halfWidth,
    float rHeadSlope,
    float rHeadNotchSlope,
    float headStrokeWidth
) {
    float headAxisLength = halfWidth * rHeadSlope;
    vec2 topOuter = vec2(headAxisLength, halfWidth);
    vec2 bottomOuter = vec2(headAxisLength, -halfWidth);
    vec2 topInner = headInnerCorner(halfWidth, rHeadSlope, headStrokeWidth);
    vec2 normalOffset = topInner - topOuter;
    vec2 bottomInner = bottomOuter + vec2(normalOffset.x, -normalOffset.y);
    float notchX = headNotchX(
        halfWidth,
        rHeadSlope,
        rHeadNotchSlope,
        headStrokeWidth
    );

    vec2 vertices[6] = vec2[6](
        vec2(0.0, 0.0),
        topOuter,
        topInner,
        vec2(notchX, 0.0),
        bottomInner,
        bottomOuter
    );

    return sdPolygon(vertices, p);
}

float sdArrow(vec2 arrowPos, float arrowHalfLength, bool bidirectional) {
    if (vDirection == DIRECTION_NONE) {
        vec2 q = abs(arrowPos) - vec2(arrowHalfLength, vStemHalfWidth);
        return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
    }

    float stemDistance = sdStem(
        arrowPos,
        arrowHalfLength,
        vStemHalfWidth,
        vRHeadSlope,
        vRStartNotchSlope,
        bidirectional
    );

    float distanceFromStart = arrowPos.x + arrowHalfLength;
    float headDistance = INFINITY_SUBSTITUTE;
    if (vHeadSpacing >= 0.0) {
        float spacing = max(vHeadSpacing, vHeadRepeatFootprintLength);
        float available = arrowHalfLength * 2.0 - vHeadRepeatFootprintLength - vFirstHeadOffset;
        if (spacing <= 0.0 || (uHeadAnchor == 1 && available < 0.0)) {
            return stemDistance;
        }
        distanceFromStart -= vFirstHeadOffset;
        float lastHead = floor(max(available, 0.0) / spacing);
        // Bracket nominal footprint centers, then clamp to admitted endpoint
        // heads so their borders remain visible outside the repeat interval.
        float index = clamp(floor(
            (distanceFromStart - vHeadRepeatFootprintLength * 0.5) / spacing
        ), 0.0, lastHead);
        for (int neighbor = 0; neighbor < 2; neighbor++) {
            float headIndex = min(index + float(neighbor), lastHead);
            headDistance = min(headDistance, sdArrowHead(
                vec2(distanceFromStart - headIndex * spacing, arrowPos.y),
                vHeadHalfWidth,
                vRHeadSlope,
                vRHeadNotchSlope,
                vHeadStrokeWidth
            ));
        }
    } else {
        headDistance = sdArrowHead(
            vec2(distanceFromStart, arrowPos.y),
            vHeadHalfWidth,
            vRHeadSlope,
            vRHeadNotchSlope,
            vHeadStrokeWidth
        );
        if (bidirectional) {
            float endHeadDistance = sdArrowHead(
                vec2(arrowHalfLength - arrowPos.x, arrowPos.y),
                vHeadHalfWidth,
                vRHeadSlope,
                vRHeadNotchSlope,
                vHeadStrokeWidth
            );
            headDistance = min(headDistance, endHeadDistance);
        }
    }

    return min(stemDistance, headDistance);
}

void main(void) {
    vec2 arrowPos = vPosInPixels;
    bool bidirectional = vDirection == DIRECTION_BOTH;
    if (vDirection == DIRECTION_FORWARD) {
        arrowPos.x = -arrowPos.x;
    }
    float d = sdArrow(
        arrowPos,
        vArrowHalfLengthInPixels,
        bidirectional
    );

    float cf = distanceToRatio(-d);
    if (vHalfStrokeWidth > 0.0) {
        float ci = distanceToRatio(-d - vHalfStrokeWidth);
        float co = distanceToRatio(vHalfStrokeWidth - d);
        fragColor = ci * vFillColor
            + (cf - ci) * (vStrokeColor + (1.0 - vStrokeColor.a) * vFillColor)
            + (co - cf) * vStrokeColor;
    } else {
        fragColor = cf * vFillColor;
    }
    fragColor *= uViewOpacity;

    if (uPickingEnabled) {
        if (d >= vHalfStrokeWidth) discard;
        fragColor = vPickingColor;
    } else if (fragColor.a == 0.0) {
        discard;
    }
}

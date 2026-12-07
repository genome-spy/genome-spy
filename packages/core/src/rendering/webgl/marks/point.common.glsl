layout(std140) uniform Mark {
    uniform float uStrokeAlign;
    uniform bool uInwardStroke; // Legacy sizing of stroke-only points.

    /** The minimum point size in pixels when rendering into the picking buffer */
    uniform float uMinPickingSize;

    /** Scale factor for geometric zoom */
    uniform mediump float uScaleFactor;

    uniform mediump float uZoomLevel;
    uniform highp float uSemanticThreshold;
    uniform highp float uSelectedSemanticThreshold;

    uniform mediump float uGradientStrength;

#pragma markUniforms
};

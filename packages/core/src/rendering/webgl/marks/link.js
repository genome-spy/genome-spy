import VERTEX_SHADER from "./link.vertex.glsl";
import FRAGMENT_SHADER from "./link.fragment.glsl";
import COMMON_SHADER from "./link.common.glsl";

import InstancedStrip from "./instancedStrip.js";
import { getResolvedTriangleDirection } from "../../../view/triangleProjection.js";

const LINK_SHAPES = ["arc", "dome", "diagonal", "line", "orthogonal"];
const ORIENTS = ["vertical", "horizontal"];

/**
 * @extends {InstancedStrip}
 */
export default class WebGLLinkMark extends InstancedStrip {
    /**
     * @returns {import("../../../spec/channel.js").Channel[]}
     */
    getAttributes() {
        return [
            "uniqueId",
            "x",
            "x2",
            "y",
            "y2",
            "xOffset",
            "yOffset",
            /** @type {import("../../../spec/channel.js").Channel} */ (
                "x2Offset"
            ),
            /** @type {import("../../../spec/channel.js").Channel} */ (
                "y2Offset"
            ),
            "size",
            "color",
            "opacity",
        ];
    }

    initializeGraphics() {
        super.initializeGraphics();

        this.createAndLinkShaders(VERTEX_SHADER, FRAGMENT_SHADER, [
            COMMON_SHADER,
        ]);
    }

    finalizeGraphicsInitialization() {
        super.finalizeGraphicsInitialization();
        this.gl.useProgram(this.programInfo.program);

        const props = this.properties;

        this.registerMarkUniformValue(
            "uArcFadingDistance",
            props.arcFadingDistance,
            (x) => x || /** @type {[number, number]} */ ([0, 0])
        );
        this.registerMarkUniformValue(
            "uArcHeightFactor",
            props.arcHeightFactor
        );
        this.registerMarkUniformValue("uMinArcHeight", props.minArcHeight);
        this.registerMarkUniformValue(
            "uFlipArc",
            getResolvedTriangleDirection(this.mark.unitView) === "down"
        );
        this.registerMarkUniformValue("uMinPickingSize", props.minPickingSize);
        this.registerMarkUniformValue("uShape", props.linkShape, (linkShape) =>
            LINK_SHAPES.indexOf(linkShape)
        );
        this.registerMarkUniformValue("uOrient", props.orient, (orient) =>
            ORIENTS.indexOf(orient)
        );
        this.registerMarkUniformValue(
            "uClampApex",
            props.clampApex,
            (x) => !!x
        );
        this.registerMarkUniformValue("uMaxChordLength", props.maxChordLength);
        this.registerMarkUniformValue(
            "uSegmentBreaks",
            props.segments,
            (x) => x
        );
        this.registerMarkUniformValue(
            "uNoFadingOnSecondPass",
            props.noFadingOnSecondPass,
            (x) => !!x
        );
    }

    getInstanceVertexCount() {
        const shape = /** @type {Int32Array} */ (
            this.markUniformInfo.uniforms.uShape
        )[0];
        if (shape == LINK_SHAPES.indexOf("orthogonal")) {
            return 16;
        }
        const breaks = /** @type {Float32Array} */ (
            this.markUniformInfo.uniforms.uSegmentBreaks
        )[0];

        return (breaks + 1) * 2;
    }
}

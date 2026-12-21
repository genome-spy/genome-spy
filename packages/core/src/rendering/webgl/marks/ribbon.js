import { fillAndStrokeChannels } from "../../../marks/markUtils.js";
import InstancedStrip from "./instancedStrip.js";
import { spanAttributes } from "./webGlMark.js";
import { ribbonEndChannels } from "../../../encoder/channels.js";
import vertex from "./ribbon.vertex.glsl";
import fragment from "./ribbon.fragment.glsl";

const SECTIONS = 24;

export default class WebGLRibbonMark extends InstancedStrip {
    /** @returns {import("../../../spec/channel.js").Channel[]} */
    getAttributes() {
        return [
            ...spanAttributes,
            ...ribbonEndChannels,
            ...fillAndStrokeChannels,
        ];
    }

    initializeGraphics() {
        super.initializeGraphics();
        this.createAndLinkShaders(vertex, fragment, [
            `#define RIBBON_SECTIONS ${SECTIONS}.0`,
            this.properties.orient === "horizontal" ? "#define HORIZONTAL" : "",
            `layout(std140) uniform Mark {
                uniform bool uCurved;
#pragma markUniforms
            };`,
        ]);
    }

    finalizeGraphicsInitialization() {
        super.finalizeGraphicsInitialization();
        this.gl.useProgram(this.programInfo.program);
        this.registerMarkUniformValue(
            "uCurved",
            this.properties.linkShape,
            (shape) => {
                if (shape !== "diagonal" && shape !== "line")
                    throw new Error("Unsupported ribbon linkShape: " + shape);
                return shape === "diagonal";
            }
        );
    }

    getInstanceVertexCount() {
        return 2 * (SECTIONS + 1);
    }
}

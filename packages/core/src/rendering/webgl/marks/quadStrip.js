import { drawBufferInfo, setBuffersAndAttributes } from "twgl.js";
import { QuadVertexBuilder } from "../gl/dataToVertices.js";
import WebGLMark from "./webGlMark.js";

/**
 * Rectangles, rules and arrows share one triangle strip. Keeping the two
 * degenerate endpoints lets SampleView draw facets by vertex offset without
 * rebinding each attribute for each sample.
 */
export default class QuadStrip extends WebGLMark {
    /** @param {import("../../../data/dataReadout.js").DataReadout} readout */
    updateGraphicsData(readout) {
        const builder = new QuadVertexBuilder({
            encoders: this.encoders,
            attributes: this.getEncodingAttributes(),
            numItems: readout.getItemCount(),
        });
        builder.addReadout(readout);

        const vertexData = builder.toArrays();
        this.rangeMap.migrateEntries(vertexData.rangeMap);
        this.updateBufferInfo(vertexData);
    }

    /**
     * @param {import("../../../types/rendering.js").GlobalRenderingOptions} options
     */
    prepareRender(options) {
        const ops = super.prepareRender(options);

        ops.push(() => this.bindOrSetMarkUniformBlock());

        ops.push(() =>
            setBuffersAndAttributes(
                this.gl,
                this.programInfo,
                this.vertexArrayInfo
            )
        );

        return ops;
    }

    /**
     * @param {import("../types.js").WebGLMarkRenderingOptions} options
     */
    render(options) {
        const gl = this.gl;

        return this.createRenderCallback((offset, count) => {
            drawBufferInfo(
                gl,
                this.vertexArrayInfo,
                gl.TRIANGLE_STRIP,
                count,
                offset
            );
        }, options);
    }
}

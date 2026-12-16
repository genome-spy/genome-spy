import { setBuffersAndAttributes } from "twgl.js";
import WebGLMark from "./webGlMark.js";
import { InstancedStripVertexBuilder } from "../gl/dataToVertices.js";

/** One set of attributes per row. Shaders generate the strip from gl_VertexID. */
export default class InstancedStrip extends WebGLMark {
    initializeGraphics() {
        super.initializeGraphics();
        this._baseInstanceExt = this.gl.getExtension(
            "WEBGL_draw_instanced_base_vertex_base_instance"
        );
    }

    /** @returns {number} */
    getInstanceVertexCount() {
        throw new Error("Missing strip vertex count.");
    }

    /** @param {import("../../../data/dataReadout.js").DataReadout} readout */
    updateGraphicsData(readout) {
        const builder = new InstancedStripVertexBuilder({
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

        if (this._baseInstanceExt) {
            ops.push(() =>
                setBuffersAndAttributes(
                    this.gl,
                    this.programInfo,
                    this.vertexArrayInfo
                )
            );
        } else {
            ops.push(() => this.gl.bindVertexArray(null));
        }

        return ops;
    }

    /**
     * @param {import("../types.js").WebGLMarkRenderingOptions} options
     */
    render(options) {
        const gl = this.gl;
        const ext = this._baseInstanceExt;
        return this.createRenderCallback((offset, count) => {
            const vertices = this.getInstanceVertexCount();
            if (ext) {
                ext.drawArraysInstancedBaseInstanceWEBGL(
                    gl.TRIANGLE_STRIP,
                    0,
                    vertices,
                    count,
                    offset
                );
            } else {
                // Standard WebGL2 has no base instance. Move the start of each buffer.
                for (const name in this.bufferInfo.attribs) {
                    const attr = this.bufferInfo.attribs[name];
                    attr.offset = offset * attr.stride;
                }
                setBuffersAndAttributes(gl, this.programInfo, this.bufferInfo);
                gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, vertices, count);
            }
        }, options);
    }
}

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
        const itemCount = readout.getItemCount();

        const builder = new InstancedStripVertexBuilder({
            encoders: this.encoders,
            attributes: this.getEncodingAttributes(),
            numItems: itemCount,
        });

        builder.addReadout(readout);

        const vertexData = builder.toArrays();

        this.rangeMap.migrateEntries(vertexData.rangeMap);

        this.arrays = Object.fromEntries(
            Object.entries(vertexData.arrays).map(([k, v]) => [
                k,
                { ...v, data: /** @type {any} */ (undefined) },
            ])
        );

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

        return this._baseInstanceExt
            ? this.createRenderCallback((offset, count) => {
                  // Using the following extension, which, however, is only a draft and
                  // available if "WebGL Draft Extensions" is enabled in chrome://flags
                  // https://www.khronos.org/registry/webgl/extensions/WEBGL_draw_instanced_base_vertex_base_instance/

                  this._baseInstanceExt.drawArraysInstancedBaseInstanceWEBGL(
                      gl.TRIANGLE_STRIP,
                      0,
                      this.getInstanceVertexCount(),
                      count,
                      offset
                  );
              }, options)
            : this.createRenderCallback((offset, count) => {
                  // Because vanilla WebGL 2 does not provide glDrawArraysInstancedBaseInstance,
                  // we have to hack with offsets in vertexAttribPointer
                  //
                  // TODO: Use VAOs more intelligently to reduce WebGL calls. In other words,
                  // reserve one VAO for each facet/sample.

                  for (const attribInfoObject of Object.entries(
                      this.bufferInfo.attribs
                  )) {
                      const [attribute, attribInfo] = attribInfoObject;
                      if (
                          attribInfo.buffer &&
                          attribInfo.numComponents &&
                          attribInfo.divisor
                      ) {
                          attribInfo.offset =
                              offset *
                              this.arrays[attribute].numComponents *
                              this.bytesPerElement.get(attribute);
                      }
                  }
                  setBuffersAndAttributes(
                      gl,
                      this.programInfo,
                      this.bufferInfo
                  );

                  gl.drawArraysInstanced(
                      gl.TRIANGLE_STRIP,
                      0,
                      this.getInstanceVertexCount(),
                      count
                  );
              }, options);
    }
}

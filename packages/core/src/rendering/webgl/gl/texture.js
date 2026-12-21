import { createTexture, setTextureFromArray } from "twgl.js";

/**
 * @param {WebGLRenderingContext} gl
 * @param {Omit<import("twgl.js").TextureOptions, "src">} options
 * @param {number[] | ArrayBufferView} src
 * @param {WebGLTexture} [texture]
 */
export function createOrUpdateTexture(gl, options, src, texture) {
    if (texture) {
        setTextureFromArray(gl, texture, src, options);
    } else {
        texture = createTexture(gl, {
            ...options,
            src,
        });
    }
    return texture;
}

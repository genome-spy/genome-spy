import { getTextLineHeight } from "../../../marks/markUtils.js";
import { LINE_BREAK } from "../../../fonts/textMetrics.js";
import { format } from "d3-format";
import {
    drawBufferInfo,
    setBlockUniforms,
    setBuffersAndAttributes,
    setUniforms,
} from "twgl.js";
import VERTEX_SHADER from "./text.vertex.glsl";
import FRAGMENT_SHADER from "./text.fragment.glsl";
import COMMON_SHADER from "./text.common.glsl";
import { TextVertexBuilder } from "../gl/dataToVertices.js";
import { physicalIndex, rowCount } from "../../../data/columnar/block.js";
import { bindRecord } from "../../../data/columnar/accessors.js";
import {
    bindGeometryText,
    getGeometrySnapshot,
} from "../gl/columnarGeometryInput.js";

import WebGLMark from "./webGlMark.js";
import { isExprRef } from "../../../paramRuntime/exprRef.js";

/** For GLSL uniforms */
const alignments = {
    left: -1,
    center: 0,
    right: 1,
};

/** For GLSL uniforms */
const baselines = {
    top: -1,
    middle: 0,
    bottom: 1,
    alphabetic: 1,
    baseline: 1,
};

/**
 * Renders text using SDF fonts
 *
 * Some resources:
 * - Valve's SDF paper: https://doi.org/10.1145/1281500.1281665
 * - Multi-channel SDF fonts: https://github.com/Chlumsky/msdfgen
 * - Google's web fonts as SDFs: https://github.com/etiennepinchon/aframe-fonts
 *
 * @extends {WebGLMark}
 */
export default class WebGLTextMark extends WebGLMark {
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
            "fill",
            "size",
            "opacity",
            "fillOpacity",
            "angle",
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

        const props = /** @type {import("../../../spec/mark.js").TextProps} */ (
            this.properties
        );

        this.registerMarkUniformValue("uPaddingX", props.paddingX);
        this.registerMarkUniformValue("uPaddingY", props.paddingY);
        this.registerMarkUniformValue("uFlushX", props.flushX, (x) => !!x);
        this.registerMarkUniformValue("uFlushY", props.flushY, (x) => !!x);
        this.registerMarkUniformValue("uSqueeze", props.squeeze, (x) => !!x);
        this.registerMarkUniformValue(
            "uLogoLetter",
            props.logoLetters,
            (x) => !!x
        );
        this.registerMarkUniformValue(
            "uSdfNumerator",
            props.logoLetters,
            (x) =>
                // 0.35 is a magic number found by trial and error
                this.font.metrics.common.base * 0.35 * (x ? 0.5 : 1)
        );

        this.registerMarkUniformVector("uViewportEdgeFadeWidth", [
            props.viewportEdgeFadeWidthTop,
            props.viewportEdgeFadeWidthRight,
            props.viewportEdgeFadeWidthBottom,
            props.viewportEdgeFadeWidthLeft,
        ]);
        this.registerMarkUniformVector("uViewportEdgeFadeDistance", [
            props.viewportEdgeFadeDistanceTop,
            props.viewportEdgeFadeDistanceRight,
            props.viewportEdgeFadeDistanceBottom,
            props.viewportEdgeFadeDistanceLeft,
        ]);

        setBlockUniforms(this.markUniformInfo, {
            uAlign: [alignments[props.align], baselines[props.baseline]],
            uD: [props.dx, -props.dy],
        });
    }

    /**
     * Registers a vector uniform whose components may be expression references.
     *
     * @param {string} uniformName
     * @param {(number | import("../../../spec/parameter.js").ExprRef)[]} values
     */
    registerMarkUniformVector(uniformName, values) {
        const setter = this.createMarkUniformSetter(uniformName);
        /** @type {(() => number)[]} */
        const readers = [];
        const update = () => setter(readers.map((read) => read()));

        for (const value of values) {
            readers.push(
                isExprRef(value)
                    ? this.unitView.paramRuntime.watchExpression(value, update)
                    : () => value
            );
        }

        update();
    }

    /** @param {import("../../../data/dataReadout.js").DataReadout} readout */
    updateGraphicsData(readout) {
        const encoding = this.encoding;
        const props = /** @type {import("../../../spec/mark.js").TextProps} */ (
            this.properties
        );
        const logoLetters = isExprRef(props.logoLetters)
            ? this.unitView.paramRuntime.evaluateAndGet(props.logoLetters)
            : props.logoLetters;

        // Count and emit the same formatted strings, including after scaling.
        const accessor = this.encoders.text;
        // D3 also accepts strings, including for its character format.
        const formatText =
            "format" in encoding.text
                ? /** @type {(value: import("../../../spec/channel.js").Scalar) => string} */ (
                      format(encoding.text.format)
                  )
                : (/** @type {unknown} */ value) =>
                      value === null ? "" : String(value);
        let charCount = 0;
        let multiline = false;
        const snapshot = getGeometrySnapshot(readout);
        /** @type {Map<import("../../../data/columnar/table.js").Block, import("../gl/dataToVertices.js").BlockText>} */
        const textByBlock = new Map();
        for (const { blocks } of snapshot.facets) {
            for (const block of blocks) {
                const count = rowCount(block);
                if (!count) continue;
                const record = bindRecord(block);
                const read = bindGeometryText(block, accessor, record);
                textByBlock.set(block, { record, read });
                for (let i = 0; i < count; i++) {
                    const text = formatText(read(physicalIndex(block, i)));
                    charCount += text.length;
                    multiline ||= LINE_BREAK.test(text);
                }
            }
        }

        const builder = new TextVertexBuilder({
            encoders: this.encoders,
            attributes: this.getEncodingAttributes(),
            properties: {
                align: props.align,
                baseline: props.baseline,
                logoLetters,
                lineHeight: getTextLineHeight(this.mark),
                multiline,
                ranged: !!(this.encoders.x2 || this.encoders.y2),
            },
            fontMetrics: this.font.metrics,
            formatText,
            numCharacters: charCount,
        });

        builder.addReadout(readout, textByBlock);

        const vertexData = builder.toArrays();
        this.rangeMap.migrateEntries(vertexData.rangeMap);

        // Capacity alone does not detect a change of vertex layout.
        if (
            this.bufferInfo &&
            this.bufferInfo.attribs.width.numComponents !==
                vertexData.arrays.width.numComponents
        )
            this.deleteGraphicsData();
        this.updateBufferInfo(vertexData);
    }

    /**
     * @param {import("../../../types/rendering.js").GlobalRenderingOptions} options
     */
    prepareRender(options) {
        const ops = super.prepareRender(options);

        ops.push(() => {
            setUniforms(this.programInfo, {
                uTexture: this.rendererResources.getFontTexture(
                    this.font.bitmapUrl
                ),
            });
        });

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

        return this.createRenderCallback(
            (offset, count) =>
                drawBufferInfo(
                    gl,
                    this.vertexArrayInfo,
                    gl.TRIANGLES,
                    count,
                    offset
                ),
            options
        );
    }
}

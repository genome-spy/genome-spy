import { presentClip } from "../../../view/renderingContext/clipOptions.js";
import {
    bindUniformBlock,
    createAttribsFromArrays,
    createProgramInfoFromProgram,
    createVertexArrayInfo,
    setAttribInfoBufferFromArray,
    setBlockUniforms,
    setUniformBlock,
    setUniforms,
} from "twgl.js";
import { isContinuous, isDiscrete } from "vega-scale";
import {
    dedupeEncodingFields,
    generateConditionalEncoderGlsl,
    emitSelectionPredicateGlsl,
    generateConstantValueGlsl,
    generateDataGlsl,
    generateDatumGlslAndUniform,
    generateDynamicValueGlslAndUniform,
    generateScaleGlsl,
    getAttributeAndArrayTypes,
    readScaleDomainUniform,
    getRangeForGlsl,
    makeAttributeName,
    PARAM_PREFIX,
    RANGE_PREFIX,
    RANGE_TEXTURE_PREFIX,
    DOMAIN_TEXTURE_PREFIX,
    SELECTION_EMPTY_PREFIX,
    SELECTION_MEMBERSHIP_PREFIX,
    splitLargeHighPrecision,
} from "../gl/glslScaleGenerator.js";
import {
    findChannelDefWithScale,
    getDiscreteRangeMapper,
    getEncoderDataAccessor,
    getPrimaryChannel,
    getSecondaryChannel,
    isChannelWithScale,
    isDatumDef,
    isExprDef,
    isFieldDef,
    isPrimaryPositionalChannel,
    isValueDef,
    primaryPositionalChannels,
} from "../../../encoder/encoder.js";
import GLSL_COMMON from "../gl/includes/common.glsl";
import GLSL_SELECTION_HASH from "../gl/includes/selectionHash.glsl";
import GLSL_SCALES from "../gl/includes/scales.glsl";
import GLSL_SAMPLE_FACET from "../gl/includes/sampleFacet.glsl";
import GLSL_PICKING_VERTEX from "../gl/includes/picking.vertex.glsl";
import GLSL_PICKING_FRAGMENT from "../gl/includes/picking.fragment.glsl";
import { createProgram } from "../gl/webGLHelper.js";
import { createUniformBlockInfo } from "../gl/uniformBlocks.js";
import { RASTER_COORDINATE_OFFSET } from "../../renderingConstants.js";
import { InternMap } from "internmap";
import ViewError from "../../../view/viewError.js";
import {
    isExprRef,
    validateParameterName,
} from "../../../paramRuntime/paramUtils.js";
import {
    isIntervalSelection,
    isMultiPointSelection,
    isSinglePointSelection,
    isCategorySelection,
    isGradientSelectionChannel,
} from "../../../selection/selection.js";
import { collectAppearanceSelections } from "../../../selection/selection.js";
import {
    collectSamplingSelections,
    getSelectionPredicateTreeParams,
} from "../../../selection/selectionPredicateTree.js";
import { getWebGlTextFont } from "../textFont.js";
import { hasGroupingGaps } from "../../../genome/indexGapMapping.js";
import { writeGroupingGapGeometry } from "../gl/indexGaps.js";
import { shallowArrayEquals } from "../../../utils/arrayUtils.js";
import { packCssColor } from "../../color.js";

const SELECTION_TEXTURE_PREFIX = "uSelectionTexture_";
const ORDER_PASS_VALUES = {
    all: 0,
    matching: 1,
    nonmatching: 2,
};

/**
 * Replaces the vertex visibility insertion point without relying on the
 * whitespace retained by the GLSL build plugin.
 *
 * @param {string} shaderCode
 * @param {string} guardCode
 */
export function replaceOrderGuard(shaderCode, guardCode) {
    return shaderCode.replace(
        /#pragma orderGuard(?:[ \t]*\r?\n){0,2}/,
        guardCode ? guardCode + "\n" : ""
    );
}

/**
 * @typedef {import("../../../types/rendering.js").ClipOptions} ClipOptions
 * @typedef {import("../../../view/layout/rectangle.js").default} Rectangle
 * @typedef {import("../types.js").WebGLMarkRenderingOptions} MarkRenderingOptions
 * @typedef {import("../../../spec/channel.js").Channel} Channel
 * @typedef {import("../../../spec/parameter.js").ExprRef} ExprRef
 * @typedef {object} MarkDebugState
 * @prop {boolean} markUniformsAltered
 * @prop {number | undefined} vertexCount
 * @prop {number | undefined} allocatedVertices
 * @prop {number} rangeCount
 * @callback DrawFunction
 * @param {number} offset
 * @param {number} count
 */

export default class WebGLMark {
    /** @type {(() => void)[]} */
    #callAfterShaderCompilation = [];

    #disposed = false;

    /** @type {(() => void)[]} */
    #sharedScaleBinds = [];

    /** @type {Uint32Array | undefined} */
    #viewUniformWords;

    /** @type {Uint32Array | undefined} */
    #uploadedViewUniformWords;

    /**
     * @param {import("../../../marks/mark.js").default} mark
     * @param {import("../gl/webGLHelper.js").default} glHelper
     * @param {import("../rendererResources.js").default} [rendererResources]
     */
    constructor(mark, glHelper, rendererResources) {
        this.mark = mark;
        this._glHelper = glHelper;
        this._rendererResources = rendererResources;

        /** @type {import("twgl.js").BufferInfo & {allocatedVertices?: number} | undefined} */
        this.bufferInfo = undefined;

        /** @type {Map<string, number>} */
        this.bytesPerElement = new Map();

        /** @type {import("twgl.js").ProgramInfo | undefined} */
        this.programInfo = undefined;

        /** @type {import("twgl.js").VertexArrayInfo | undefined} */
        this.vertexArrayInfo = undefined;

        /** @type {import("twgl.js").UniformBlockInfo | undefined} */
        this.viewUniformInfo = undefined;

        /** @type {import("twgl.js").UniformBlockInfo | undefined} */
        this.markUniformInfo = undefined;

        this.markUniformsAltered = true;

        /** @type {(() => void)[]} */
        this.selectionTextureOps = [];

        /** @type {(() => void)[]} */
        this.scaleResolutionDisposers = [];

        this.rangeMap = new RangeMap();
    }

    get unitView() {
        return this.mark.unitView;
    }

    get encoders() {
        return this.mark.encoders;
    }

    get encoding() {
        return this.mark.encoding;
    }

    /** @returns {any} */
    get properties() {
        return this.mark.properties;
    }

    get font() {
        return getWebGlTextFont(this.mark);
    }

    get opaque() {
        return false;
    }

    get defaultHitTestMode() {
        return this.mark.defaultHitTestMode;
    }

    getType() {
        return this.mark.getType();
    }

    /** @returns {Channel[]} */
    getAttributes() {
        throw new Error("Not implemented.");
    }

    /** @returns {Channel[]} */
    getEncodingAttributes() {
        return [
            ...this.getAttributes(),
            .../** @type {Channel[]} */ (Array.from(this.mark.nonvisualInputs)),
        ];
    }

    initializeGraphics() {
        this.#assertActive();
    }

    /**
     *
     * @param {string} vertexShader
     * @param {string} fragmentShader
     * @param {string[]} [extraHeaders]
     * @protected
     */
    createAndLinkShaders(vertexShader, fragmentShader, extraHeaders = []) {
        for (const axis of ["x", "y"]) {
            if (
                this.properties.clamp === true ||
                this.properties.clamp === axis
            ) {
                extraHeaders.push("#define CLAMP_" + axis.toUpperCase());
            }
        }
        const shaderChannels = this.getEncodingAttributes();
        const encoders = this.encoders;
        const order = this.mark.getOrder();
        const sampleFacetRendering = this.unitView.usesSampleFacetRendering();
        const useVisibleRangeCulling = Boolean(
            this.properties.cullByVisibleRange
        );
        if (sampleFacetRendering) {
            extraHeaders.push("#define SAMPLE_FACET_UNIFORM");
        }
        if (useVisibleRangeCulling) {
            extraHeaders.push("#define VISIBLE_RANGE_CULLING");
        }
        // For debugging
        const debugHeader = "// view: " + this.unitView.getPathString();

        /** @type {string[]} */
        let scaleCode = [];

        /**
         * Attribute definitions. Using set to prevent duplicates caused by
         * multiple channels using the same shared quantitative field.
         * @type {Set<string>}
         */
        const attributeCode = new Set();

        const dedupedEncodingFields = dedupeEncodingFields(encoders);

        /** @param {string} channel */
        const getSelectionAttributeName = (channel) => {
            for (const [key, channels] of dedupedEncodingFields.entries()) {
                if (
                    key[1] &&
                    channels.includes(/** @type {Channel} */ (channel))
                ) {
                    return makeAttributeName(channels);
                }
            }
            return makeAttributeName(/** @type {Channel} */ (channel));
        };

        /** Logical numeric components need no corresponding consumer scale.
         * @param {string} component
         */
        const getIntervalAttributeTypes = (component) =>
            getAttributeAndArrayTypes(
                isGradientSelectionChannel(component)
                    ? undefined
                    : this.unitView
                          .getEncodingScaleResolution(
                              /** @type {import("../../../spec/channel.js").ChannelWithScale} */ (
                                  component
                              )
                          )
                          ?.getScale(),
                /** @type {Channel} */ (component)
            );

        /** @type {string[]} */
        const dynamicMarkUniforms = [];

        const appearanceSelections = collectAppearanceSelections(encoders);
        const selectionParams = new Set(
            appearanceSelections.flatMap(getSelectionPredicateTreeParams)
        );
        for (const param of order?.params ?? []) {
            selectionParams.add(param);
        }

        const intervalUniforms = new Set();

        /**
         * @param {string} param
         * @param {import("../../../selection/selectionPredicateTree.js").SelectionProjection} projection
         */
        const bindIntervalBounds = (
            param,
            { component, input, fieldTarget }
        ) => {
            const encoded = getIntervalAttributeTypes(component);
            const { attributeType, largeHp } = fieldTarget
                ? getAttributeAndArrayTypes(
                      undefined,
                      /** @type {Channel} */ (component)
                  )
                : getIntervalAttributeTypes(input);
            const suffix =
                attributeType === encoded.attributeType
                    ? ""
                    : "_" + attributeType;
            const uniform = PARAM_PREFIX + param + "_" + component + suffix;

            if (!intervalUniforms.has(uniform)) {
                if (largeHp && !hasWideInterval) {
                    hasWideInterval = true;
                    scaleCode.unshift(
                        "bool selectionLeq(uvec2 a, uvec2 b) { return a.x < b.x || (a.x == b.x && a.y <= b.y); }",
                        "bool selectionLt(uvec2 a, uvec2 b) { return a.x < b.x || (a.x == b.x && a.y < b.y); }"
                    );
                }
                intervalUniforms.add(uniform);
                dynamicMarkUniforms.push(
                    `    uniform highp ${attributeType}[2] ${uniform};`
                );
                this.#callAfterShaderCompilation.push(() => {
                    this.registerMarkUniformValue(
                        uniform,
                        { expr: param },
                        (
                            /** @type {import("../../../types/selectionTypes.js").IntervalSelection} */ value
                        ) => {
                            const bounds = value.intervals[
                                /** @type {import("../../../spec/parameter.js").IntervalSelectionChannel} */ (
                                    component
                                )
                            ] ?? [1, 0];
                            return largeHp
                                ? bounds.flatMap((bound) =>
                                      splitLargeHighPrecision(bound)
                                  )
                                : bounds;
                        }
                    );
                });
            }

            return { uniform, largeHp };
        };
        let hasWideInterval = false;

        if (order) {
            extraHeaders.push("#define CONDITIONAL_ORDER");
            dynamicMarkUniforms.push("    // Conditional order pass");
            dynamicMarkUniforms.push("    uniform int uOrderMode;");
        }

        for (const param of selectionParams) {
            const paramRuntime = this.unitView.paramRuntime;
            const selectionRef = paramRuntime.getParamRef(param);
            const selection = selectionRef.get();

            // The selection is supposed to have an empty value at this point
            // so that we can figure out the type of the selection.
            if (!selection) {
                throw new Error(
                    `Cannot infer selection type as the parameter "${param}" has no value. Please ensure that the parameter is properly defined!`
                );
            }

            const uniqueIdAttr = makeAttributeName("uniqueId");

            if (isSinglePointSelection(selection)) {
                // Register a mark uniform for each param. The uniform will have
                // the value of uniqueId of the selected datum.

                const uniformName = PARAM_PREFIX + validateParameterName(param);

                dynamicMarkUniforms.push(`    // Selection parameter`);
                dynamicMarkUniforms.push(
                    `    uniform highp uint ${uniformName};`
                );
                this.#callAfterShaderCompilation.push(() => {
                    this.registerMarkUniformValue(
                        uniformName,
                        { expr: param },
                        (
                            /** @type {import("../../../types/selectionTypes.js").SinglePointSelection} */ selection
                        ) => selection.uniqueId ?? 0
                    );
                });
                scaleCode.push(
                    `bool ${SELECTION_MEMBERSHIP_PREFIX}${param}() {\n` +
                        `    return ${PARAM_PREFIX}${param} != 0u && ${PARAM_PREFIX}${param} == ${uniqueIdAttr};\n` +
                        `}`
                );
                scaleCode.push(
                    `bool ${SELECTION_EMPTY_PREFIX}${param}() {\n` +
                        `    return ${PARAM_PREFIX}${param} == 0u;\n` +
                        `}`
                );
            } else if (isMultiPointSelection(selection)) {
                // We need a texture for each multi-selection parameter.
                // The texture stores an open-addressing hash table of selected uniqueIds.

                const uniformName =
                    SELECTION_TEXTURE_PREFIX + validateParameterName(param);
                scaleCode.push(
                    `// Selection texture\nuniform highp usampler2D ${uniformName};`
                );

                const glHelper = this.glHelper;
                const selectionTextures = glHelper.selectionTextures;

                this.selectionTextureOps.push(() => {
                    // Texture is set in the prepareRender method
                    const selection = selectionRef.get();
                    const texture = selectionTextures.get(selection);
                    if (!texture) {
                        throw new Error(
                            `Bug: no selection texture found for "${param}"!`
                        );
                    }

                    setUniforms(this.programInfo, {
                        [uniformName]: texture,
                    });
                });

                const texName = SELECTION_TEXTURE_PREFIX + param;
                scaleCode.push(
                    `bool ${SELECTION_MEMBERSHIP_PREFIX}${param}() {\n` +
                        `    return hashContainsTexture(${texName}, ${uniqueIdAttr});\n` +
                        `}`
                );
                scaleCode.push(
                    `bool ${SELECTION_EMPTY_PREFIX}${param}() {\n` +
                        `    return isEmptyHashTexture(${texName});\n` +
                        `}`
                );

                // Create the initial texture
                glHelper.createSelectionTexture(selection);

                paramRuntime.watchExpression(param, () => {
                    const selection =
                        /** @type {import("../../../types/selectionTypes.js").MultiPointSelection} */ (
                            selectionRef.get()
                        );
                    glHelper.createSelectionTexture(selection);
                    this.unitView.context.animator.requestRender();
                });
            } else if (isCategorySelection(selection)) {
                const uniformName = PARAM_PREFIX + param + "_categoryCount";
                dynamicMarkUniforms.push(
                    `    uniform highp uint ${uniformName};`
                );
                this.#callAfterShaderCompilation.push(() =>
                    this.registerMarkUniformValue(
                        uniformName,
                        { expr: param },
                        (
                            /** @type {import("../../../types/selectionTypes.js").CategoryPointSelection} */ value
                        ) => value.values.size
                    )
                );
                scaleCode.push(
                    `bool ${SELECTION_EMPTY_PREFIX}${param}() { return ${uniformName} == 0u; }`
                );
            } else if (isIntervalSelection(selection)) {
                const components =
                    /** @type {import("../../../spec/parameter.js").IntervalSelectionChannel[]} */ (
                        Object.keys(selection.intervals)
                    );
                if (components.length === 0) {
                    throw new ViewError(
                        `Interval selection "${param}" has no components.`,
                        this.unitView
                    );
                }

                // Activity belongs to the brush, independent of how each leaf packs its bounds.
                const active = PARAM_PREFIX + param + "_intervalActive";
                dynamicMarkUniforms.push(`    uniform bool ${active};`);
                this.#callAfterShaderCompilation.push(() => {
                    this.registerMarkUniformValue(
                        active,
                        { expr: param },
                        (
                            /** @type {import("../../../types/selectionTypes.js").IntervalSelection} */ value
                        ) =>
                            components.every((component) => {
                                const bounds = value.intervals[component];
                                return bounds && bounds[0] <= bounds[1];
                            })
                    );
                });
                scaleCode.push(
                    `bool ${SELECTION_EMPTY_PREFIX}${param}() { return !${active}; }`
                );
            } else {
                throw new ViewError(
                    `Unsupported selection type "${selection.type}" for WebGL conditional encoding.`,
                    this.unitView
                );
            }
        }

        /** @type {Map<string, string>} */
        const categoryBindings = new Map();
        /**
         * @param {Extract<import("../../../selection/selectionPredicateTree.js").ResolvedSelectionPredicate, {param: string}>} leaf
         */
        const emitSelectionLeaf = (leaf) => {
            const { param, empty } = leaf;
            if (leaf.type === "categories") {
                const input = leaf.projections[0].input;
                const key = param + "/" + input;
                let uniform = categoryBindings.get(key);
                if (!uniform) {
                    uniform =
                        SELECTION_TEXTURE_PREFIX +
                        param +
                        "_category" +
                        categoryBindings.size;
                    categoryBindings.set(key, uniform);
                    scaleCode.push(`uniform highp usampler2D ${uniform};`);
                    const encoder =
                        this.encoders[/** @type {Channel} */ (input)];
                    const resolution = encoder.categoryIndexer
                        ? undefined
                        : this.unitView.getEncodingScaleResolution(
                              getEncoderDataAccessor(encoder).scaleChannel
                          );
                    const runtime = this.unitView.paramRuntime;
                    const ref = runtime.getParamRef(param);
                    /** @type {WebGLTexture | undefined} */
                    let texture;
                    const update = () => {
                        const indexer =
                            encoder.categoryIndexer ??
                            /** @type {any} */ (resolution.getScale().props)
                                .domainIndexer;
                        texture = this.glHelper.createIntegerSetTexture(
                            /** @type {import("../../../types/selectionTypes.js").CategoryPointSelection} */ (
                                ref.get()
                            ).values
                                .values()
                                .map((value) => indexer(value)),
                            texture
                        );
                        this.unitView.context.animator.requestRender();
                    };
                    update();
                    this.scaleResolutionDisposers.push(
                        runtime.effect(
                            resolution
                                ? [ref, resolution.getMappingRef()]
                                : [ref],
                            update
                        ),
                        () => this.gl.deleteTexture(texture)
                    );
                    const sampler = uniform;
                    this.selectionTextureOps.push(() =>
                        setUniforms(this.programInfo, { [sampler]: texture })
                    );
                }
                return `(hashContainsTexture(${uniform}, ${getSelectionAttributeName(input)}) || (${empty} && ${SELECTION_EMPTY_PREFIX}${param}()))`;
            }
            if (leaf.type !== "interval") {
                return `(${SELECTION_MEMBERSHIP_PREFIX}${param}() || (${empty} && ${SELECTION_EMPTY_PREFIX}${param}()))`;
            }
            const dimensions = leaf.projections.map((projection) => {
                const { uniform, largeHp } = bindIntervalBounds(
                    param,
                    projection
                );
                const lo = uniform + "[0]";
                const hi = uniform + "[1]";
                const first = getSelectionAttributeName(projection.input);
                const second = projection.secondaryInput
                    ? getSelectionAttributeName(projection.secondaryInput)
                    : undefined;
                const leq = (
                    /** @type {string} */ a,
                    /** @type {string} */ b
                ) => (largeHp ? `selectionLeq(${a}, ${b})` : `${a} <= ${b}`);
                const lt = (
                    /** @type {string} */ a,
                    /** @type {string} */ b
                ) => (largeHp ? `selectionLt(${a}, ${b})` : `${a} < ${b}`);
                const inside = (/** @type {string} */ value) =>
                    `(${leq(lo, value)} && ${lt(value, hi)})`;
                const datumLo =
                    second === undefined
                        ? first
                        : largeHp
                          ? `(${leq(first, second)} ? ${first} : ${second})`
                          : `min(${first}, ${second})`;
                const datumHi =
                    second === undefined
                        ? first
                        : largeHp
                          ? `(${leq(first, second)} ? ${second} : ${first})`
                          : `max(${first}, ${second})`;
                const test =
                    second === undefined
                        ? inside(first)
                        : projection.hitTest === "endpoints"
                          ? `(${inside(first)} || ${inside(second)})`
                          : projection.hitTest === "encloses"
                            ? `(${leq(lo, datumLo)} && ${leq(datumHi, hi)})`
                            : `(${lt(lo, datumHi)} && ${lt(datumLo, hi)})`;
                return `(${lt(lo, hi)} && ${test})`;
            });
            const active = `!${SELECTION_EMPTY_PREFIX}${param}()`;
            return `((${active} && ${dimensions.join(" && ")}) || (${empty} && !${active}))`;
        };

        /**
         * @param {Channel} channel
         * @param {import("../../../types/encoder.js").Accessor} accessor
         * @param {number} conditionNumber
         * @param {import("../../../types/encoder.js").VegaScale} scale
         */
        const addAccessor = (channel, accessor, conditionNumber, scale) => {
            const channelDef = accessor.channelDef;

            if (isValueDef(channelDef)) {
                if (isExprRef(channelDef.value)) {
                    // An expression that evaluates to a value
                    const { uniformName, uniformGlsl, accessorGlsl, adjuster } =
                        generateDynamicValueGlslAndUniform(
                            channel,
                            conditionNumber
                        );
                    scaleCode.push(accessorGlsl);
                    dynamicMarkUniforms.push(uniformGlsl);

                    this.#callAfterShaderCompilation.push(() => {
                        this.registerMarkUniformValue(
                            uniformName,
                            channelDef.value,
                            adjuster
                        );
                    });
                } else {
                    // A constant value
                    scaleCode.push(
                        generateConstantValueGlsl(
                            channel,
                            conditionNumber,
                            channelDef.value
                        ).accessorGlsl
                    );
                }
            } else if (
                isDatumDef(channelDef) ||
                (isExprDef(channelDef) && accessor.constant)
            ) {
                const datum = isDatumDef(channelDef)
                    ? channelDef.datum
                    : channelDef;
                const { uniformName, uniformGlsl, accessorGlsl } =
                    generateDatumGlslAndUniform(
                        channel,
                        scale,
                        conditionNumber
                    );

                dynamicMarkUniforms.push(uniformGlsl);
                scaleCode.push(accessorGlsl);

                const { largeHp, discrete, packedColor, unscaledEnum } =
                    getAttributeAndArrayTypes(scale, channel);

                /**
                 * Discrete variables both numeric and strings must be "indexed",
                 * 64 bit floats must be converted to vec2.
                 * 32 bit continuous variables go to GPU as is.
                 *
                 * @type {function(import("../../../spec/channel.js").Scalar):(number | number[])}
                 */
                const adjuster = discrete
                    ? /** @type {any} */ (scale.props).domainIndexer
                    : largeHp
                      ? splitLargeHighPrecision
                      : packedColor
                        ? packCssColor
                        : unscaledEnum
                          ? getDiscreteRangeMapper(channel)
                          : (d) => +d;

                this.#callAfterShaderCompilation.push(() => {
                    this.registerMarkUniformValue(uniformName, datum, adjuster);
                });
            } else if (isFieldDef(channelDef)) {
                const dedupedChannels = dedupedEncodingFields.get([
                    channelDef.field,
                    true,
                ]);
                const { attributeGlsl, accessorGlsl } = generateDataGlsl(
                    channel,
                    scale,
                    conditionNumber,
                    dedupedChannels?.includes(channel)
                        ? dedupedChannels
                        : undefined
                );
                attributeCode.add(attributeGlsl);
                scaleCode.push(accessorGlsl);
            } else if (isExprDef(channelDef)) {
                const { attributeGlsl, accessorGlsl } = generateDataGlsl(
                    channel,
                    scale,
                    conditionNumber
                );
                attributeCode.add(attributeGlsl);
                scaleCode.push(accessorGlsl);
            } else {
                throw new ViewError(
                    `Unsupported channel definition: ${JSON.stringify(
                        channelDef
                    )}`,
                    this.unitView
                );
            }
        };

        // Secondary functions use declarations emitted by their primary.
        const channelEntries = Object.entries(encoders);
        for (const channel of primaryPositionalChannels) {
            const secondary = getSecondaryChannel(channel);
            const secondaryIndex = channelEntries.findIndex(
                ([key]) => key === secondary
            );
            const primaryIndex = channelEntries.findIndex(
                ([key]) => key === channel
            );
            if (secondaryIndex < 0 || primaryIndex <= secondaryIndex) continue;
            const [primary] = channelEntries.splice(primaryIndex, 1);
            channelEntries.splice(secondaryIndex, 0, primary);
        }

        /** @type {Set<Channel>} */
        const sharedChannels = new Set();
        /** @type {Set<Channel>} */
        const gapChannels = new Set();
        for (const [channel, encoder] of channelEntries) {
            if (!shaderChannels.includes(channel)) {
                continue;
            }

            const { branches, channelDef, scale } = encoder;

            if (encoder.categoryIndexer) {
                const { attributeType } = getAttributeAndArrayTypes(
                    scale,
                    channel,
                    true
                );
                attributeCode.add(
                    `in highp ${attributeType} ${makeAttributeName(channel)};`
                );
                continue;
            }

            // Generate accessors, one for each condition -------------

            for (let i = 0; i < branches.length; i++) {
                addAccessor(channel, branches[i].accessor, i, scale);
            }

            if (this.mark.nonvisualInputs.has(channel)) continue;

            // Generate scale if needed -------------------------------

            if (scale) {
                const channelDefWithScale = findChannelDefWithScale(channelDef);
                const resolutionChannel =
                    (channelDefWithScale &&
                        channelDefWithScale.resolutionChannel) ||
                    channel;

                const scaleResolution = isChannelWithScale(resolutionChannel)
                    ? this.unitView.getEncodingScaleResolution(
                          resolutionChannel
                      )
                    : null;
                const isPrimary = isPrimaryPositionalChannel(channel);
                const primary = getPrimaryChannel(channel);
                const resource =
                    (channel === "x2" || channel === "y2") &&
                    encoders[primary]?.scale !== scale
                        ? channel
                        : primary;
                if (
                    (isPrimary || channel === "x2" || channel === "y2") &&
                    hasGroupingGaps(scale.props)
                )
                    gapChannels.add(resource);
                const shareScale = isPrimary
                    ? !!this._rendererResources &&
                      scaleResolution?.channel === channel &&
                      this.unitView.resolutions.scale[channel] !==
                          scaleResolution &&
                      (encoders[getSecondaryChannel(channel)]?.scale ??
                          scale) === scale
                    : sharedChannels.has(resource);

                const {
                    glsl,
                    sharedBlock,
                    domainUniform,
                    domainUniformName,
                    rangeUniform,
                    rangeUniformName,
                    paddingUniform,
                    paddingUniformName,
                } = generateScaleGlsl(
                    channel,
                    scale,
                    channelDef,
                    shareScale,
                    resource
                );

                if (isPrimary && sharedBlock) {
                    sharedChannels.add(channel);
                    this.#callAfterShaderCompilation.push(() => {
                        const bind =
                            this.rendererResources.createSharedScaleBinding(
                                scaleResolution,
                                this.programInfo.program,
                                channel
                            );
                        if (bind) this.#sharedScaleBinds.push(bind);
                    });
                }
                scaleCode.push(glsl);

                dynamicMarkUniforms.push(domainUniform, rangeUniform);
                if (paddingUniform) dynamicMarkUniforms.push(paddingUniform);

                if (domainUniform || rangeUniform || paddingUniform) {
                    this.#callAfterShaderCompilation.push(() => {
                        const domainSetter =
                            domainUniform &&
                            this.createMarkUniformSetter(domainUniformName);
                        const rangeSetter =
                            rangeUniform &&
                            this.createMarkUniformSetter(rangeUniformName);
                        const paddingSetter =
                            paddingUniform &&
                            this.createMarkUniformSetter(paddingUniformName);
                        /** @type {number[]} */
                        let previousRange = [];
                        let previousInner = NaN;
                        let previousOuter = NaN;
                        /** @param {import("../../../scales/scaleInstanceManager.js").MappingConfiguration} configuration */
                        const set = (configuration) => {
                            const live = configuration.scale;
                            const current =
                                live.type === scale.type ? live : scale;
                            if (rangeSetter) {
                                const range = getRangeForGlsl(current, channel);
                                if (
                                    !sharedBlock ||
                                    !shallowArrayEquals(range, previousRange)
                                ) {
                                    previousRange = range;
                                    rangeSetter(range);
                                }
                            }
                            if (paddingSetter) {
                                const bandScale =
                                    /** @type {import("../../../genome/scaleIndex.js").ScaleIndex} */ (
                                        current
                                    );
                                const inner = bandScale.paddingInner();
                                const outer = bandScale.paddingOuter();
                                if (
                                    !sharedBlock ||
                                    inner !== previousInner ||
                                    outer !== previousOuter
                                ) {
                                    previousInner = inner;
                                    previousOuter = outer;
                                    paddingSetter([inner, outer]);
                                }
                            }
                            if (domainSetter)
                                domainSetter(
                                    readScaleDomainUniform(
                                        configuration,
                                        current
                                    )
                                );
                        };

                        const mapping = scaleResolution.getMappingRef();
                        // Immediate rendering can run before terminal mapping observers.
                        const binding = this.unitView.paramRuntime.operation(
                            "WebGL scale uniforms",
                            [mapping],
                            () => mapping.get(),
                            set
                        );
                        this.scaleResolutionDisposers.push(binding.dispose);
                    });
                }
            }

            // Generate conditional encoder -------------------------------

            scaleCode.push(
                generateConditionalEncoderGlsl(
                    channel,
                    branches,
                    emitSelectionLeaf
                )
            );
        }

        const conditions = collectSamplingSelections(
            appearanceSelections,
            this.mark.getType() === "point" &&
                /** @type {import("../../../marks/point.js").default} */ (
                    this.mark
                ).hasSemanticSelectionFraction
        ).map((leaf) => emitSelectionPredicateGlsl(leaf, emitSelectionLeaf));

        scaleCode.push(
            "bool isDatumSelected() {\n" +
                (conditions.length > 0
                    ? `    return ${conditions.join(" || ")};`
                    : "    return false;") +
                "\n}"
        );

        if (order) {
            const expression = emitSelectionPredicateGlsl(
                order.predicate.selection,
                emitSelectionLeaf
            );
            scaleCode.push(
                "bool isOrderMatch() {\n" + `    return ${expression};\n` + "}"
            );
        }

        const vertexPrecision = "precision highp float;\nprecision highp int;";

        /**
         * @param {string} shaderCode
         */
        const addDynamicMarkUniforms = (/** @type {string} */ shaderCode) =>
            shaderCode.replace(
                "#pragma markUniforms",
                dynamicMarkUniforms.join("\n")
            );
        const hidden = [];
        // Preserve legacy rect/rule culling and cull every explicitly clamped mark.
        if (
            sampleFacetRendering &&
            (this.properties.clamp ||
                ["rect", "rule", "tick"].includes(this.mark.getType()))
        ) {
            hidden.push("getSampleFacetPos().height == 0.0");
        }
        if (order) {
            hidden.push(
                "(uOrderMode != 0 && (((uOrderMode & 3) == 1) != isOrderMatch()))"
            );
        }
        for (const resource of gapChannels) {
            hidden.push(`!gapFits_${resource}(${RANGE_PREFIX}${resource})`);
        }

        extraHeaders = extraHeaders.map(addDynamicMarkUniforms);
        vertexShader = addDynamicMarkUniforms(vertexShader);
        fragmentShader = addDynamicMarkUniforms(fragmentShader);
        vertexShader = replaceOrderGuard(
            vertexShader,
            hidden.length
                ? `    if (${hidden.join(" || ")}) {
        gl_Position = vec4(100.0, 0.0, 0.0, 0.0);
        return;
    }`
                : ""
        );

        const gapY = gapChannels.has("y") || gapChannels.has("y2");
        const vertexParts = [
            vertexPrecision,
            debugHeader,
            ...extraHeaders,
            GLSL_COMMON,
            GLSL_SELECTION_HASH,
            GLSL_SCALES,
            [...attributeCode].join("\n"),
            ...(gapY ? [GLSL_SAMPLE_FACET] : []),
            ...scaleCode,
            ...(gapY ? [] : [GLSL_SAMPLE_FACET]),
            GLSL_PICKING_VERTEX,
            vertexShader,
        ];

        const fragmentParts = [
            vertexPrecision,
            debugHeader,
            ...extraHeaders,
            GLSL_COMMON,
            GLSL_PICKING_FRAGMENT,
            fragmentShader,
        ];

        const gl = this.gl;

        // Postpone status checking to allow for background compilation
        // See: https://toji.github.io/shader-perf/
        // TODO: It might make sense to cache and share identical programs between mark instances.
        this.programStatus = createProgram(
            gl,
            this.glHelper.compileShader(gl.VERTEX_SHADER, vertexParts),
            this.glHelper.compileShader(gl.FRAGMENT_SHADER, fragmentParts)
        );
    }

    /**
     * Check WebGL shader/program compilation/linking status and finalize
     * initialization.
     *
     * This is done as a separate step after all shader compilations have been
     * initiated. The idea is to allow for parallel background compilation.
     */
    finalizeGraphicsInitialization() {
        this.#assertActive();
        // Allow duplicate finalization calls when multiple init paths overlap.
        if (this.programInfo) {
            return;
        }

        if (!this.programStatus) {
            throw new Error(
                "No program status found! " + this.unitView.getPathString()
            );
        }

        const error = this.programStatus.getProgramErrors();
        if (error) {
            if (error.detail) {
                console.warn(error.detail);
            }
            /** @type {Error & { view?: import("../../../view/view.js").default}} */
            const err = new Error(
                "Cannot create shader program: " + error.message
            );
            err.view = this.unitView;
            throw err;
        }

        this.programInfo = createProgramInfoFromProgram(
            this.gl,
            this.programStatus.program
        );
        delete this.programStatus;

        this.viewUniformInfo = createUniformBlockInfo(
            this.gl,
            this.programInfo,
            "View"
        );
        this.#viewUniformWords = new Uint32Array(this.viewUniformInfo.array);

        this.markUniformInfo = createUniformBlockInfo(
            this.gl,
            this.programInfo,
            "Mark"
        );

        this.gl.useProgram(this.programInfo.program);

        setUniforms(this.programInfo, {
            uSampleFacet: [0, 1],
            uZero: 0.0,
        });

        for (const fn of this.#callAfterShaderCompilation) {
            fn();
        }
        this.#callAfterShaderCompilation = undefined;
    }

    /**
     * Sets a uniform in the Mark block. Requests a render from the animator.
     *
     * @protected
     * @param {string} uniformName
     * @returns {function(any):void}
     */
    createMarkUniformSetter(uniformName) {
        const uniformSetter = this.markUniformInfo.setters[uniformName];
        if (!uniformSetter) {
            throw new Error(
                `Uniform "${uniformName}" not found int the Mark block!`
            );
        }

        return (value) => {
            uniformSetter(value);
            this.markUniformsAltered = true;
            this.unitView.context.animator.requestRender();
        };
    }

    /**
     * Set a uniform based on a mark property. If the property is an expression,
     * register a listener to update the uniform when the params referenced by the
     * expression change.
     *
     * @protected
     * @template T
     * @param {string} uniformName
     * @param {T} propValue
     * @param {(x: Exclude<T, ExprRef>) => any} adjuster
     */
    registerMarkUniformValue(uniformName, propValue, adjuster = (x) => x) {
        const rawSetter = this.createMarkUniformSetter(uniformName);
        const setter = (/** @type {any} */ value) => {
            if (value == null) {
                throw new Error(
                    `Trying to set null/undefined value for uniform: ${uniformName}${
                        isExprRef(propValue) ? `Expr: ${propValue.expr}` : ""
                    }`
                );
            }
            rawSetter(value);
        };

        if (isExprRef(propValue)) {
            /** @type {import("../../../paramRuntime/types.js").ExprRefFunction} */
            let fn;
            const set = () => setter(adjuster(fn(null)));
            fn = this.unitView.paramRuntime.watchExpression(propValue, set);

            // ... and set the initial value
            set();
        } else {
            setter(adjuster(/** @type {Exclude<T, ExprRef>} */ (propValue)));
        }
    }

    /**
     * Delete WebGL buffers etc.
     */
    deleteGraphicsData() {
        const gl = this.gl;

        if (this.vertexArrayInfo) {
            this.gl.bindVertexArray(null);
            gl.deleteVertexArray(this.vertexArrayInfo.vertexArrayObject);
            this.vertexArrayInfo = undefined;
        }

        if (this.bufferInfo) {
            Object.values(this.bufferInfo.attribs).forEach((attribInfo) =>
                this.gl.deleteBuffer(attribInfo.buffer)
            );
            if (this.bufferInfo.indices) {
                this.gl.deleteBuffer(this.bufferInfo.indices);
            }
            this.bufferInfo = undefined;
        }
    }

    dispose() {
        if (this.#disposed) {
            return;
        }
        this.#disposed = true;
        for (const dispose of this.scaleResolutionDisposers) {
            dispose();
        }
        this.scaleResolutionDisposers.length = 0;
        this.deleteGraphicsData();

        if (this.viewUniformInfo) {
            this.gl.deleteBuffer(this.viewUniformInfo.buffer);
            this.viewUniformInfo = undefined;
            this.#viewUniformWords = undefined;
            this.#uploadedViewUniformWords = undefined;
        }
        if (this.markUniformInfo) {
            this.gl.deleteBuffer(this.markUniformInfo.buffer);
            this.markUniformInfo = undefined;
        }
        const program =
            this.programInfo?.program ?? this.programStatus?.program;
        if (program) {
            this.gl.deleteProgram(program);
        }
        this.programInfo = undefined;
        this.programStatus = undefined;
    }

    #assertActive() {
        if (this.#disposed) {
            throw new Error("WebGL mark resources have been disposed.");
        }
    }

    /**
     *
     * @param {any} vertexData TODO: Extract type from VertexBuilder
     */
    updateBufferInfo(vertexData) {
        this.gl.bindVertexArray(null);

        // Attribute uploads include reserved capacity, not just drawn vertices.
        if (
            this.bufferInfo &&
            vertexData.allocatedVertices <= this.bufferInfo.allocatedVertices
        ) {
            this.bufferInfo.numElements = vertexData.vertexCount;
            for (const [attribute, attributeData] of Object.entries(
                vertexData.arrays
            )) {
                // Skip constants
                if (attributeData.data) {
                    // TODO: Check that all attributes and numComponents match
                    setAttribInfoBufferFromArray(
                        this.gl,
                        this.bufferInfo.attribs[attribute],
                        attributeData.data,
                        0
                    );
                }
            }
        } else {
            this.deleteGraphicsData();
            // All-uniform marks have no attribute buffer from which to infer a count.
            this.bufferInfo = {
                attribs: createAttribsFromArrays(this.gl, vertexData.arrays),
                numElements: vertexData.vertexCount,
                allocatedVertices: vertexData.allocatedVertices,
            };

            for (const [attribute, attributeData] of Object.entries(
                vertexData.arrays
            )) {
                this.bytesPerElement.set(
                    attribute,
                    attributeData.data.BYTES_PER_ELEMENT
                );
            }
        }
    }

    /** Convenience method */
    get glHelper() {
        return this._glHelper;
    }

    get rendererResources() {
        if (!this._rendererResources) {
            throw new Error("WebGL renderer resources are not available.");
        }
        return this._rendererResources;
    }

    /** Convenience method */
    get gl() {
        return this.glHelper.gl;
    }

    isReady() {
        return !!(this.bufferInfo && this.programInfo);
    }

    isPickingParticipant() {
        return this.mark.isPickingParticipant();
    }

    /** @returns {MarkDebugState} */
    getDebugState() {
        return {
            markUniformsAltered: this.markUniformsAltered,
            vertexCount: this.bufferInfo?.numElements,
            allocatedVertices: this.bufferInfo?.allocatedVertices,
            rangeCount: this.rangeMap.size,
        };
    }

    /**
     * @protected
     */
    bindOrSetMarkUniformBlock() {
        if (this.markUniformsAltered) {
            setUniformBlock(this.gl, this.programInfo, this.markUniformInfo);
            this.markUniformsAltered = false;
        } else {
            bindUniformBlock(this.gl, this.programInfo, this.markUniformInfo);
        }
    }

    /**
     * Selects the conditional order pass on the existing mark uniform block.
     *
     * @param {"all" | "matching" | "nonmatching"} pass
     * @param {boolean} [secondPass]
     */
    setOrderPass(pass, secondPass = false) {
        setBlockUniforms(this.markUniformInfo, {
            // Low bits select the partition; bit 2 identifies the second visual pass.
            uOrderMode: ORDER_PASS_VALUES[pass] | (secondPass ? 4 : 0),
        });
        this.markUniformsAltered = true;
    }

    /**
     * Configures the WebGL state for rendering the mark instances.
     * A separate preparation stage allows for efficient rendering of faceted
     * views, i.e., multiple views share the uniforms (such as mark properties
     * and scales) and buffers.
     *
     * @param {MarkRenderingOptions} options
     * @returns {(() => void)[]}
     */
    prepareRender(options) {
        const glHelper = this.glHelper;
        const gl = this.gl;
        const uniformSetters = this.programInfo.uniformSetters;

        /** @type {(() => void)[]} */
        const ops = [];

        ops.push(() => {
            if (!this.vertexArrayInfo) {
                this.vertexArrayInfo = createVertexArrayInfo(
                    this.gl,
                    this.programInfo,
                    this.bufferInfo
                );
            }

            gl.useProgram(this.programInfo.program);
        });
        ops.push(...this.#sharedScaleBinds);

        for (const [channel, encoder] of Object.entries(this.encoders)) {
            if (encoder.scale && isDiscrete(encoder.scale.type)) {
                const channelDef = findChannelDefWithScale(encoder.channelDef);
                const resolutionChannel =
                    channelDef.resolutionChannel ?? channel;
                if (!isChannelWithScale(resolutionChannel))
                    throw new Error(
                        "Categorical encoding requires a scale channel."
                    );
                const resolution =
                    this.unitView.getEncodingScaleResolution(resolutionChannel);
                const setTexture =
                    uniformSetters[DOMAIN_TEXTURE_PREFIX + channel];
                if (setTexture) {
                    ops.push(() =>
                        setTexture(
                            this.rendererResources.getCategoricalTexture(
                                resolution
                            )
                        )
                    );
                }
            }
            if (
                channel === "x" ||
                channel === "y" ||
                channel === "x2" ||
                channel === "y2"
            ) {
                const setCuts = uniformSetters["uGapCuts_" + channel];
                const setCount = uniformSetters["uGapCount_" + channel];
                const setGeometry = uniformSetters["uGapGeometry_" + channel];
                if (setCuts || setCount || setGeometry) {
                    const resolution =
                        this.unitView.getEncodingScaleResolution(channel);
                    const geometry =
                        setCount || setGeometry
                            ? new Float32Array(4)
                            : undefined;
                    ops.push(() => {
                        setCuts?.(
                            this.rendererResources.getGapTexture(resolution)
                        );
                        if (geometry) {
                            const count = writeGroupingGapGeometry(
                                resolution,
                                geometry
                            );
                            setCount?.(count);
                            setGeometry?.(geometry);
                        }
                    });
                }
            }
            const texture = glHelper.rangeTextures.get(encoder.scale);
            const setRangeTexture =
                uniformSetters[RANGE_TEXTURE_PREFIX + channel];
            if (texture && setRangeTexture) {
                ops.push(() => setRangeTexture(texture));
            }
        }

        ops.push(...this.selectionTextureOps);

        // TODO: Rendering of the mark should be completely skipped if it doesn't
        // participate picking
        const picking =
            (options.picking ?? false) && this.isPickingParticipant();

        // Note: the block is sent to GPU in setViewport(), which is repeated for each facet
        ops.push(() =>
            setBlockUniforms(this.viewUniformInfo, {
                uViewOpacity:
                    options.applyViewOpacity === false
                        ? 1
                        : this.unitView.getEffectiveOpacity(),
                uPickingEnabled: picking,
            })
        );

        if (this.opaque || options.picking) {
            ops.push(() => gl.disable(gl.BLEND));
        } else {
            ops.push(() => gl.enable(gl.BLEND));
        }

        return ops;
    }

    /**
     * Prepares rendering of a single sample facet.
     *
     * @param {MarkRenderingOptions} options
     * @returns {boolean} true if rendering should proceed,
     *      false if it should be skipped
     */
    prepareSampleFacetRendering(options) {
        const opts = options.sampleFacetRenderingOptions;

        if (opts) {
            const scale = opts.pixelToUnit;
            const pos = opts.locSize.location * scale;
            const height = opts.locSize.size * scale;

            if (height <= 0 || pos > 1 || pos + height < 0) {
                return false;
            }

            // Use WebGL directly, because twgl uses gl.uniform2fv, which has an
            // inferior performance. Based on profiling, this optimization gives
            // a significant performance boost.
            const locationSetter = this.programInfo.uniformSetters.uSampleFacet;
            if (locationSetter) {
                this.gl.uniform2f(
                    // @ts-expect-error
                    locationSetter.location, // TODO: Make a twgl pull request to fix typing
                    pos,
                    height
                );
            }
        }

        return true;
    }

    /**
     * Returns a callback function that the ViewRenderingContext calls to
     * perform the actual rendering either immediately or at a later time.
     *
     * @param {MarkRenderingOptions} options
     * @returns {function():void} A function that renderingContext calls to
     *      trigger the actual rendering
     */
    render(options) {
        // Override
        return undefined;
    }

    /**
     * @param {DrawFunction} draw A function that draws a range of vertices
     * @param {MarkRenderingOptions} options
     * @returns {function():void}
     */
    createRenderCallback(draw, options) {
        const self = this;
        const orderPass = options.orderPass;

        /** @type {(offset: number, count: number) => void} */
        const drawWithOrderPass = orderPass
            ? (offset, count) => {
                  self.setOrderPass(orderPass, options.secondOrderPass);
                  self.bindOrSetMarkUniformBlock();
                  draw(offset, count);
              }
            : draw;

        /** @type {function(import("../gl/dataToVertices.js").RangeEntry):void} rangeEntry */
        let drawWithRangeEntry;

        const scale = this.unitView.getEncodingScaleResolution("x")?.getScale();
        const continuous = scale && isContinuous(scale.type);
        const domainStartOffset = ["index", "locus"].includes(scale?.type)
            ? -1
            : 0;

        /** @type {[number, number]} Recycle to ease garbage collector's work */
        const arr = [0, 0];

        drawWithRangeEntry = (rangeEntry) => {
            if (continuous && rangeEntry.xIndex) {
                const domain = scale.domain();
                const span = Math.abs(domain[1] - domain[0]);
                const vertexIndices = rangeEntry.xIndex(
                    domain[0] + domainStartOffset - span,
                    domain[1] + span,
                    arr
                );
                const offset = vertexIndices[0];
                const count = vertexIndices[1] - offset;
                if (count > 0) {
                    drawWithOrderPass(offset, count);
                }
            } else {
                drawWithOrderPass(rangeEntry.offset, rangeEntry.count);
            }
        };

        const unfacetedRange = this.rangeMap.get(undefined);
        const facetRange = this.rangeMap.get(options.facetId);

        return function renderRange() {
            // Filtered own data can become nonempty after callbacks are cached.
            // Repeat it in every facet, choosing the live range on each draw.
            const rangeEntry = unfacetedRange.count
                ? unfacetedRange
                : facetRange;
            if (
                rangeEntry.count &&
                (!options.sampleFacetRenderingOptions ||
                    self.prepareSampleFacetRendering(options))
            ) {
                drawWithRangeEntry(rangeEntry);
            }
        };
    }

    /**
     * Sets viewport, clipping, and uniforms related to scaling and translation
     *
     * @param {{width: number, height: number}} canvasSize Size of the canvas in logical pixels
     * @param {number} dpr Device pixel ratio
     * @param {import("../../../view/layout/rectangle.js").default} coords
     * @param {ClipOptions} [clip]
     * @param {ClipOptions} [cullClip]
     * @param {number} [pixelOffset]
     * @param {{width:number,height:number}} [_framebufferSize]
     * @param {import("../../../types/rendering.js").RenderingOptions["rotationFrame"]} [rotationFrame]
     * @returns {boolean} true if the viewport is renderable (size > 0)
     */
    setViewport(
        canvasSize,
        dpr,
        coords,
        clip,
        cullClip,
        pixelOffset = RASTER_COORDINATE_OFFSET,
        _framebufferSize,
        rotationFrame
    ) {
        coords = coords.presented();
        clip = presentClip(clip);
        cullClip = presentClip(cullClip);

        const gl = this.gl;
        const props = this.properties;

        const frame = rotationFrame?.presented();
        const xOffset = frame ? -pixelOffset : pixelOffset;
        const yOffset = pixelOffset;

        /** @type {object} */
        let uniforms;

        const viewportScope = createViewportScope(
            canvasSize,
            coords,
            clip ?? (frame ? cullClip : undefined),
            false
        );
        const scopedCoords = viewportScope.coords;

        if (viewportScope.requiresScissor) {
            if (!scopedCoords.isDefined()) {
                return false;
            }

            // Keep the clip and scale factors local, including rule clipping.
            // Only the framebuffer viewport and final vertex positions turn.
            const physicalGlCoords = (
                frame
                    ? [
                          frame.x + scopedCoords.y,
                          canvasSize.height - frame.y2 + scopedCoords.x,
                          scopedCoords.height,
                          scopedCoords.width,
                      ]
                    : [
                          scopedCoords.x,
                          canvasSize.height - scopedCoords.y2,
                          scopedCoords.width,
                          scopedCoords.height,
                      ]
            ).map((x) => x * dpr);

            // Because glViewport accepts only integers, we subtract the rounding
            // errors from xyOffsets to guarantee that graphics in clipped
            // and non-clipped viewports align correctly
            const roundedCoords =
                /** @type {[number, number, number, number]} */ (
                    physicalGlCoords.map((x) => Math.floor(x))
                );
            const dx = physicalGlCoords[0] - roundedCoords[0];
            const dy = physicalGlCoords[1] - roundedCoords[1];
            const xError = frame ? dy : dx;
            const yError = frame ? -dx : dy;

            gl.viewport(...roundedCoords);
            gl.scissor(...roundedCoords);
            gl.enable(gl.SCISSOR_TEST);

            uniforms = {
                uViewOffset: [
                    (coords.x - scopedCoords.x + xOffset + xError / dpr) /
                        scopedCoords.width,
                    (scopedCoords.y2 - coords.y2 - yOffset + yError / dpr) /
                        scopedCoords.height,
                ],
                uViewScale: [
                    coords.width / scopedCoords.width,
                    coords.height / scopedCoords.height,
                ],
            };
        } else {
            if (!coords.isDefined()) {
                return false;
            }

            // Viewport comprises the full canvas
            gl.viewport(
                0,
                0,
                Math.round(canvasSize.width * dpr),
                Math.round(canvasSize.height * dpr)
            );
            gl.disable(gl.SCISSOR_TEST);

            // Offset and scale all drawing to the view rectangle
            uniforms = {
                uViewOffset: [
                    (coords.x + xOffset) / canvasSize.width,
                    (canvasSize.height - coords.y - yOffset - coords.height) /
                        canvasSize.height,
                ],
                uViewScale: [
                    coords.width / canvasSize.width,
                    coords.height / canvasSize.height,
                ],
            };
        }

        setBlockUniforms(this.viewUniformInfo, {
            ...uniforms,
            uQuarterTurn: !!frame,
            uViewportSize: [coords.width, coords.height],
            uLogicalVisibleRect: createLogicalVisibleRect(coords, cullClip),
            uCullByVisibleRange: [
                props.cullByVisibleRange === true ||
                props.cullByVisibleRange === "x"
                    ? 1
                    : 0,
                props.cullByVisibleRange === true ||
                props.cullByVisibleRange === "y"
                    ? 1
                    : 0,
            ],
            uDevicePixelRatio: dpr,
        });

        // Compare the packed state after both mark preparation and viewport setup.
        const words = this.#viewUniformWords;
        const uploaded = this.#uploadedViewUniformWords;
        if (uploaded) {
            let i = 0;
            while (i < words.length && words[i] === uploaded[i]) i++;
            if (i === words.length) {
                bindUniformBlock(gl, this.programInfo, this.viewUniformInfo);
                return true;
            }
        }

        setUniformBlock(gl, this.programInfo, this.viewUniformInfo);
        if (uploaded) uploaded.set(words);
        else this.#uploadedViewUniformWords = words.slice();

        return true;
    }
}

/**
 * @augments {InternMap<K, import("../gl/dataToVertices.js").RangeEntry>}
 * @template K
 */
class RangeMap extends InternMap {
    constructor() {
        super([], JSON.stringify);
    }

    /**
     * @param {K} key
     */
    get(key) {
        let value = super.get(key);
        if (value === undefined) {
            value = {
                offset: 0,
                count: 0,
                xIndex: undefined,
            };
            super.set(key, value);
        }
        return value;
    }

    /**
     *
     * @param {Map<K, import("../gl/dataToVertices.js").RangeEntry>} anotherMap
     */
    migrateEntries(anotherMap) {
        for (const [key, value] of this.entries()) {
            // Buffered draw calls maintain direct references to the range entries.
            // Thus, they cannot just be deleted, but instead, their counts and offsets
            // must be zeroed.
            if (!anotherMap.has(key)) {
                value.offset = 0;
                value.count = 0;
                value.xIndex = undefined;
            }
        }

        for (const [key, value] of anotherMap.entries()) {
            Object.assign(this.get(key), value);
        }
    }
}

/**
 * @param {{ width: number, height: number }} canvasSize
 * @param {Rectangle} coords
 * @param {ClipOptions | undefined} clip
 * @param {boolean} [clipSelf]
 */
export function createViewportScope(canvasSize, coords, clip, clipSelf = true) {
    if (!clip || (!clip.clipX && !clip.clipY)) {
        return {
            requiresScissor: false,
            coords,
        };
    }

    let clippedCoords = clipSelf ? coords.intersect(clip.rect) : clip.rect;

    if (!clip.clipX) {
        clippedCoords = clippedCoords.modify({
            x: 0,
            width: canvasSize.width,
        });
    }

    if (!clip.clipY) {
        clippedCoords = clippedCoords.modify({
            y: 0,
            height: canvasSize.height,
        });
    }

    return {
        requiresScissor: true,
        coords: clippedCoords,
    };
}

/**
 * @param {Rectangle} coords
 * @param {ClipOptions | undefined} clip
 * @returns {[number, number, number, number]}
 */
export function createLogicalVisibleRect(coords, clip) {
    const x1 = clip?.clipX ? (clip.rect.x - coords.x) / coords.width : 0;
    const x2 = clip?.clipX ? (clip.rect.x2 - coords.x) / coords.width : 1;
    const y1 = clip?.clipY ? (coords.y2 - clip.rect.y2) / coords.height : 0;
    const y2 = clip?.clipY ? (coords.y2 - clip.rect.y) / coords.height : 1;

    return [x1, y1, x2, y2];
}

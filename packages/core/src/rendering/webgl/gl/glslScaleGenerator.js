import {
    isContinuous,
    isDiscrete,
    isDiscretizing,
    isInterpolating,
} from "vega-scale";
import { isArray, isBoolean, isNumber, isString } from "vega-util";

import {
    getDiscreteRangeMapper,
    isColorChannel,
    isDiscreteChannel,
    getPrimaryChannel,
    isFieldDef,
    isOffsetChannel,
    isPositionalChannel,
} from "../../../encoder/encoder.js";
import { asArray, peek } from "../../../utils/arrayUtils.js";
import { InternMap } from "internmap";
import { isExprRef } from "../../../paramRuntime/paramUtils.js";
import scaleNull from "../../../utils/scaleNull.js";
import { hasGroupingGaps } from "../../../genome/indexGapMapping.js";
import { getGapPeer } from "../../../marks/markUtils.js";
import { groupingGapGlsl } from "./indexGaps.js";
import { cssColorToRgba } from "../../color.js";
import {
    isIndexLikeDomainType,
    isLargeIndexDomain,
} from "../../../scales/indexLikeDomainUtils.js";

export const ATTRIBUTE_PREFIX = "attr_";
export const DOMAIN_PREFIX = "uDomain_";
export const RANGE_PREFIX = "range_";
export const ACCESSOR_FUNCTION_PREFIX = "accessor_";
export const SCALE_FUNCTION_PREFIX = "scale_";
export const SCALED_FUNCTION_PREFIX = "getScaled_";
export const RANGE_TEXTURE_PREFIX = "uRangeTexture_";
export const DOMAIN_TEXTURE_PREFIX = "uDomainTexture_";
export const PARAM_PREFIX = "uParam_";
export const SELECTION_MEMBERSHIP_PREFIX = "isSelectionMember_";
export const SELECTION_EMPTY_PREFIX = "isSelectionEmpty_";

// https://stackoverflow.com/a/47543127
const FLT_MAX = 3.402823466e38;

/**
 * @typedef {import("../../../spec/channel.js").Channel} Channel
 */

/**
 * Splits a vega-scale type (e.g., linear, sequential-linear) to components.
 *
 * @param {string} type
 */
function splitScaleType(type) {
    const match = type.match(/^(?:(\w+)-)?(\w+)$/);
    if (!match) {
        throw new Error("Not a scale type: " + type);
    }
    return {
        family: match[1] || "continuous",
        transform: match[2],
    };
}

/**
 * Gets the boundary values that the shader uses for discretizing scale buckets.
 * Threshold scales expose the boundaries as their domain, while quantize scales
 * derive them from the domain extent and range count.
 *
 * @param {any} scale
 * @returns {number[]}
 */
export function getDiscretizingDomainForGlsl(scale) {
    if (scale.type === "quantize") {
        return scale.thresholds();
    } else {
        return scale.domain();
    }
}

/**
 * Gets the number of buckets needed for a discrete or discretizing range
 * texture.
 *
 * @param {any} scale
 * @returns {number}
 */
export function getDiscreteRangeCountForGlsl(scale) {
    if (scale.type === "quantize") {
        return scale.range().length;
    } else if (scale.type === "threshold") {
        return scale.domain().length + 1;
    } else {
        return scale.domain().length;
    }
}

/**
 *
 * @param {Channel} channel
 * @param {number} conditionNumber
 * @returns {string}
 */
export function makeAccessorFunctionName(channel, conditionNumber) {
    return `${ACCESSOR_FUNCTION_PREFIX}${channel}_${conditionNumber}`;
}

/**
 * @typedef {object} AccessorParts
 * @prop {Channel} channel
 * @prop {string} accessorGlsl
 * @prop {string} accessorFunctionName
 * @prop {string} [attributeName]
 * @prop {string} [attributeGlsl]
 * @prop {string} [uniformName]
 * @prop {string} [uniformGlsl]
 * @prop {(x: any) => any} [adjuster]
 */

/**
 * Generates GLSL code for a constant value.
 *
 * @param {Channel} channel
 * @param {number} conditionNumber
 * @param {number | number[] | string | boolean} value
 * @returns {AccessorParts}
 */
export function generateConstantValueGlsl(channel, conditionNumber, value) {
    /** @type {VectorizedValue} */
    let vec;
    if (isDiscreteChannel(channel)) {
        vec = vectorize(getDiscreteRangeMapper(channel)(value));
    } else if (isString(value)) {
        if (isColorChannel(channel)) {
            vec = vectorizeCssColor(value);
        } else {
            throw new Error(
                `String values are not supported on the "${channel}" channel: ${value}`
            );
        }
    } else if (isBoolean(value)) {
        vec = vectorize(value ? 1 : 0);
    } else if (value === null) {
        if (isColorChannel(channel)) {
            vec = vectorize([0, 0, 0, 0]);
        } else {
            throw new Error(
                `null value is not supported on the "${channel}" chanel.`
            );
        }
    } else {
        vec = vectorize(value);
    }

    const accessorFunctionName = makeAccessorFunctionName(
        channel,
        conditionNumber
    );
    const accessorGlsl = `
${vec.type} ${accessorFunctionName}() {
    // Constant value
    return ${vec};
}`;

    return {
        channel,
        accessorGlsl,
        accessorFunctionName,
    };
}

/**
 * Generates GLSL code for a dynamic, parameter-driven values. These are mainly
 * used as dynamic mark properties that map to encoding channels.
 *
 * @param {Channel} channel
 * @param {number} conditionNumber
 * @returns {AccessorParts}
 */
export function generateDynamicValueGlslAndUniform(channel, conditionNumber) {
    let dataType = "float";
    /** @type {(x: any) => any} */
    let adjuster = (x) => x;

    if (isColorChannel(channel)) {
        dataType = "vec4";
        adjuster = (x) => (x === null ? [0, 0, 0, 0] : cssColorToRgba(x));
    } else if (isDiscreteChannel(channel)) {
        adjuster = getDiscreteRangeMapper(channel);
    }

    const uniformName = `u${capitalize(channel)}_${conditionNumber}`;

    const uniformGlsl = `    // Dynamic value\n    uniform ${dataType} ${uniformName};`;

    const accessorFunctionName = makeAccessorFunctionName(
        channel,
        conditionNumber
    );
    let accessorGlsl = `
${dataType} ${accessorFunctionName}() {
    // Dynamic value
    return ${uniformName};
}`;

    return {
        channel,
        uniformName,
        uniformGlsl,
        accessorGlsl,
        accessorFunctionName,
        adjuster,
    };
}

/**
 * @param {Channel} channel
 * @param {any} scale
 * @param {number} conditionNumber
 * @param {Channel[]} [sharedQuantitativeChannels] Channels that share the same quantitative field
 * @returns {AccessorParts}
 */
export function generateDataGlsl(
    channel,
    scale,
    conditionNumber,
    sharedQuantitativeChannels = [channel]
) {
    const { attributeType } = getAttributeAndArrayTypes(scale, channel);
    const attributeName = makeAttributeName(sharedQuantitativeChannels);

    const attributeGlsl = `in highp ${attributeType} ${attributeName};`;

    const accessorFunctionName = makeAccessorFunctionName(
        channel,
        conditionNumber
    );

    const accessorGlsl = `
${attributeType} ${accessorFunctionName}() {
    return ${attributeName};
}`;

    return {
        channel,
        attributeName,
        attributeGlsl,
        accessorGlsl,
        accessorFunctionName,
    };
}
/**
 * @param {Channel} channel
 * @param {any} scale
 * @param {number} conditionNumber
 * @returns {AccessorParts}
 */
export function generateDatumGlslAndUniform(channel, scale, conditionNumber) {
    const { attributeType } = getAttributeAndArrayTypes(scale, channel);

    const uniformName = `uDatum_${channel}_${conditionNumber}`;
    const uniformGlsl = `    uniform highp ${attributeType} ${uniformName};`;

    const accessorFunctionName = makeAccessorFunctionName(
        channel,
        conditionNumber
    );
    const accessorGlsl = `
${attributeType} ${accessorFunctionName}() {
    return ${uniformName};
}`;

    return {
        channel,
        uniformName,
        uniformGlsl,
        accessorGlsl,
        accessorFunctionName,
    };
}

/**
 *
 * @param {Channel} channel
 * @param {any} scale
 * @param {import("../../../spec/channel.js").ChannelDef} channelDef
 * @param {boolean} [shareScale]
 * @param {Channel} [resource] Channel declaring the mapping resources.
 */
export function generateScaleGlsl(
    channel,
    scale,
    channelDef,
    shareScale = false,
    resource = getPrimaryChannel(channel)
) {
    scale ??= scaleNull();

    const domainUniformName = DOMAIN_PREFIX + resource;
    const rangeUniformName = RANGE_PREFIX + resource;
    const paddingUniformName = "uPadding_" + resource;
    const hasPaddingUniform = scale.type === "band" || scale.type === "index";
    const paddingArguments = () =>
        hasPaddingUniform
            ? [paddingUniformName + ".x", paddingUniformName + ".y"]
            : scale.type === "point"
              ? [1, scale.padding()]
              : [scale.paddingInner(), scale.paddingOuter()];

    const { hp, attributeType, packedColor } = getAttributeAndArrayTypes(
        scale,
        channel
    );
    if (packedColor) {
        return {
            glsl: `
vec4 ${SCALE_FUNCTION_PREFIX}${channel}(uint value) {
    uvec4 bytes = (uvec4(value) >> uvec4(0u, 8u, 16u, 24u)) & 255u;
    return vec4(bytes) / 255.0;
}`,
        };
    }

    const domainLength = scale.domain
        ? isDiscretizing(scale.type)
            ? getDiscretizingDomainForGlsl(scale).length
            : scale.domain().length
        : undefined;
    const range = getRangeForGlsl(scale, channel);
    const piecewise = isContinuous(scale.type) && domainLength > 2;
    const numericPiecewise =
        piecewise && !isColorChannel(channel) && range?.length === domainLength;
    const continuousRange = numericPiecewise
        ? "segmentRange"
        : rangeUniformName;
    const needsSlot = isDiscretizing(scale.type) || piecewise;
    const usesDomain =
        isContinuous(scale.type) ||
        isDiscretizing(scale.type) ||
        ["band", "point"].includes(scale.type);
    const sharedDomain = shareScale && usesDomain && !needsSlot;
    const sharedBlock = sharedDomain && channel === resource;
    const precision = hp || isColorChannel(channel) ? "highp" : "mediump";

    /** @type {string} */
    let domainUniform;

    /** @type {string[]} The generated shader (concatenated at the end) */
    const glsl = [];

    // For debugging
    glsl.push("");
    glsl.push("/".repeat(70));
    glsl.push(`// Channel: ${channel}`);
    glsl.push("");
    if (sharedBlock) {
        glsl.push(`layout(std140) uniform SharedScale_${resource} {
    ${precision} vec4 ${domainUniformName};
    highp vec4 uGapGeometry_${resource};
    highp int uGapCount_${resource};
};`);
    }

    const { transform } = splitScaleType(scale.type);

    /**
     * @param {string} name
     * @param {...any} args
     */
    const makeScaleCall = (name, ...args) =>
        makeFunctionCall.apply(null, [name, "value", ...args]);

    let functionCall;
    switch (transform) {
        case "linear":
            functionCall = makeScaleCall(
                "scaleLinear",
                "domain",
                continuousRange
            );
            break;

        case "log":
            functionCall = makeScaleCall(
                "scaleLog",
                "domain",
                continuousRange,
                scale.base()
            );
            break;

        case "symlog":
            functionCall = makeScaleCall(
                "scaleSymlog",
                "domain",
                continuousRange,
                scale.constant()
            );
            break;

        case "pow":
        case "sqrt":
            functionCall = makeScaleCall(
                "scalePow",
                "domain",
                continuousRange,
                scale.exponent()
            );
            break;

        case "index":
        case "locus": {
            const gaps = hasGroupingGaps(scale.props);
            const peer = getGapPeer(channelDef);
            const peerAccessor = makeAccessorFunctionName(peer, 0);
            if (gaps && channel === resource)
                glsl.push(groupingGapGlsl(resource, false, sharedDomain));
            if (gaps && peer) glsl.push(`${attributeType} ${peerAccessor}();`);
            functionCall = makeScaleCall(
                gaps ? "scaleGaps_" + resource : "scaleBandHp",
                "domain",
                rangeUniformName,
                ...paddingArguments(),
                scale.align(),
                // @ts-expect-error TODO: fix typing
                toDecimal(channelDef.band ?? (gaps && peer ? 0 : 0.5)),
                ...(gaps
                    ? [
                          peer
                              ? attributeType === "uvec2"
                                  ? `(value.x > ${peerAccessor}().x || (value.x == ${peerAccessor}().x && value.y > ${peerAccessor}().y))`
                                  : `value > ${peerAccessor}()`
                              : false,
                      ]
                    : [])
            );
            break;
        }
        case "point":
        case "band": {
            const gaps = hasGroupingGaps(scale.props);
            if (gaps && channel === resource)
                glsl.push(groupingGapGlsl(resource, true, sharedDomain));
            functionCall = makeScaleCall(
                gaps ? "scaleBandGaps_" + resource : "scaleBand",
                "domain",
                rangeUniformName,
                ...paddingArguments(),
                scale.align(),
                // @ts-expect-error TODO: fix typing
                toDecimal(channelDef.band ?? 0.5)
            );
            break;
        }

        case "ordinal": // Use identity transform and lookup the value from a texture
        case "null":
        case "identity":
            functionCall = makeScaleCall("scaleIdentity");
            break;

        case "threshold":
        case "quantize":
            // TODO: Quantile (it's a specialization of threshold scale)
            break;

        default:
            // TODO: Implement log, sqrt, etc...
            throw new Error(
                `Unsupported scale type: ${
                    scale.type
                }! ${channel}: ${JSON.stringify(channelDef)}`
            );
    }

    /** @type {string} */
    let rangeUniform;

    if (numericPiecewise && channel == resource) {
        rangeUniform = `    uniform highp float ${rangeUniformName}[${domainLength}];`;
    } else if (range && channel == resource && scale.type !== "ordinal") {
        const rangeProp = scale.props.range ?? [];
        // A retained band, point, or index position can get a new declared range.
        const liveBandRange = isPositionalChannel(channel)
            ? ["band", "point", "index"].includes(scale.type)
            : isOffsetChannel(channel) && scale.type === "band";
        if (
            !isColorChannel(channel) &&
            (liveBandRange || isExprRef(rangeProp) || rangeProp.some(isExprRef))
        ) {
            if (range.length < 1 || range.length > 4) {
                // TODO: Use an array instead of (float|vec[234]). This is likely to be a rare case, however.
                throw new Error(
                    `A dynamic range must have 1-4 elements, not ${
                        range.length
                    }! Range: ${JSON.stringify(range)}`
                );
            }
            rangeUniform = `    uniform ${getFloatVectorType(
                range.length
            )} ${rangeUniformName};`;
        } else if (range.length && range.every(isNumber)) {
            const vectorizedRange = vectorizeRange(range);

            glsl.push(
                `const ${vectorizedRange.type} ${rangeUniformName} = ${vectorizedRange};`
            );
        }
    }

    const returnType = getScaledDataTypeForChannel(channel);

    /**
     * An optional interpolator function that maps the transformed value to the range.
     * @type {string}
     */
    let interpolate;
    if (isColorChannel(channel)) {
        const textureUniformName = RANGE_TEXTURE_PREFIX + resource;
        if (channel == resource) {
            glsl.push(`uniform sampler2D ${textureUniformName};`);
        }
        if (isContinuous(scale.type)) {
            interpolate = `getInterpolatedColor(${textureUniformName}, transformed)`;
        } else if (isDiscrete(scale.type) || isDiscretizing(scale.type)) {
            interpolate = `getDiscreteColor(${textureUniformName}, int(transformed))`;
        } else {
            throw new Error("Problem with color scale!");
        }
    } else if (scale.type === "ordinal" || isDiscretizing(scale.type)) {
        const textureUniformName = RANGE_TEXTURE_PREFIX + resource;
        if (channel == resource) {
            glsl.push(`uniform sampler2D ${textureUniformName};`);
        }
        interpolate = `getDiscreteColor(${textureUniformName}, int(transformed)).r`;
    }

    /** @type {string[]} Channel's scale function*/
    const scaleBody = [];

    if (isDiscrete(scale.type)) {
        const texture = DOMAIN_TEXTURE_PREFIX + resource;
        if (channel === resource)
            glsl.push(`uniform highp usampler2D ${texture};`);
        scaleBody.push(`uint slotId = getCategorySlot(${texture}, value);`);
        // Unknown enums keep their zero-valued fallback (circle/forward).
        // Undefined numbers propagate as NaN; missing paint is transparent.
        const unknown = isColorChannel(channel)
            ? "vec4(0.0)"
            : isDiscreteChannel(channel)
              ? "0.0"
              : "uintBitsToFloat(0x7fc00000u)";
        scaleBody.push(`if (slotId == 0u) return ${unknown};`);
        scaleBody.push("value = slotId - 1u;");
    }

    // 1. If scale is piecewise or discretizing, find a matching slot
    scaleBody.push(`int slot = 0;`);
    if (needsSlot) {
        const name = domainUniformName;
        const pastStop = numericPiecewise
            ? `(${name}[0] <= ${name}[${name}.length() - 1] ? value >= ${name}[slot + 1] : value < ${name}[slot + 1])`
            : `value >= ${name}[slot + 1]`;
        // Use a simple linear search.
        // This cannot be put into a function because GLSL requires fixed array lengths for parameters.
        scaleBody.push(
            piecewise
                ? `while (slot < ${name}.length() - 2 && ${pastStop}) { slot++; }`
                : `while (slot < ${name}.length() && value >= ${name}[slot]) { slot++; }`
        );
    }

    // 2. transform
    if (functionCall) {
        const name = domainUniformName;
        if (usesDomain) {
            if (sharedDomain) {
                scaleBody.push(
                    `${hp ? "vec3" : "vec2"} domain = ${name}.${hp ? "xyz" : "xy"};`
                );
            } else if (hp) {
                scaleBody.push(`vec3 domain = ${name};`);
            } else {
                scaleBody.push(
                    `vec2 domain = vec2(${name}[slot], ${name}[slot + 1]);`
                );
            }
        }

        if (numericPiecewise) {
            scaleBody.push(
                `vec2 segmentRange = vec2(${rangeUniformName}[slot], ${rangeUniformName}[slot + 1]);`
            );
        }
        scaleBody.push(`float transformed = ${functionCall};`);

        if (piecewise && !numericPiecewise) {
            scaleBody.push(
                `transformed = (float(slot) + transformed) / (float(${name}.length() - 1));`
            );
        }
    } else {
        // Discretizing scale
        scaleBody.push(`float transformed = float(slot);`);
    }

    // 3. clamp
    if ("clamp" in scale && scale.clamp()) {
        scaleBody.push(
            `transformed = clampToRange(transformed, ${numericPiecewise ? "segmentRange" : vectorizeRange(range)});`
        );
    }
    if (
        channel === "opacity" &&
        isContinuous(scale.type) &&
        scale.props?.round
    ) {
        scaleBody.push("transformed = floor(transformed + 0.5);");
    }

    // 4. interpolate or map to a discrete value
    scaleBody.push(`return ${interpolate ?? "transformed"};`);

    glsl.push(`
${returnType} ${SCALE_FUNCTION_PREFIX}${channel}(${attributeType} value) {
${scaleBody.map((x) => `    ${x}\n`).join("")}
}`);

    const concatenated = glsl.join("\n");

    if (usesDomain && channel == resource && !sharedBlock) {
        // Band, point, index, and locus scale need the domain extent (the first and last elements).
        const length =
            isContinuous(scale.type) || isDiscretizing(scale.type)
                ? domainLength
                : 2;
        domainUniform = hp
            ? `    highp vec3 ${domainUniformName};`
            : `    ${precision} float ${domainUniformName}[${length}];`;
    }

    return {
        glsl: concatenated,
        sharedBlock,
        domainUniformName,
        domainUniform,
        rangeUniformName,
        rangeUniform,
        paddingUniformName,
        paddingUniform:
            hasPaddingUniform && channel === resource
                ? `    uniform vec2 ${paddingUniformName};`
                : undefined,
    };
}

/**
 *
 * @param {Channel} channel
 * @param {import("../../../types/encoder.js").EncodingBranch[]} branches
 * @param {(leaf: Extract<import("../../../selection/selectionPredicateTree.js").ResolvedSelectionPredicate, {param: string}>) => string} [emitLeaf]
 */
export function generateConditionalEncoderGlsl(channel, branches, emitLeaf) {
    const type = getScaledDataTypeForChannel(channel);

    /** @type {string[]}  */
    const conditions = [];
    /** @type {string[]}  */
    const statements = [];

    for (let i = 0; i < branches.length; i++) {
        const { accessor, predicate } = branches[i];
        const accessorFunctionName = makeAccessorFunctionName(channel, i);
        const { selection } = predicate;
        conditions.push(
            selection ? emitSelectionPredicateGlsl(selection, emitLeaf) : null
        );

        statements.push(
            accessor.scaleChannel
                ? `return ${SCALE_FUNCTION_PREFIX}${channel}(${accessorFunctionName}());`
                : `return ${accessorFunctionName}();`
        );
    }

    return `${type} ${SCALED_FUNCTION_PREFIX}${channel}() {
${ifElseGlsl(conditions, statements)}
}

#define ${channel}_DEFINED`;
}

/**
 * Emits the Boolean structure shared by conditional channels and draw order.
 * Leaf expressions are supplied by the mark, which owns attribute bindings.
 *
 * @param {import("../../../selection/selectionPredicateTree.js").ResolvedSelectionPredicate} predicate
 * @param {(leaf: Extract<import("../../../selection/selectionPredicateTree.js").ResolvedSelectionPredicate, {param: string}>) => string} [emitLeaf]
 * @param {(param: string) => string} [emitActive]
 * @returns {string}
 */
export function emitSelectionPredicateGlsl(predicate, emitLeaf, emitActive) {
    if ("all" in predicate) {
        return `(${predicate.all.map((child) => emitSelectionPredicateGlsl(child, emitLeaf, emitActive)).join(" && ")})`;
    }
    if ("any" in predicate) {
        return `(${predicate.any.map((child) => emitSelectionPredicateGlsl(child, emitLeaf, emitActive)).join(" || ")})`;
    }
    if ("not" in predicate) {
        return `(!${emitSelectionPredicateGlsl(predicate.not, emitLeaf, emitActive)})`;
    }
    if ("selectionActive" in predicate) {
        const { param } = predicate.selectionActive;
        return emitActive?.(param) ?? `(!${SELECTION_EMPTY_PREFIX}${param}())`;
    }
    return (
        emitLeaf?.(predicate) ??
        `${SELECTION_MEMBERSHIP_PREFIX}${predicate.param}() || (${predicate.empty} && ${SELECTION_EMPTY_PREFIX}${predicate.param}())`
    );
}

/**
 * Adds a trailing decimal zero so that GLSL is happy.
 *
 * @param {number} number
 * @returns {string}
 */
function toDecimal(number) {
    if (!isNumber(number)) {
        throw new Error(`Not a number: ${number}`);
    }

    if (number == Infinity) {
        return "" + FLT_MAX;
    } else if (number == -Infinity) {
        return "" + -FLT_MAX;
    } else {
        let str = `${number}`;
        if (/^(-)?\d+$/.test(str)) {
            str += ".0";
        }
        return str;
    }
}

/**
 * Turns a number or number array to float or vec[234] string.
 *
 * @param {number | number[]} value
 * @returns {VectorizedValue}
 *
 * @typedef {string & { type: string, numComponents: number }} VectorizedValue
 */
function vectorize(value) {
    if (typeof value == "number") {
        value = [value];
    }
    const numComponents = value.length;
    if (numComponents < 1 || numComponents > 4) {
        throw new Error("Invalid number of components: " + numComponents);
    }

    const type = getFloatVectorType(numComponents);
    const str = `${type}(${value.map(toDecimal).join(", ")})`;

    return Object.assign(str, { type, numComponents });
}

/**
 * @param {number} numComponents
 */
function getFloatVectorType(numComponents) {
    switch (numComponents) {
        case 1:
            return "float";
        case 2:
            return "vec2";
        case 3:
            return "vec3";
        case 4:
            return "vec4";
        default:
            throw new Error("Invalid number of components: " + numComponents);
    }
}

/**
 * @param {Channel} channel
 */
export function getScaledDataTypeForChannel(channel) {
    return isColorChannel(channel)
        ? "vec4"
        : channel == "uniqueId"
          ? "uint"
          : "float";
}

/**
 * @param {string} color
 */
function vectorizeCssColor(color) {
    return vectorize(cssColorToRgba(color));
}

/**
 *
 * @param {number[]} range
 */
function vectorizeRange(range) {
    return vectorize([range[0], peek(range)]);
}

/**
 *
 * @param {string} name
 * @param  {...any} args
 */
function makeFunctionCall(name, ...args) {
    /** @type {string[]} */
    const fixedArgs = [];

    for (const arg of args) {
        if (isNumber(arg)) {
            fixedArgs.push(toDecimal(arg));
        } else if (isArray(arg)) {
            fixedArgs.push(vectorize(arg));
        } else {
            fixedArgs.push(arg);
        }
    }

    return `${name}(${fixedArgs.join(", ")})`;
}

/**
 *
 * @param {import("../../../types/encoder.js").VegaScale} scale
 * @param {import("../../../spec/channel.js").Channel} channel
 * @param {boolean} [categoryIds]
 */
export function getAttributeAndArrayTypes(scale, channel, categoryIds = false) {
    const packedColor = scale?.type === "null" && isColorChannel(channel);
    const unscaledEnum =
        (!scale || scale.type === "null") && isDiscreteChannel(channel);
    const discrete = scale && isDiscrete(scale.type);
    const hp = scale && isIndexLikeDomainType(scale.type);
    const largeHp = hp && isLargeIndexDomain(scale.domain());

    /**
     * @type {{attributeType: string, arrayConstructor: Uint32ArrayConstructor | Float32ArrayConstructor}}
     */
    const props = largeHp
        ? { attributeType: "uvec2", arrayConstructor: Uint32Array }
        : hp || discrete || categoryIds || packedColor || channel == "uniqueId"
          ? { attributeType: "uint", arrayConstructor: Uint32Array }
          : { attributeType: "float", arrayConstructor: Float32Array };

    return Object.assign(props, {
        numComponents: +(
            props.attributeType.match(/^(?:u)?vec([234])$/)?.[1] ?? 1
        ),
        discrete,
        hp,
        largeHp,
        packedColor,
        unscaledEnum,
    });
}

export const HIGH_PRECISION_SPLIT_BITS = 12;
export const HIGH_PRECISION_SPLIT_BASE = 2 ** HIGH_PRECISION_SPLIT_BITS;
export const HIGH_PRECISION_SPLIT_MASK = HIGH_PRECISION_SPLIT_BASE - 1;

/**
 * @param {number} x Must be an integer
 * @param {number[]} [arr]
 */
export function splitHighPrecision(x, arr = []) {
    // Using a bitmask is MUCH faster than using modulo (at least on Chrome 112)
    // https://www.wikiwand.com/en/Modulo#Performance_issues
    const lo = x & HIGH_PRECISION_SPLIT_MASK;
    const hi = x - lo;

    arr[0] = hi;
    arr[1] = lo;

    return arr;
}

/**
 * @param {number} x Must be an integer
 * @param {number[]} [arr]
 */
export function splitLargeHighPrecision(x, arr = []) {
    const lo = x % HIGH_PRECISION_SPLIT_BASE;
    const hi = (x - lo) / HIGH_PRECISION_SPLIT_BASE;

    arr[0] = hi;
    arr[1] = lo;

    return arr;
}

/**
 * @param {number} x
 */
function exactSplitHighPrecision(x) {
    const lo = x % HIGH_PRECISION_SPLIT_BASE;
    const hi = x - lo;

    return [hi, lo];
}

/**
 * @param {number[]} domain
 */
export function toHighPrecisionDomainUniform(domain) {
    return [...exactSplitHighPrecision(domain[0]), domain[1] - domain[0]];
}

/**
 * @param {import("../../../scales/scaleInstanceManager.js").MappingConfiguration} mapping
 * @param {import("../../../types/encoder.js").VegaScale} [scale]
 */
export function readScaleDomainUniform(mapping, scale = mapping.scale) {
    const viewport =
        "viewport" in scale
            ? /** @type {import("../../../scales/scaleBand.js").CategoricalGapScale} */ (
                  scale
              ).viewport()
            : null;
    const domain = isDiscrete(scale.type)
        ? (viewport?.interval ?? [0, mapping.domain.length])
        : isDiscretizing(scale.type)
          ? getDiscretizingDomainForGlsl(scale)
          : scale.domain();
    return isIndexLikeDomainType(scale.type)
        ? toHighPrecisionDomainUniform(domain)
        : domain;
}

/**
 * @typedef {[string, boolean]} FieldKey Tuple: [channel, isQuantitative]]
 */

/**
 * Finds duplicated quantitative fields in the encoding block.
 * They need to be uploaded to the GPU only once.
 *
 * @param {Partial<Record<import("../../../spec/channel.js").Channel, import("../../../types/encoder.js").Encoder>>} encoders
 */
export function dedupeEncodingFields(encoders) {
    /**
     * Value: an array of channels
     * @type {InternMap<FieldKey, import("../../../spec/channel.js").Channel[]>}
     */
    const deduped = new InternMap([], JSON.stringify);

    for (const [channel, encoder] of Object.entries(encoders)) {
        const channelDef = encoder.channelDef;
        if (isFieldDef(channelDef)) {
            const field = channelDef.field;

            /** @type {[string, boolean]} */
            const key = [
                field,
                encoder.scale
                    ? ((isContinuous(encoder.scale.type) ||
                          isDiscretizing(encoder.scale.type)) ??
                      false)
                    : false,
            ];

            deduped.set(key, [...(deduped.get(key) ?? []), channel]);
        }
    }
    // A field may be both a floating coordinate and a packed index.
    // Share its vertex buffer only when the representation also agrees.
    for (const [key, channels] of deduped) {
        if (!key[1] || channels.length < 2) continue;
        const formats = new Set(
            channels.map(
                (channel) =>
                    getAttributeAndArrayTypes(encoders[channel].scale, channel)
                        .attributeType
            )
        );
        if (formats.size > 1) deduped.delete(key);
    }
    return deduped;
}

/**
 * @param {import("../../../spec/channel.js").Channel | import("../../../spec/channel.js").Channel[]} channel
 */
export function makeAttributeName(channel) {
    return ATTRIBUTE_PREFIX + asArray(channel).toSorted().join("_");
}

/**
 * @param {string} str
 */
function capitalize(str) {
    return str[0].toUpperCase() + str.slice(1);
}

/**
 * N.B. Interpolating scales require unit range
 * TODO: Reverse
 * @param {any} scale
 * @param {Channel} channel
 * @returns {number[]}
 */
export const getRangeForGlsl = (scale, channel) =>
    isInterpolating(scale.type) ||
    (isContinuous(scale.type) && isColorChannel(channel))
        ? [0, 1]
        : scale.range
          ? scale.range()
          : undefined;

/**
 * @param {string[]} conditions
 * @param {string[]} statements
 * @returns {string}
 */
export function ifElseGlsl(conditions, statements) {
    if (conditions.length != statements.length) {
        throw new Error("Unequal array lengths");
    }

    const n = conditions.length;

    if (n == 0) {
        return "";
    } else if (n == 1 && conditions[0] == null) {
        return statements[0];
    }

    const parts = [];
    for (let i = 0; i < n; i++) {
        const condition = conditions[i];
        const ifelse =
            i == 0
                ? `if (${condition})`
                : condition == null && i == n - 1
                  ? `else`
                  : `else if (${condition})`;
        parts.push(
            `    ${ifelse} {
        ${statements[i]}
    }`
        );
    }

    return parts.join("\n");
}

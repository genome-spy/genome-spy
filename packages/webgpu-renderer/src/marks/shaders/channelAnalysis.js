import {
    isColorRange,
    isRangeFunction,
    usesRangeTexture,
} from "../scales/scaleStops.js";
import { isPiecewiseScale } from "../scales/scaleUtils.js";
import {
    getScaleDefinition,
    getScaleOutputType,
    getScaleResourceRequirements,
    getScaleType,
} from "../scales/scaleDefinition.js";
import { getFragmentInput, isSeriesChannelConfig } from "../../types.js";

/**
 * @typedef {import("../../index.d.ts").LocalChannelConfigInput} LocalChannelConfigInput
 * @typedef {import("../../index.d.ts").ChannelScale["type"]} ScaleType
 * @typedef {import("../../types.js").ScalarType} ScalarType
 */

/** @typedef {import("../../index.d.ts").ScaleIOContext} ScaleIOContext */

/** @typedef {"series"|"fragment"|"value"|"missing"} ChannelSourceKind */

/**
 * @typedef {ScaleIOContext & {
 *   name: string,
 *   channel: LocalChannelConfigInput,
 *   sourceKind: ChannelSourceKind,
 *   scaleType: ScaleType,
 *   scaleDef: import("../../index.d.ts").ScaleDef,
 *   useRangeTexture: boolean,
 *   isPiecewise: boolean,
 *   needsScaleFunction: boolean,
 *   needsOrdinalRange: boolean,
 *   needsDomainMap: boolean,
 *   stopKind: import("../../index.d.ts").ScaleStopKind | null,
 *   interpolateEnabled: boolean,
 *   allowsScalarToVector: boolean,
 *   isContinuousScale: boolean,
 *   rangeIsFunction: boolean,
 *   rangeIsColor: boolean
 * }} ChannelAnalysis
 *   Normalized channel metadata shared by validation and code generation.
 *   Includes ScaleIOContext fields (inputComponents, outputComponents,
 *   scalarType, outputScalarType).
 */

/**
 * @param {ScalarType | undefined} type
 * @returns {"f32"|"u32"|"i32"}
 */
export function normalizeScalarType(type) {
    return type === "u32" ? "u32" : type === "i32" ? "i32" : "f32";
}

/**
 * @param {LocalChannelConfigInput} channel
 * @returns {ChannelSourceKind}
 */
function getSourceKind(channel) {
    if (getFragmentInput(channel)) return "fragment";
    if (isSeriesChannelConfig(channel)) {
        return "series";
    }
    if (channel.value != null || channel.default != null) {
        return "value";
    }
    return "missing";
}

/**
 * @param {string} name
 * @param {LocalChannelConfigInput} channel
 * @returns {ChannelAnalysis}
 */
export function buildChannelAnalysis(name, channel) {
    const sourceKind = getSourceKind(channel);
    /** @type {import("../../index.d.ts").ScaleDef} */
    const scaleDef = getScaleDefinition(channel.scale);
    const scaleType = getScaleType(channel.scale);
    const outputComponents = channel.components ?? 1;
    const scalarType = normalizeScalarType(channel.type);
    const outputScalarType =
        outputComponents === 1
            ? getScaleOutputType(scaleDef, scalarType)
            : "f32";
    const defaultInputComponents =
        sourceKind === "series" ||
        sourceKind === "fragment" ||
        scaleType === "identity"
            ? outputComponents
            : 1;
    const inputComponents = channel.inputComponents ?? defaultInputComponents;
    const range = channel.scale?.range;
    const rangeIsFunction = isRangeFunction(range);
    const rangeIsColor = isColorRange(
        /** @type {Array<number|number[]|string>|undefined} */ (range)
    );
    const interpolateEnabled =
        rangeIsFunction ||
        channel.scale?.interpolate !== undefined ||
        rangeIsColor;
    const useRangeTexture = usesRangeTexture(channel.scale, outputComponents);
    const isPiecewise = isPiecewiseScale(channel.scale);
    const resourceRequirements = getScaleResourceRequirements(
        scaleDef,
        isPiecewise
    );
    const needsScaleFunction =
        scaleType !== "identity" ||
        isPiecewise ||
        useRangeTexture ||
        outputComponents !== inputComponents;
    const needsOrdinalRange = resourceRequirements.needsOrdinalRange;
    const needsDomainMap = resourceRequirements.needsDomainMap;
    const continuous = scaleDef.continuous;
    const vectorOutputMode = scaleDef.vectorOutput ?? "never";
    const allowsScalarToVector =
        outputComponents > 1 &&
        inputComponents === 1 &&
        scaleType !== "identity" &&
        (vectorOutputMode === "always" ||
            (vectorOutputMode === "interpolated" && interpolateEnabled));

    return {
        name,
        channel,
        sourceKind,
        scaleType,
        scaleDef,
        outputComponents,
        inputComponents,
        scalarType,
        outputScalarType,
        useRangeTexture,
        isPiecewise,
        needsScaleFunction,
        needsOrdinalRange,
        needsDomainMap,
        stopKind: resourceRequirements.stopKind,
        interpolateEnabled,
        allowsScalarToVector,
        isContinuousScale: continuous,
        rangeIsFunction,
        rangeIsColor,
    };
}

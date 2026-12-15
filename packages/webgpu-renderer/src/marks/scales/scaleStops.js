import { cssColorToRgba } from "../../utils/colorUtils.js";
import { getScaleDefinition } from "./scaleDefinition.js";

/** @typedef {import("../../index.d.ts").ScaleStopKind} ScaleStopKind */
/** @typedef {import("../../index.d.ts").ScaleStopLengths} ScaleStopLengths */

/**
 * @typedef {object} StopKindRules
 * @property {(params: { name: string, scale: import("../../index.d.ts").ChannelScale }) => ScaleStopLengths} getLengths
 */

/** @type {Record<ScaleStopKind, StopKindRules>} */
const STOP_KIND_RULES = {
    continuous: {
        getLengths: () => ({ domainLength: 2, rangeLength: 2 }),
    },
    threshold: {
        getLengths: ({ name, scale }) => {
            const domain = Array.isArray(scale.domain) ? scale.domain : [];
            const range = Array.isArray(scale.range) ? scale.range : [];
            if (domain.length === 0) {
                throw new Error(
                    `Threshold scale on "${name}" must define a non-empty domain.`
                );
            }
            if (range.length < 2) {
                throw new Error(
                    `Threshold scale on "${name}" must define at least two range entries.`
                );
            }
            if (range.length !== domain.length + 1) {
                throw new Error(
                    `Threshold scale on "${name}" requires range length of ${
                        domain.length + 1
                    }, got ${range.length}.`
                );
            }
            return { domainLength: domain.length, rangeLength: range.length };
        },
    },
    piecewise: {
        getLengths: ({ name, scale }) => {
            const domain = Array.isArray(scale.domain) ? scale.domain : [];
            const range = Array.isArray(scale.range) ? scale.range : [];
            if (domain.length < 2) {
                throw new Error(
                    `Piecewise scale on "${name}" must define at least two domain entries.`
                );
            }
            if (range.length < 2) {
                throw new Error(
                    `Piecewise scale on "${name}" must define at least two range entries.`
                );
            }
            if (range.length !== domain.length) {
                throw new Error(
                    `Piecewise scale on "${name}" requires range length of ${domain.length}, got ${range.length}.`
                );
            }
            return { domainLength: domain.length, rangeLength: range.length };
        },
    },
};

/**
 * @param {ScaleStopKind} kind
 * @returns {StopKindRules}
 */
function getStopKindRules(kind) {
    return STOP_KIND_RULES[kind];
}

/**
 * @param {string} name
 * @param {ScaleStopKind} kind
 * @param {import("../../index.d.ts").ChannelScale} scale
 * @returns {{ domainLength: number, rangeLength: number }}
 */
export function getScaleStopLengths(name, kind, scale) {
    const def = getScaleDefinition(scale);
    if (def.getStopLengths) {
        const lengths = def.getStopLengths({ name, kind, scale });
        if (lengths) {
            return lengths;
        }
    }
    return getStopKindRules(kind).getLengths({ name, scale });
}

/**
 * @param {string} name
 * @param {Array<number|number[]|string>|undefined} range
 * @param {1|2|4} outputComponents
 * @param {"threshold"|"piecewise"} kind
 * @returns {Array<number|number[]>}
 */
export function normalizeDiscreteRange(name, range, outputComponents, kind) {
    const label = kind === "threshold" ? "Threshold" : "Piecewise";
    if (!Array.isArray(range) || range.length < 2) {
        throw new Error(
            `${label} scale on "${name}" must define at least two range entries.`
        );
    }
    return range.map((value) =>
        normalizeDiscreteRangeValue(name, value, outputComponents, label)
    );
}

/**
 * @param {string} name
 * @param {number|number[]|string} value
 * @param {1|2|4} outputComponents
 * @param {string} label
 * @returns {number|number[]}
 */
export function normalizeDiscreteRangeValue(
    name,
    value,
    outputComponents,
    label
) {
    if (outputComponents === 1) {
        if (typeof value === "number") {
            return value;
        }
        throw new Error(
            `${label} scale on "${name}" expects numeric range values.`
        );
    }

    if (Array.isArray(value)) {
        if (value.length === 4) {
            return value;
        }
        if (value.length === 3) {
            return [...value, 1];
        }
    }
    if (typeof value === "string") {
        return cssColorToRgba(value);
    }
    throw new Error(
        `${label} scale on "${name}" expects vec4 range values or CSS colors.`
    );
}

/**
 * @param {string} name
 * @param {Array<number|number[]|string>|undefined} range
 * @param {1|2|4} outputComponents
 * @returns {Array<number|number[]>}
 */
export function normalizeOrdinalRange(name, range, outputComponents) {
    if (!Array.isArray(range) || range.length === 0) {
        throw new Error(
            `Ordinal scale on "${name}" must define at least one range entry.`
        );
    }
    return range.map((value) =>
        normalizeDiscreteRangeValue(name, value, outputComponents, "Ordinal")
    );
}

/**
 * @param {Array<number|number[]|string>|import("../../index.d.ts").ColorInterpolatorFn|undefined} range
 * @returns {range is Array<string|number[]>}
 */
export function isColorRange(range) {
    if (!Array.isArray(range) || range.length === 0) {
        return false;
    }
    return range.every(
        (value) =>
            typeof value === "string" ||
            (Array.isArray(value) && (value.length === 3 || value.length === 4))
    );
}

/**
 * @param {number} length
 * @returns {number[]}
 */
export function normalizeRangePositions(length) {
    if (length <= 0) {
        return [];
    }
    if (length === 1) {
        return [0];
    }
    const denom = length - 1;
    const positions = new Array(length);
    for (let i = 0; i < length; i++) {
        positions[i] = i / denom;
    }
    return positions;
}

/**
 * @param {unknown} range
 * @returns {range is import("../../index.d.ts").ColorInterpolatorFn}
 */
export function isRangeFunction(range) {
    return typeof range === "function";
}

/**
 * @param {import("../../index.d.ts").ChannelScale | undefined} scale
 * @param {number} outputComponents
 * @returns {boolean}
 */
export function usesRangeTexture(scale, outputComponents) {
    if (!scale) {
        return false;
    }
    const def = getScaleDefinition(scale);
    const rangeFn = isRangeFunction(scale.range);
    const colorRange = isColorRange(scale.range);
    const interpolateEnabled =
        rangeFn || scale.interpolate !== undefined || colorRange;
    if (!interpolateEnabled || outputComponents !== 4) {
        return false;
    }
    return def.continuous;
}

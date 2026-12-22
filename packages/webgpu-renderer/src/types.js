/**
 * @typedef {import("./index.d.ts").ChannelConfigInput} ChannelConfigInput
 * @typedef {import("./index.d.ts").SeriesChannelConfigInput} SeriesChannelConfigInput
 * @typedef {import("./index.d.ts").ValueChannelConfigInput} ValueChannelConfigInput
 * @typedef {import("./index.d.ts").ScalarType} ScalarType
 */

// Internal shader source, set only by mark programs.
export const fragmentInput = Symbol();

// A normalized channel keeps its source kind after its array is consumed.
const uploadedSeries = Symbol();

/** @param {ChannelConfigInput} channel */
export function releaseSeriesData(channel) {
    Object.assign(channel, { [uploadedSeries]: true });
    delete channel.data;
}

/** @typedef {{type: ScalarType, [fragmentInput]: string}} FragmentInput */

/** @param {object} config @returns {string | undefined} */
export function getFragmentInput(config) {
    return Reflect.get(config, fragmentInput);
}

/**
 * @param {ChannelConfigInput} config
 * @returns {config is SeriesChannelConfigInput}
 */
export function isSeriesChannelConfig(config) {
    return !!config && (config.data != null || uploadedSeries in config);
}

/**
 * @param {ChannelConfigInput} config
 * @returns {config is ValueChannelConfigInput}
 */
export function isValueChannelConfig(config) {
    return !!config && "value" in config && config.value != null;
}

/**
 * @param {unknown} value
 * @returns {value is Exclude<import("./index.d.ts").NumericValue, number>}
 */
export function isNumericArray(value) {
    if (Array.isArray(value)) return true;
    if (!ArrayBuffer.isView(value)) return false;
    const type = Object.prototype.toString.call(value);
    return (
        type !== "[object DataView]" &&
        type !== "[object BigInt64Array]" &&
        type !== "[object BigUint64Array]"
    );
}

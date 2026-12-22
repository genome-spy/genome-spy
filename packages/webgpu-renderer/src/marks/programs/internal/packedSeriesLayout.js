import { isSeriesChannelConfig } from "../../../types.js";
import { packHighPrecisionU32Array } from "../../../utils/highPrecision.js";

const WORD_ARRAYS = { f32: Float32Array, i32: Int32Array, u32: Uint32Array };

/**
 * @typedef {import("../../../index.d.ts").ChannelConfigResolved} ChannelConfigResolved
 * @typedef {import("../../../index.d.ts").TypedArray} TypedArray
 * @typedef {import("../../../types.js").ScalarType} ScalarType
 *
 * @typedef {Record<string, TypedArray>} SeriesArrays
 * @typedef {{name:string, key:string, type:ScalarType, components:1|2|4, index:boolean, paint:boolean, checkFinite:boolean}} SeriesField
 * @typedef {(8|16|32|string)[]} SeriesFormat Storage width in bits, or the name of an earlier field sharing the same array.
 *
 * @typedef {object} PackedSeriesLayoutEntry
 * @prop {string} name
 * @prop {"f32"|"u32"|"i32"} scalarType
 * @prop {1|2|4} components
 * @prop {boolean} [index]
 * @prop {number} offset
 *   Element offset within a packed per-instance struct.
 * @prop {number} stride
 *   Total element width of the packed per-instance struct.
 * @prop {{width: 8|16, shift: number}} [bits]
 * @prop {{geometryStride: number, totalStride: number}} [paintRegion]
 *   Sub-word location of a narrow unsigned scalar.
 *
 * @typedef {object} PackedSeriesLayout
 * @prop {Map<string, PackedSeriesLayoutEntry>} entries
 * @prop {string[]} finiteInputs
 * @prop {number} stride Total words per instance for the full layout.
 * @prop {number} [geometryStride] Words per geometry record when paint is split out.
 */

/**
 * Project normalized channels into data-independent requirements in shader order.
 * Each field pairs the shader input name with the public key used for replacement.
 * @param {Record<string, ChannelConfigResolved>} channels
 * @param {ReadonlySet<string>} [paintChannels]
 * @param {(name:string, channel:ChannelConfigResolved)=>boolean} [checkFinite]
 */
export function describeSeries(channels, paintChannels, checkFinite) {
    /** @type {SeriesField[]} */
    const fields = [];
    /** @type {SeriesArrays} */
    const arrays = Object.create(null);
    for (const [name, channel] of Object.entries(channels)) {
        if (!isSeriesChannelConfig(channel)) continue;
        fields.push({
            name,
            key: channel.conditionOf ?? name,
            type: channel.type,
            components: channel.inputComponents ?? channel.components ?? 1,
            index: channel.scale?.type === "index",
            paint: paintChannels?.has(name) ?? false,
            checkFinite: checkFinite?.(name, channel) ?? false,
        });
        arrays[name] = channel.data;
    }
    return { fields, arrays };
}

/**
 * @param {SeriesField[]} fields
 * @param {SeriesArrays} arrays
 * @param {boolean} [aliasByIdentity]
 * @returns {SeriesFormat}
 */
export function inferSeriesFormat(fields, arrays, aliasByIdentity = true) {
    /** @type {Map<TypedArray, string>} */
    const owners = new Map();
    return fields.map(({ name, type, components }) => {
        const data = arrays[name];
        const alias = owners.get(data);
        if (alias) return alias;
        if (aliasByIdentity) owners.set(data, name);
        if (type === "u32" && components === 1) {
            if (data instanceof Uint8Array) return 8;
            if (data instanceof Uint16Array) return 16;
        }
        return 32;
    });
}

/**
 * Build a count-independent layout for shader generation and packing.
 * @param {SeriesField[]} fields
 * @param {SeriesFormat} format
 * @returns {PackedSeriesLayout}
 */
export function buildPackedSeriesLayout(fields, format) {
    /** @type {Map<string, PackedSeriesLayoutEntry>} */
    const entries = new Map();
    /** @type {PackedSeriesLayoutEntry[]} */
    const unique = [];
    /** @type {Record<8|16, PackedSeriesLayoutEntry[]>} */
    const narrowEntries = { 8: [], 16: [] };
    let offset = 0;
    for (const [
        i,
        { name, type: scalarType, components, index },
    ] of fields.entries()) {
        if (
            !Object.hasOwn(WORD_ARRAYS, scalarType) ||
            ![1, 2, 4].includes(components)
        ) {
            throw new Error(
                `Invalid series type or component count for "${name}": ${scalarType} x ${components}.`
            );
        }
        const storage = format[i];
        if (typeof storage === "string") {
            const owner = entries.get(storage);
            if (
                owner?.name !== storage ||
                owner.scalarType !== scalarType ||
                owner.components !== components
            ) {
                throw new Error(
                    `Invalid packed alias "${storage}" for "${name}".`
                );
            }
            entries.set(name, owner);
            continue;
        }
        /** @type {PackedSeriesLayoutEntry} */
        const entry = {
            name,
            scalarType,
            components,
            index,
            offset,
            stride: 0,
        };
        entries.set(name, entry);
        unique.push(entry);
        if (storage === 32) {
            offset += components;
        } else if (
            (storage === 8 || storage === 16) &&
            scalarType === "u32" &&
            components === 1
        ) {
            narrowEntries[storage].push(entry);
        } else {
            throw new Error(`Invalid series width for "${name}".`);
        }
    }

    // Place half-words before bytes so either can fill the last partial word.
    let bitOffset = offset * 32;
    for (const width of /** @type {const} */ ([16, 8])) {
        for (const entry of narrowEntries[width]) {
            entry.offset = Math.floor(bitOffset / 32);
            entry.bits = { width, shift: bitOffset % 32 };
            bitOffset += width;
        }
    }
    const stride = Math.ceil(bitOffset / 32);
    for (const entry of unique) entry.stride = stride;
    const finiteInputs = fields
        .filter((field) => field.checkFinite)
        .map((field) => field.name);
    const layout = { entries, stride, finiteInputs };
    if (!fields.some((field) => field.paint)) return layout;

    // Partition whole words after packing so the split adds no padding.
    // A word stays in geometry if any channel or alias in it is needed there.
    const geometryWords = new Uint8Array(stride);
    for (const { name, paint } of fields) {
        if (!paint) {
            const { offset, components } = entries.get(name);
            geometryWords.fill(1, offset, offset + components);
        }
    }

    /** @type {number[]} */
    const offsets = [];
    let geometryStride = 0;
    let paintStride = 0;
    for (const geometry of geometryWords) {
        offsets.push(geometry ? geometryStride++ : paintStride++);
    }
    if (!geometryStride || !paintStride) return layout;

    const paintRegion = { geometryStride, totalStride: stride };
    for (const entry of unique) {
        const geometry = geometryWords[entry.offset];
        entry.offset = offsets[entry.offset];
        entry.stride = geometry ? geometryStride : paintStride;
        if (!geometry) entry.paintRegion = paintRegion;
    }
    return { ...layout, geometryStride };
}

/**
 * A Float64 index expands to two words when packed.
 * @param {PackedSeriesLayoutEntry} entry
 * @param {TypedArray} data
 */
function columnWidth(entry, data) {
    return entry.index && data instanceof Float64Array && entry.components === 2
        ? 1
        : entry.components;
}

/**
 * @param {PackedSeriesLayout} layout
 * @param {SeriesArrays} arrays
 */
export function inferSeriesCount(layout, arrays) {
    let inferred = null;
    for (const [name, entry] of layout.entries) {
        const data = arrays[name];
        if (!data) throw new Error(`Missing data for channel "${name}"`);
        const divisor = columnWidth(entry, data);
        if (data.length % divisor) {
            throw new Error(
                `Channel "${name}" length (${data.length}) must be divisible by ${divisor}.`
            );
        }
        const count = data.length / divisor;
        if (inferred !== null && count !== inferred) {
            throw new Error(
                `Channel "${name}" count (${count}) does not match inferred count (${inferred}).`
            );
        }
        inferred = count;
    }
    return inferred;
}

/**
 * @param {PackedSeriesLayout} layout
 * @param {SeriesArrays} arrays
 * @param {number} count
 */
export function packSeries(layout, arrays, count) {
    const words = packSeriesArrays(layout, arrays, count);
    // Only clamped rectangle fill ramps need this summary to select opaque rendering.
    const finite = layout.finiteInputs.every((name) =>
        arrays[name].subarray(0, count).every(Number.isFinite)
    );
    return { words, finite, count };
}

/**
 * @param {PackedSeriesLayout} layout
 * @param {SeriesArrays} arrays
 * @param {number} count
 */
export function packSeriesArrays(layout, arrays, count) {
    // Validate live prefixes before allocating any staging storage.
    if (!Number.isSafeInteger(count) || count < 0)
        throw new Error("Invalid series count.");
    for (const [name, entry] of layout.entries) {
        const data = arrays[name];
        if (!data) throw new Error(`Missing data for channel "${name}"`);
        if (data.buffer instanceof ArrayBuffer && data.buffer.detached)
            throw new Error(`Channel "${name}" has a detached buffer.`);
        if (data.length < count * columnWidth(entry, data))
            throw new Error(
                `Channel "${name}" length (${data.length}) is less than count (${count}).`
            );
    }

    const words = new Uint32Array(count * layout.stride);
    const paintStart = count * (layout.geometryStride ?? 0);
    for (const [name, entry] of layout.entries) {
        let source = arrays[name];
        if (entry.name !== name) {
            if (source !== arrays[entry.name]) {
                throw new Error(
                    `Series channels "${entry.name}", "${name}" must share the same buffer.`
                );
            }
            continue;
        }
        const inputComponents = entry.components;

        if (
            entry.scalarType === "u32" &&
            entry.index &&
            source instanceof Float64Array
        ) {
            if (inputComponents !== 2) {
                throw new Error(
                    `Channel "${entry.name}" requires inputComponents: 2 when providing Float64Array data.`
                );
            }
            source = packHighPrecisionU32Array(source.subarray(0, count));
        }

        const {
            stride,
            offset: entryOffset,
            components,
            bits,
            scalarType,
        } = entry;
        const offset = entryOffset + (entry.paintRegion ? paintStart : 0);
        const ArrayType = bits
            ? bits.width === 8
                ? Uint8Array
                : Uint16Array
            : WORD_ARRAYS[scalarType];
        if (!(source instanceof ArrayType)) {
            const article = scalarType === "i32" ? "an" : "a";
            throw new Error(
                `Channel "${entry.name}" expects ${article} ${ArrayType.name} for ${scalarType} data`
            );
        }

        const sourceWords = bits
            ? source
            : new Uint32Array(source.buffer, source.byteOffset, source.length);
        if (bits) {
            for (let i = 0, target = offset; i < count; i++, target += stride) {
                words[target] |= sourceWords[i] << bits.shift;
            }
        } else if (components === 1) {
            for (let i = 0, target = offset; i < count; i++, target += stride) {
                words[target] = sourceWords[i * inputComponents];
            }
        } else {
            for (let i = 0; i < count; i++) {
                const base = i * stride + offset;
                const srcBase = i * inputComponents;
                for (let c = 0; c < components; c++) {
                    words[base + c] = sourceWords[srcBase + c];
                }
            }
        }
    }

    return words;
}

import { isSeriesChannelConfig } from "../../../types.js";
import { packHighPrecisionU32ArrayInto } from "../../../utils/highPrecision.js";

const WORD_ARRAYS = { f32: Float32Array, i32: Int32Array, u32: Uint32Array };

/**
 * @typedef {import("../../../index.d.ts").ChannelConfigResolved} ChannelConfigResolved
 * @typedef {import("../../../index.d.ts").TypedArray} TypedArray
 * @typedef {import("../../utils/channelSpecUtils.js").ChannelSpec} ChannelSpec
 * @typedef {import("../../../types.js").ScalarType} ScalarType
 *
 * @typedef {object} PackedSeriesLayoutEntry
 * @prop {string} name
 * @prop {"f32"|"u32"|"i32"} scalarType
 * @prop {1|2|4} components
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
 * @prop {number} stride Total words per instance for the full layout.
 * @prop {number} [geometryStride] Words per geometry record when paint is split out.
 */

/**
 * Build per-instance packed layout metadata for series channels.
 * Offsets are relative to a record in its region and stay stable as count changes.
 *
 * @param {Record<string, ChannelConfigResolved>} channels
 * @param {Record<string, ChannelSpec>} channelSpecs
 * @param {Map<string, string>} [seriesBufferAliases]
 * @param {ReadonlySet<string>} [paintChannels]
 * @returns {PackedSeriesLayout}
 */
export function buildPackedSeriesLayout(
    channels,
    channelSpecs,
    seriesBufferAliases = new Map(),
    paintChannels
) {
    /** @type {Map<string, PackedSeriesLayoutEntry>} */
    const entries = new Map();
    /** @type {Map<string, PackedSeriesLayoutEntry>} */
    const entriesByAlias = new Map();
    /** @type {Record<8|16, PackedSeriesLayoutEntry[]>} */
    const narrowEntries = { 8: [], 16: [] };
    let offset = 0;

    for (const [name, channel] of Object.entries(channels)) {
        if (!isSeriesChannelConfig(channel)) {
            continue;
        }
        const scalarType = channel.type ?? channelSpecs[name]?.type;
        if (!scalarType) {
            throw new Error(`Missing type for series channel "${name}".`);
        }
        if (
            scalarType !== "f32" &&
            scalarType !== "u32" &&
            scalarType !== "i32"
        ) {
            throw new Error(
                `Packed series only supports f32/u32/i32 channels. "${name}" is ${scalarType}.`
            );
        }
        const components = /** @type {1|2|4} */ (
            channel.inputComponents ?? channel.components ?? 1
        );
        if (components !== 1 && components !== 2 && components !== 4) {
            throw new Error(
                `Packed series only supports 1, 2, or 4 components. "${name}" is ${components}.`
            );
        }
        const aliasKey = seriesBufferAliases.get(name) ?? name;
        const existing = entriesByAlias.get(aliasKey);
        if (existing) {
            if (
                existing.scalarType !== scalarType ||
                existing.components !== components
            ) {
                throw new Error(
                    `Packed alias "${aliasKey}" must keep type/components consistent.`
                );
            }
            entries.set(name, existing);
            continue;
        }
        /** @type {PackedSeriesLayoutEntry} */
        const entry = {
            name,
            scalarType,
            components,
            offset,
            stride: 0,
        };
        entries.set(name, entry);
        entriesByAlias.set(aliasKey, entry);
        const array = channel.data;
        if (
            scalarType === "u32" &&
            components === 1 &&
            (array instanceof Uint8Array || array instanceof Uint16Array)
        ) {
            narrowEntries[array instanceof Uint8Array ? 8 : 16].push(entry);
        } else {
            offset += components;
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
    for (const entry of entriesByAlias.values()) entry.stride = stride;
    const layout = { entries, stride };
    if (!paintChannels) return layout;

    // Partition whole words after packing so the split adds no padding.
    // A word stays in geometry if any channel or alias in it is needed there.
    const geometryWords = new Uint8Array(stride);
    for (const [name, { offset, components }] of entries) {
        if (!paintChannels.has(name)) {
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
    for (const entry of entriesByAlias.values()) {
        const geometry = geometryWords[entry.offset];
        entry.offset = offsets[entry.offset];
        entry.stride = geometry ? geometryStride : paintStride;
        if (!geometry) entry.paintRegion = paintRegion;
    }
    return { ...layout, geometryStride };
}

/**
 * Pack series arrays into per-instance interleaved buffers for the layout.
 *
 * @param {object} params
 * @param {Record<string, ChannelConfigResolved>} params.channels
 * @param {Record<string, TypedArray>} [params.arrays]
 * @param {PackedSeriesLayout} params.layout
 * @param {number} params.count
 * @returns {Uint32Array}
 */
export function packSeriesArrays({ channels, arrays, layout, count }) {
    const words = new Uint32Array(count * layout.stride);
    const paintStart = count * (layout.geometryStride ?? 0);
    const packedEntries = new Set();

    for (const entry of layout.entries.values()) {
        if (packedEntries.has(entry)) {
            continue;
        }
        packedEntries.add(entry);
        const channel = channels[entry.name];
        if (!channel || !isSeriesChannelConfig(channel)) {
            throw new Error(`Missing series data for "${entry.name}".`);
        }
        const inputComponents =
            channel.inputComponents ?? channel.components ?? entry.components;
        const required = count * inputComponents;
        let source = arrays?.[entry.name] ?? channel.data;
        if (!source) {
            throw new Error(`Missing data for "${entry.name}".`);
        }

        if (
            entry.scalarType === "u32" &&
            channel.scale?.type === "index" &&
            source instanceof Float64Array
        ) {
            if (inputComponents !== 2) {
                throw new Error(
                    `Channel "${entry.name}" requires inputComponents: 2 when providing Float64Array data.`
                );
            }
            const packed = new Uint32Array(source.length * 2);
            packHighPrecisionU32ArrayInto(source, packed);
            source = packed;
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
        if (source.length < required) {
            throw new Error(
                `Channel "${entry.name}" length (${source.length}) is less than count (${count}).`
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

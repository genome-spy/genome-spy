import { prepareSeries } from "@genome-spy/webgpu-renderer/series";
import { measurePerformance } from "../../debug/performanceProfiler.js";
import { packHighPrecisionU32Array } from "@genome-spy/webgpu-renderer/high-precision";
import { bindAccessorField } from "../../data/columnar/accessors.js";
import { rowCount } from "../../data/columnar/block.js";
import { finiteNumber } from "../../encoder/accessor.js";
import { fieldPath, getDenseFlatColumn } from "../../data/columnar/fields.js";
import { bindDictionaryIds } from "../dictionaryIds.js";

/** @typedef {import("../../data/columnar/block.js").Block} Block */
/** @typedef {import("../../spec/channel.js").Scalar} Scalar */
/** @typedef {import("../../data/columnar/accessors.js").ReadValue} ReadValue */
/** @typedef {NonNullable<import("../../types/encoder.js").Accessor["fieldBinding"]>} FieldBinding */
/** @typedef {FieldBinding | ((block: Block) => ReadValue)} SeriesInput */
/** @typedef {{length: number, blocks: readonly Block[]}} SeriesData */
/** @typedef {import("../dictionaryIds.js").CategoryIndexer} CategoryIndexer */
/** @typedef {Map<string, 1|2|4>} CategoryWidths */
/** @typedef {"regular"|"large"|"float"|"id"|"category"|Map<string,number>} Conversion */
/** @typedef {(message: string) => Error} ErrorFactory */
/** @typedef {Float32Array | Float64Array | Uint32Array | string[]} SeriesArray */
/** @typedef {(value: Scalar) => SeriesArray[number]} SeriesConversion */
/** @typedef {(column: import("../../data/columnar/block.js").Column, selection: Uint32Array | undefined, count: number, offset: number, target: SeriesArray, convert: SeriesConversion) => void} DenseSeriesWriter */

// Keep independent JIT feedback per field binding across data replacements.
// A null entry defers compilation of a medium series until its next fill.
/** @type {WeakMap<FieldBinding, DenseSeriesWriter | null>} */
const denseWriters = new WeakMap();
let nextDenseWriterId = 0;

/** Give large series independent call sites for their field and conversion types. */
function createDenseSeriesWriter() {
    return /** @type {DenseSeriesWriter} */ (
        new Function(
            "column, selection, count, offset, target, convert",
            `
            // WebGPU series ${nextDenseWriterId++}
            if (selection) {
                for (let i = 0; i < count; i++)
                    target[offset + i] = convert(column[selection[i]]);
            } else {
                for (let i = 0; i < count; i++)
                    target[offset + i] = convert(column[i]);
            }
        `
        )
    );
}

/**
 * @template {SeriesArray} T
 * @param {SeriesData} data
 * @param {SeriesInput} input
 * @param {T} target
 * @param {(value: Scalar) => T[number]} convert
 * @param {{indexer?: import("../dictionaryIds.js").CategoryIndexer, copy?: "u32" | "finite"}} [options]
 *   Copy only values the converter preserves (u32 or finite numbers and NaN).
 * @returns {T}
 */
export function writeSeries(
    data,
    input,
    target,
    convert,
    { indexer, copy } = {}
) {
    const binding = typeof input === "function" ? undefined : input;
    const accessor = { fieldBinding: binding };
    let writeDense = binding && denseWriters.get(binding);
    // Probing for a direct copy must not trigger compilation for small series.
    const useWriter = data.length > 10_000 || writeDense !== undefined;
    if (binding && !useWriter && data.length > 400) {
        denseWriters.set(binding, null);
    }
    const normalize = binding?.normalize;
    const copyUint32 =
        copy === "u32" && !normalize && target instanceof Uint32Array;
    const path =
        binding && (copyUint32 || useWriter) && fieldPath(binding.field);
    const convertDense =
        copy === "finite" && normalize === finiteNumber
            ? finiteNumber
            : normalize
              ? (/** @type {Scalar} */ value) => convert(normalize(value))
              : convert;
    let offset = 0;
    for (const block of data.blocks) {
        const count = rowCount(block);
        const selection = block.selection;
        const readId = bindDictionaryIds(block, accessor, indexer);
        const column =
            !readId &&
            path &&
            path.length === 1 &&
            getDenseFlatColumn(block, path[0]);
        if (copyUint32 && column instanceof Uint32Array) {
            if (selection) {
                for (let i = 0; i < count; i++)
                    target[offset + i] = column[selection[i]];
            } else {
                target.set(column, offset);
            }
        } else if (copyUint32 && column) {
            for (let i = 0; i < count; i++) {
                const value = /** @type {Scalar} */ (
                    column[selection ? selection[i] : i]
                );
                target[offset + i] =
                    typeof value === "number" && value === value >>> 0
                        ? value
                        : /** @type {number} */ (convert(value));
            }
        } else if (column && useWriter) {
            if (!writeDense) {
                writeDense = createDenseSeriesWriter();
                denseWriters.set(binding, writeDense);
            }
            writeDense(column, selection, count, offset, target, convertDense);
        } else {
            const read =
                readId ??
                (typeof input === "function"
                    ? input(block)
                    : bindAccessorField(block, input));
            for (let i = 0; i < count; i++) {
                const row = selection ? selection[i] : i;
                target[offset + i] = readId ? readId(row) : convert(read(row));
            }
        }
        offset += count;
    }
    return target;
}

/**
 * @param {ErrorFactory} fail
 * @param {string} channel
 * @param {unknown} raw
 */
export function readUnsignedInteger(fail, channel, raw) {
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value < 0 || value > 0xffffffff) {
        throw fail(`Channel "${channel}" must contain u32 integers.`);
    }
    return value;
}

/**
 * @param {ErrorFactory} fail
 * @param {string} channel
 * @param {unknown} rawValue
 */
export function readIndexValue(fail, channel, rawValue) {
    const value = Math.floor(Number(rawValue));
    if (!Number.isSafeInteger(value) || value < 0) {
        throw fail(
            `Channel "${channel}" must contain finite non-negative values within the safe integer range.`
        );
    }
    return value;
}

/**
 * @param {ErrorFactory} fail
 * @param {string} channel
 * @param {Map<string, number>} values
 * @param {unknown} raw
 */
export function getEnumValue(fail, channel, values, raw) {
    const value = values.get(String(raw));
    if (value === undefined) {
        throw fail(`Unsupported ${channel}: ${String(raw)}`);
    }
    return value;
}

/**
 * Cache single-character IDs for this conversion only, in encounter order.
 * @param {(value: Scalar) => number} convert
 */
function cacheCharacterIds(convert) {
    /** @type {number[]} */
    const ids = [];
    return (/** @type {Scalar} */ value) => {
        if (typeof value !== "string" || value.length !== 1)
            return convert(value);
        const code = value.charCodeAt(0);
        return code < 128 ? (ids[code] ??= convert(value)) : convert(value);
    };
}

/**
 * @param {SeriesData} data
 * @param {SeriesInput} input
 * @param {string} channel
 * @param {Conversion} kind
 * @param {CategoryWidths | undefined} widths Raster tile inputs always use full words.
 * @param {CategoryIndexer | undefined} indexer
 * @param {ErrorFactory} fail
 */
export function extractSeries(
    data,
    input,
    channel,
    kind,
    widths,
    indexer,
    fail
) {
    if (kind === "float") {
        return writeSeries(
            data,
            input,
            new Float32Array(data.length),
            (raw) => {
                const value = Number(raw);
                if (!Number.isFinite(value) && !Number.isNaN(value)) {
                    throw fail(
                        `Channel "${channel}" contains an infinite value.`
                    );
                }
                return value;
            },
            { copy: "finite" }
        );
    }
    if (kind === "id") {
        return writeSeries(
            data,
            input,
            new Uint32Array(data.length),
            (raw) => readUnsignedInteger(fail, channel, raw),
            { copy: "u32" }
        );
    }
    if (kind === "large" || kind === "regular") {
        const large = kind === "large";
        const ArrayType = large ? Float64Array : Uint32Array;
        const values = writeSeries(
            data,
            input,
            new ArrayType(data.length),
            (raw) => readIndexValue(fail, channel, raw),
            { copy: large ? undefined : "u32" }
        );
        return large ? packHighPrecisionU32Array(values) : values;
    }

    /** @param {Scalar} raw */
    const convert = (raw) =>
        kind === "category"
            ? readUnsignedInteger(fail, channel, indexer ? indexer(raw) : raw)
            : getEnumValue(fail, channel, kind, raw);
    const encode = data.length > 500 ? cacheCharacterIds(convert) : convert;
    const values = writeSeries(
        data,
        input,
        new Uint32Array(data.length),
        encode,
        { indexer }
    );
    if (!widths) return values;

    // Keep the format across filtering and updates that happen to omit large IDs.
    let width = widths.get(channel) ?? 1;
    if (width === 4) return values;
    for (let i = 0; i < values.length; i++) {
        const id = values[i];
        if (id > 0xffff) {
            width = 4;
            break;
        }
        if (id > 0xff) width = 2;
    }
    widths.set(channel, width);
    return width === 1
        ? new Uint8Array(values)
        : width === 2
          ? new Uint16Array(values)
          : values;
}

/** @typedef {{channel:string,field:string,finite:boolean,indexed:boolean,kind:Conversion,format?: "regular"|"large"|"opacity",alias?:string}} FieldRequest */

/** A host scale may have assigned more IDs since its lookup was copied. */
export class MissingCategoryError extends Error {}

/**
 * Only the first argument crosses a worker boundary. Local bindings preserve
 * diagnostics and dense writer identity without copying scale domains.
 * @param {{layout:import("@genome-spy/webgpu-renderer/series").SeriesLayout, fields: FieldRequest[], blocks: readonly Block[], widths?:CategoryWidths, lookups?:Record<string,ReadonlyMap<Scalar,number>>}} request
 * @param {{bindings:Record<string,FieldBinding>, indexers:Record<string,CategoryIndexer>}} [local]
 * @param {ErrorFactory} [fail]
 */
export function prepareWebGpuSeries(
    { layout, fields, blocks, widths, lookups },
    local,
    fail = (message) => new Error(message)
) {
    const data = {
        blocks,
        length: blocks.reduce((sum, b) => sum + rowCount(b), 0),
    };
    const next = new Map(widths);
    /** @type {Record<string,import("@genome-spy/webgpu-renderer").TypedArray>} */
    const arrays = {};
    for (const { channel, field, finite, kind, alias, indexed } of fields) {
        if (alias) {
            arrays[channel] = arrays[alias];
            continue;
        }
        const binding = local?.bindings[channel] ?? {
            field,
            normalize: finite ? finiteNumber : undefined,
        };
        const lookup = lookups?.[channel];
        /** @type {CategoryIndexer | undefined} */
        const indexer =
            indexed && !local
                ? (value) => {
                      const id = lookup?.get(value);
                      if (id === undefined)
                          throw new MissingCategoryError(
                              "Missing category for " + channel
                          );
                      return id;
                  }
                : local?.indexers[channel];
        arrays[channel] = measurePerformance(
            "seriesExtraction." + channel,
            () =>
                extractSeries(data, binding, channel, kind, next, indexer, fail)
        );
    }
    return { packet: prepareSeries(layout, arrays), widths: next };
}

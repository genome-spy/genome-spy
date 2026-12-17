import { InternMap } from "internmap";
import facetKey from "../../data/columnar/facetKey.js";
import ColumnarReadout from "../../data/columnarReadout.js";
import { compileColumnExpression } from "../../data/columnar/expressions/compile.js";
import { compileExpression } from "../../paramRuntime/expressionCompiler.js";
import { finiteNumber } from "../../encoder/accessor.js";
import { isDatumDef, isExprDef, isValueDef } from "../../encoder/encoder.js";
import { isExprRef } from "../../paramRuntime/paramUtils.js";
import { fieldPath, getDenseFlatColumn } from "../../data/columnar/fields.js";
import {
    bindColumnarAccessor,
    bindRecord,
} from "../../data/columnar/accessors.js";
import { physicalIndex, rowCount } from "../../data/columnar/block.js";
import { countPerformance } from "../../debug/performanceProfiler.js";
import { bindDictionaryIds } from "../dictionaryIds.js";
import {
    createMarkXIndexer,
    createMarkXIndexSpec,
    getMarkXIndexScaleResolution,
} from "../xIndex/markXIndex.js";

/** @typedef {import("../../data/columnar/block.js").Block} Block */
/** @typedef {readonly unknown[] | undefined} FacetKey */
/** @typedef {import("../../types/encoder.js").Accessor} Accessor */
/** @typedef {import("../../spec/channel.js").Scalar} Scalar */
/** @typedef {import("../../data/columnar/accessors.js").ReadValue} ReadValue */
/** @typedef {Float32Array | Float64Array | Uint32Array | string[]} SeriesArray */
/** @typedef {(value: Scalar) => SeriesArray[number]} SeriesConversion */
/** @typedef {(column: import("../../data/columnar/block.js").Column, selection: Uint32Array | undefined, count: number, offset: number, target: SeriesArray, convert: SeriesConversion) => void} DenseSeriesWriter */

// Keep independent JIT feedback per accessor across data replacements.
// A null entry defers compilation of a medium series until its next fill.
/** @type {WeakMap<Accessor, DenseSeriesWriter | null>} */
const denseWriters = new WeakMap();
let nextDenseWriterId = 0;

const emptyDatum = Object.freeze({});

/** @type {WeakMap<Accessor, ((block: Block) => ReadValue) | null>} */
const columnExpressions = new WeakMap();

/** @param {import("../../view/unitView.js").default} view @param {import("../../spec/parameter.js").ExprRef} source */
function bindEncodingExpression(view, source) {
    const location = view.paramRuntime.getSpecLocation(source, ["expr"]);
    const expression = compileColumnExpression(source.expr, (text) => {
        const helpers = {};
        const compiled = compileExpression(text, helpers, {
            resolveScaleResolution: (
                /** @type {import("../../spec/channel.js").ChannelWithScale} */ channel
            ) => view.getScaleResolution(channel),
            specLocation: location,
            diagnosticSource: source.expr,
        });
        return {
            globals: compiled.globals,
            createEvaluator: (values) =>
                compiled.createEvaluator({ ...helpers, ...values }),
        };
    });
    if (!expression.readsDatum) return null;

    // The authored encoder already subscribes to these parameters and scales.
    const refs = expression.parameters.map((name) => {
        const ref = view.paramRuntime.getParamRef(name);
        if (!ref)
            throw new Error(
                `Unknown variable "${name}" in expression: ${source.expr}`
            );
        return /** @type {const} */ ([name, ref]);
    });
    return (/** @type {Block} */ block) =>
        /** @type {ReadValue} */ (
            expression.bind(
                block,
                Object.fromEntries(
                    refs.map(([name, ref]) => [name, ref.get()])
                ),
                undefined,
                location
            )
        );
}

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

/** Published blocks in packed instance order, including each logical selection. */
export class ColumnarMarkData {
    /** @param {readonly Block[]} blocks Nonempty blocks in draw order. @param {number} length @param {import("../../view/unitView.js").default} view */
    constructor(blocks, length, view) {
        this.blocks = blocks;
        this.length = length;
        this.view = view;
    }

    /** @param {Accessor} accessor */
    readFirst(accessor) {
        const block = this.blocks[0];
        return this.#bindAccessor(block, accessor)(physicalIndex(block, 0));
    }

    /** @param {Block} block @param {Accessor} accessor @returns {ReadValue} */
    #bindAccessor(block, accessor) {
        const def = accessor.channelDef;
        const source = isExprDef(def)
            ? def
            : isValueDef(def)
              ? def.value
              : isDatumDef(def)
                ? def.datum
                : undefined;
        if (isExprRef(source)) {
            let bind = columnExpressions.get(accessor);
            if (bind === undefined) {
                bind = bindEncodingExpression(this.view, source);
                columnExpressions.set(accessor, bind);
            }
            if (bind) return bind(block);
        }
        if (accessor.constant) return () => accessor(emptyDatum);
        return bindColumnarAccessor(block, accessor, bindRecord(block));
    }

    /** @param {Accessor} accessor @param {(value: Scalar, index: number) => void} visit */
    visitValues(accessor, visit) {
        let offset = 0;
        for (const block of this.blocks) {
            const read = this.#bindAccessor(block, accessor);
            for (let i = 0, count = rowCount(block); i < count; i++) {
                visit(read(physicalIndex(block, i)), offset++);
            }
        }
    }

    /**
     * @template {SeriesArray} T
     * @param {Accessor} accessor
     * @param {T} target
     * @param {(value: Scalar) => T[number]} convert
     * @param {{indexer?: import("../dictionaryIds.js").CategoryIndexer, copyUint32?: boolean, copyFinite?: boolean}} [options]
     *   Copy only values the converter preserves (u32 or finite numbers and NaN).
     * @returns {T}
     */
    writeSeries(
        accessor,
        target,
        convert,
        { indexer, copyUint32, copyFinite } = {}
    ) {
        const binding = accessor.fieldBinding;
        let writeDense = denseWriters.get(accessor);
        // Probing for a direct copy must not trigger compilation for small series.
        const useWriter = this.length > 10_000 || writeDense !== undefined;
        if (binding && !useWriter && this.length > 400) {
            denseWriters.set(accessor, null);
        }
        const path =
            binding && (copyUint32 || useWriter) && fieldPath(binding.field);
        const normalize = binding?.normalize;
        const convertDense =
            copyFinite && normalize === finiteNumber
                ? finiteNumber
                : normalize
                  ? (/** @type {Scalar} */ value) => convert(normalize(value))
                  : convert;
        let offset = 0;
        for (const block of this.blocks) {
            const count = rowCount(block);
            const selection = block.selection;
            const readId = bindDictionaryIds(block, accessor, indexer);
            const column =
                !readId &&
                path &&
                path.length === 1 &&
                getDenseFlatColumn(block, path[0]);
            if (
                copyUint32 &&
                !normalize &&
                target instanceof Uint32Array &&
                column instanceof Uint32Array
            ) {
                if (selection) {
                    for (let i = 0; i < count; i++)
                        target[offset + i] = column[selection[i]];
                } else {
                    target.set(column, offset);
                }
            } else if (copyUint32 && !normalize && column) {
                for (let i = 0; i < count; i++) {
                    const value = /** @type {Scalar} */ (
                        column[selection ? selection[i] : i]
                    );
                    target[offset + i] =
                        typeof value === "number" && value === value >>> 0
                            ? value
                            : convert(value);
                }
            } else if (column && useWriter) {
                if (!writeDense) {
                    writeDense = createDenseSeriesWriter();
                    denseWriters.set(accessor, writeDense);
                }
                writeDense(
                    column,
                    selection,
                    count,
                    offset,
                    target,
                    convertDense
                );
            } else {
                const read = readId ?? this.#bindAccessor(block, accessor);
                for (let i = 0; i < count; i++) {
                    const row = selection ? selection[i] : i;
                    target[offset + i] = readId
                        ? readId(row)
                        : convert(read(row));
                }
            }
            offset += count;
        }
        return target;
    }
}

/** @type {WeakMap<import("../../marks/mark.js").default, PackedMarkData>} */
const PACKED_DATA_CACHE = new WeakMap();

/**
 * Packs a collector once in either its native batch order or the complete
 * placement topology order. Active occurrences never define packed topology.
 *
 * @param {import("../../marks/mark.js").default} mark
 * @param {import("../../view/layout/placementSource.js").default} [placementSource]
 * @returns {PackedMarkData}
 */
export function getPackedMarkData(mark, placementSource) {
    const readout = mark.unitView.getDataReadout();
    if (!(readout instanceof ColumnarReadout)) {
        throw new Error(
            `Cannot render a mark without a columnar readout. View: ${mark.unitView.getPathString()}`
        );
    }

    const topology = placementSource?.getSnapshot().topology;
    const xEncoder = mark.encoders?.x;
    const x2Encoder = mark.encoders?.x2;
    const xScaleResolution = getMarkXIndexScaleResolution(mark);
    const xIndexDomain = xScaleResolution?.zoomExtent;
    const cached = PACKED_DATA_CACHE.get(mark);
    if (
        cached?.readout === readout &&
        cached.revision === readout.dataRevision &&
        cached.topology === topology &&
        cached.xEncoder === xEncoder &&
        cached.x2Encoder === x2Encoder &&
        cached.xScaleResolution === xScaleResolution &&
        cached.xIndexDomainStart === xIndexDomain?.[0] &&
        cached.xIndexDomainEnd === xIndexDomain?.[1]
    ) {
        return cached;
    }

    /** @type {InternMap<FacetKey, readonly Block[]>} */
    const facets = new InternMap(
        readout.isPublicationReady()
            ? readout.snapshot.facets.map(({ key, blocks }) => [
                  key ?? undefined,
                  blocks,
              ])
            : [],
        facetKey
    );
    const indexSpec = createMarkXIndexSpec(mark);
    // A position expression can change on a config-only revision.
    const xIndexSpec =
        indexSpec?.xAccessor.fieldBinding &&
        (!indexSpec.x2Accessor || indexSpec.x2Accessor.fieldBinding)
            ? indexSpec
            : undefined;

    const unFaceted = facets.get(undefined)?.some((block) => rowCount(block));
    const placementTopology = unFaceted ? undefined : topology;
    const keys = unFaceted
        ? [undefined]
        : (placementTopology?.facetIds ?? facets.keys());
    /** @type {Block[]} */
    const orderedBlocks = [];
    /** @type {InternMap<FacetKey, PackedMarkRange>} */
    const ranges = new InternMap(undefined, facetKey);
    /** @type {PackedMarkRange[] | undefined} */
    const placementRanges = placementTopology ? [] : undefined;

    let firstInstance = 0;
    for (const key of keys) {
        const blocks =
            placementTopology && key === undefined
                ? undefined
                : facets.get(key);
        let count = 0;
        for (const block of blocks ?? []) {
            const length = rowCount(block);
            if (length) orderedBlocks.push(block);
            count += length;
        }
        const range = createPackedRange(
            xIndexSpec,
            blocks,
            firstInstance,
            count
        );
        if (blocks) ranges.set(key, range);
        placementRanges?.push(range);
        firstInstance += count;
    }
    const data = new ColumnarMarkData(
        orderedBlocks,
        firstInstance,
        mark.unitView
    );

    const packed = {
        readout,
        revision: readout.dataRevision,
        topology,
        xEncoder,
        x2Encoder,
        xScaleResolution,
        xIndexDomainStart: xIndexDomain?.[0],
        xIndexDomainEnd: xIndexDomain?.[1],
        xIndexSpec,
        data,
        ranges,
        placementRanges,
    };
    PACKED_DATA_CACHE.set(mark, packed);
    return packed;
}

/** @typedef {import("../xIndex/markXIndex.js").MarkXIndexSpec} MarkXIndexSpec */

/**
 * @param {MarkXIndexSpec | undefined} spec
 * @param {readonly Block[] | undefined} blocks
 * @param {number} firstInstance
 * @param {number} instanceCount
 * @returns {PackedMarkRange}
 */
function createPackedRange(spec, blocks, firstInstance, instanceCount) {
    /** @type {PackedMarkRange} */
    const range = { firstInstance, instanceCount };
    if (!spec || !instanceCount) return range;

    countPerformance("webgpuXIndexBuilds");
    const xIndex = buildColumnarXIndex(
        spec,
        blocks,
        firstInstance,
        instanceCount
    );
    if (!xIndex) {
        countPerformance("webgpuXIndexRejectedBuilds");
        return range;
    }
    range.xIndex = xIndex;
    return range;
}

/**
 * @param {MarkXIndexSpec} spec
 * @param {readonly Block[]} blocks
 * @param {number} offset
 * @param {number} count
 */
function buildColumnarXIndex(spec, blocks, offset, count) {
    const x = spec.xAccessor.fieldBinding;
    const x2 = spec.x2Accessor?.fieldBinding;
    if (
        blocks.length === 1 &&
        (!x2 || (x.field === x2.field && x.normalize === x2.normalize))
    ) {
        const scale = spec.scaleResolution.getScale();
        // Values outside the query can be mapped into view by a clamped scale.
        if (!("clamp" in scale && scale.clamp())) {
            return buildSortedPointXIndex(
                blocks[0],
                spec.xAccessor,
                offset,
                count
            );
        }
    }

    /** @type {(row: number) => Scalar} */
    let readX;
    /** @type {(row: number) => Scalar} */
    let readX2;
    const indexer = createMarkXIndexer(
        count,
        spec.indexDomain,
        (/** @type {number} */ row) => /** @type {number} */ (readX(row)),
        spec.x2Accessor && ((row) => /** @type {number} */ (readX2(row)))
    );
    if (x2 && x.field !== x2.field && !x.normalize && !x2.normalize) {
        const span = singleBinSpan(blocks, x.field, x2.field, indexer.sameBin);
        if (span) {
            readX = () => span[0];
            readX2 = () => span[1];
            indexer(0, offset, offset + count);
            return indexer.getIndex();
        }
    }

    for (const block of blocks) {
        const length = rowCount(block);
        if (!length) continue;
        const record = bindRecord(block);
        readX = bindColumnarAccessor(block, spec.xAccessor, record);
        readX2 =
            spec.x2Accessor &&
            bindColumnarAccessor(block, spec.x2Accessor, record);
        for (let i = 0; i < length; i++, offset++) {
            indexer(physicalIndex(block, i), offset, offset + 1);
        }
    }
    return indexer.getIndex();
}

/**
 * A whole lazy window can fit in one bin of a genome-wide index.
 * @param {readonly Block[]} blocks
 * @param {string} startField
 * @param {string} endField
 * @param {(a: number, b: number) => boolean} sameBin
 */
function singleBinSpan(blocks, startField, endField, sameBin) {
    const x = fieldPath(startField);
    const x2 = fieldPath(endField);
    if (x.length !== 1 || x2.length !== 1) return;

    let first = -1;
    let previous = -1;
    let maxEnd = 0;
    for (const block of blocks) {
        const count = rowCount(block);
        if (!count) continue;
        const starts = getDenseFlatColumn(block, x[0]);
        const ends = getDenseFlatColumn(block, x2[0]);
        if (!(starts instanceof Uint32Array && ends instanceof Uint32Array))
            return;

        const selection = block.selection;
        if (first < 0) first = starts[physicalIndex(block, 0)];
        if (!sameBin(first, starts[physicalIndex(block, count - 1)])) return;
        for (let i = 0; i < count; i++) {
            const row = selection ? selection[i] : i;
            const start = starts[row];
            const end = ends[row];
            if (start < previous || end < start) return;
            previous = start;
            maxEnd = Math.max(maxEnd, end);
        }
    }
    if (sameBin(first, maxEnd)) return [first, maxEnd];
}

/**
 * Search the published selection in draw order without building a bin table.
 * @param {Block} block
 * @param {Accessor} accessor
 * @param {number} offset
 * @param {number} count
 * @returns {import("../../utils/binnedIndex.js").Lookup | undefined}
 */
function buildSortedPointXIndex(block, accessor, offset, count) {
    const read = bindColumnarAccessor(block, accessor, bindRecord(block));
    const { selection } = block;
    const valueAt = selection
        ? (/** @type {number} */ i) => read(selection[i])
        : read;
    let previous = -Infinity;
    for (let i = 0; i < count; i++) {
        const value = /** @type {number} */ (valueAt(i));
        if (!Number.isFinite(value) || value < previous) return undefined;
        previous = value;
    }

    /** @param {number} value @param {number} low */
    function lowerBound(value, low) {
        let high = count;
        while (low < high) {
            const mid = Math.floor((low + high) / 2);
            if (/** @type {number} */ (valueAt(mid)) < value) low = mid + 1;
            else high = mid;
        }
        return low;
    }

    return (start, end, out = [0, 0]) => {
        const first = lowerBound(start, 0);
        out[0] = offset + first;
        out[1] = offset + lowerBound(end, first);
        return out;
    };
}

/**
 * Resolves an occurrence range when packed data changes.
 * @param {import("../../types/rendering.js").RenderingOptions} options
 * @param {PackedMarkData} packed
 */
export function getPackedMarkRange(options, packed) {
    const index = options.placement?.index;
    const placement =
        index === undefined ? undefined : packed.placementRanges?.[index];
    if (placement) return placement;
    const unFaceted = packed.ranges.get(undefined);
    return unFaceted?.instanceCount
        ? unFaceted
        : (packed.ranges.get(options.facetId) ?? {
              firstInstance: 0,
              instanceCount: 0,
          });
}

/**
 * @typedef {object} PackedMarkData
 * @property {import("../../data/dataReadout.js").DataReadout} readout
 * @property {number} revision
 * @property {object | undefined} topology
 * @property {import("../../types/encoder.js").Encoder | undefined} xEncoder
 * @property {import("../../types/encoder.js").Encoder | undefined} x2Encoder
 * @property {import("../../scales/scaleResolution.js").default | undefined} xScaleResolution
 * @property {number | undefined} xIndexDomainStart
 * @property {number | undefined} xIndexDomainEnd
 * @property {import("../xIndex/markXIndex.js").MarkXIndexSpec | undefined} xIndexSpec
 * @property {ColumnarMarkData} data
 * @property {InternMap<FacetKey, PackedMarkRange>} ranges
 * @property {PackedMarkRange[] | undefined} placementRanges
 */

/**
 * @typedef {object} PackedMarkRange
 * @property {number} firstInstance
 * @property {number} instanceCount
 * @property {import("../../utils/binnedIndex.js").Lookup} [xIndex]
 */

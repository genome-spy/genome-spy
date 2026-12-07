import { InternMap } from "internmap";
import ColumnarReadout from "../../data/columnarReadout.js";
import { compileColumnExpression } from "../../data/columnar/expressions/compile.js";
import { compileExpression } from "../../paramRuntime/expressionCompiler.js";
import { isDatumDef, isExprDef, isValueDef } from "../../encoder/encoder.js";
import { finiteNumber } from "../../encoder/accessor.js";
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
/** @typedef {Float32Array | Float64Array | Uint32Array} SeriesArray */
/** @typedef {(value: Scalar) => number} SeriesConversion */
/** @typedef {(column: import("../../data/columnar/block.js").Column, selection: Uint32Array | undefined, count: number, offset: number, target: SeriesArray, convert: SeriesConversion) => void} DenseSeriesWriter */

let nextDenseWriterId = 0;

export const POINT_SERIES_SHARING_MIN_COUNT = 10_001;

/** @typedef {import("@genome-spy/webgpu-renderer").Float32SeriesSource} Float32SeriesSource */
/** @typedef {import("../../data/columnar/block.js").Column} Column */
/** @type {WeakMap<Column, { natural?: Float32SeriesSource, selected: WeakMap<Uint32Array, Float32SeriesSource> }>} */
const coordinateSources = new WeakMap();
/** @type {WeakMap<Float32SeriesSource, WeakRef<Float32Array>>} */
const preparedCoordinates = new WeakMap();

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
            "column",
            "selection",
            "count",
            "offset",
            "target",
            "convert",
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

    /**
     * Bind one immutable quantitative column in packed row order.
     * @param {Accessor} accessor
     * @returns {Float32SeriesSource | undefined}
     */
    coordinateSource(accessor) {
        const binding = accessor.fieldBinding;
        if (binding?.normalize !== finiteNumber || this.blocks.length !== 1)
            return;
        const path = fieldPath(binding.field);
        const block = this.blocks[0];
        const column = path.length === 1 && getDenseFlatColumn(block, path[0]);
        if (!column) return;

        const { selection } = block;
        let entry = coordinateSources.get(column);
        if (!entry) {
            entry = { selected: new WeakMap() };
            coordinateSources.set(column, entry);
        }
        let source = selection ? entry.selected.get(selection) : entry.natural;
        if (!source) {
            source = {
                count: rowCount(block),
                writeTo(target) {
                    if (selection) {
                        for (let i = 0; i < target.length; i++) {
                            target[i] = finiteNumber(column[selection[i]]);
                        }
                    } else {
                        for (let i = 0; i < target.length; i++) {
                            target[i] = finiteNumber(column[i]);
                        }
                    }
                    return undefined;
                },
            };
            if (selection) entry.selected.set(selection, source);
            else entry.natural = source;
        }
        return source;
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

    /** @template {SeriesArray} T @param {Accessor} accessor @param {T} target @param {SeriesConversion} convert @param {import("../dictionaryIds.js").CategoryIndexer} [indexer] @returns {T} */
    writeSeries(accessor, target, convert, indexer) {
        const binding = accessor.fieldBinding;
        const path =
            this.length > 10_000 && binding && fieldPath(binding.field);
        const normalize = binding?.normalize;
        const convertDense = normalize
            ? (/** @type {Scalar} */ value) => convert(normalize(value))
            : convert;
        /** @type {DenseSeriesWriter | undefined} */
        let writeDense;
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
            if (column) {
                writeDense ??= createDenseSeriesWriter();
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
                if (!selection) {
                    for (let i = 0; i < count; i++)
                        target[offset + i] = readId
                            ? readId(i)
                            : convert(read(i));
                } else if (readId) {
                    for (let i = 0; i < count; i++)
                        target[offset + i] = readId(selection[i]);
                } else {
                    for (let i = 0; i < count; i++)
                        target[offset + i] = convert(read(selection[i]));
                }
            }
            offset += count;
        }
        return target;
    }
}

/** @param {Float32SeriesSource} source */
export function prepareCoordinate(source) {
    let array = preparedCoordinates.get(source)?.deref();
    if (!array) {
        array = new Float32Array(source.count);
        source.writeTo(array);
        preparedCoordinates.set(source, new WeakRef(array));
    }
    return array;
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
        JSON.stringify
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
    const ranges = new InternMap(undefined, JSON.stringify);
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

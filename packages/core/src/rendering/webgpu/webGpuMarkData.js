import ColumnarReadout from "../../data/columnarReadout.js";
import { compileColumnExpression } from "../../data/columnar/expressions/compile.js";
import { compileExpression } from "../../paramRuntime/expressionCompiler.js";
import { isDatumDef, isExprDef, isValueDef } from "../../encoder/encoder.js";
import { isExprRef } from "../../paramRuntime/paramUtils.js";
import { fieldPath, getDenseFlatColumn } from "../../data/columnar/fields.js";
import {
    bindColumnarAccessor,
    bindRecord,
} from "../../data/columnar/accessors.js";
import { physicalIndex, rowCount } from "../../data/columnar/block.js";
import { getMarkFacet } from "../immediate/markData.js";
import { getFacetRowArray } from "../facetRows.js";
import { countPerformance } from "../../debug/performanceProfiler.js";
import {
    buildMarkXIndex,
    createMarkXIndexer,
    createMarkXIndexSpec,
    getMarkXIndexScaleResolution,
} from "../xIndex/markXIndex.js";

/** @typedef {import("../../data/columnar/block.js").Block} Block */
/** @typedef {import("../../data/dataReadout.js").Datum} Datum */
/** @typedef {import("../../data/dataReadout.js").FacetRows} FacetRows */
/** @typedef {import("../../types/encoder.js").Accessor} Accessor */
/** @typedef {import("../../spec/channel.js").Scalar} Scalar */
/** @typedef {import("../../data/columnar/accessors.js").ReadValue} ReadValue */
/** @typedef {Datum[] | ColumnarMarkData} MarkData */
/** @typedef {Float32Array | Float64Array | Uint32Array} SeriesArray */
/** @typedef {(value: Scalar) => number} SeriesConversion */
/** @typedef {(column: import("../../data/columnar/block.js").Column, selection: Uint32Array | undefined, count: number, offset: number, target: SeriesArray, convert: SeriesConversion) => void} DenseSeriesWriter */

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

    /** @param {Accessor} accessor @param {SeriesArray} target @param {SeriesConversion} convert */
    writeSeries(accessor, target, convert) {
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
            const column =
                path && path.length === 1 && getDenseFlatColumn(block, path[0]);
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
                const read = this.#bindAccessor(block, accessor);
                if (selection) {
                    for (let i = 0; i < count; i++)
                        target[offset + i] = convert(read(selection[i]));
                } else {
                    for (let i = 0; i < count; i++)
                        target[offset + i] = convert(read(i));
                }
            }
            offset += count;
        }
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
    if (!readout) {
        throw new Error(
            `Cannot render an uninitialized mark. View: ${mark.unitView.getPathString()}`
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

    const columnar =
        readout instanceof ColumnarReadout && readout.isPublicationReady();
    const blockBatches = columnar
        ? new Map(
              readout.snapshot.facets.map(({ key, blocks }) => [
                  readout.getFacetRows(key?.slice()),
                  blocks,
              ])
          )
        : undefined;
    const indexSpec = createMarkXIndexSpec(mark);
    // A position expression can change on a config-only revision. The packed
    // column index can be reused only when its inputs are stable fields.
    const xIndexSpec =
        columnar &&
        (!indexSpec?.xAccessor.fieldBinding ||
            (indexSpec.x2Accessor && !indexSpec.x2Accessor.fieldBinding))
            ? undefined
            : indexSpec;

    const unFaceted = readout.getFacetRows(undefined);
    const batches = unFaceted?.length
        ? [unFaceted]
        : topology
          ? topology.facetIds.map((facetId) =>
                facetId ? readout.getFacetRows(facetId) : undefined
            )
          : Array.from(readout.getFacetBatches(), ([, rows]) => rows);
    const length = batches.reduce(
        (total, batch) => total + (batch?.length ?? 0),
        0
    );
    const rows = columnar
        ? undefined
        : unFaceted?.length
          ? getFacetRowArray(unFaceted)
          : new Array(length);
    /** @type {Block[]} */
    const orderedBlocks = [];
    /** @type {Map<FacetRows, PackedMarkRange>} */
    const ranges = new Map();
    /** @type {PackedMarkRange[] | undefined} */
    const placementRanges = topology && !unFaceted?.length ? [] : undefined;

    let firstInstance = 0;
    for (const batch of batches) {
        const count = batch?.length ?? 0;
        const blocks = blockBatches?.get(batch);
        if (blocks) {
            for (const block of blocks) {
                if (rowCount(block)) orderedBlocks.push(block);
            }
        } else if (rows && batch && batch !== unFaceted) {
            let i = firstInstance;
            for (const datum of batch) rows[i++] = datum;
        }
        const range = createPackedRange(
            xIndexSpec,
            rows,
            blocks,
            firstInstance,
            count
        );
        if (batch) ranges.set(batch, range);
        placementRanges?.push(range);
        firstInstance += count;
    }
    const data =
        rows ?? new ColumnarMarkData(orderedBlocks, length, mark.unitView);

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
 * @param {Datum[] | undefined} rows
 * @param {readonly Block[] | undefined} blocks
 * @param {number} firstInstance
 * @param {number} instanceCount
 * @returns {PackedMarkRange}
 */
function createPackedRange(spec, rows, blocks, firstInstance, instanceCount) {
    /** @type {PackedMarkRange} */
    const range = { firstInstance, instanceCount };
    if (!spec || !instanceCount) return range;

    countPerformance("webgpuXIndexBuilds");
    const xIndex = blocks
        ? buildColumnarXIndex(spec, blocks, firstInstance, instanceCount)
        : buildMarkXIndex(
              spec,
              rows,
              firstInstance,
              firstInstance + instanceCount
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
 * Resolves an occurrence range when packed data changes.
 *
 * @param {import("../../marks/mark.js").default} mark
 * @param {import("../../types/rendering.js").RenderingOptions} options
 * @param {PackedMarkData} packed
 */
export function getPackedMarkRange(mark, options, packed) {
    const placementIndex = options.placement?.index;
    const placementRange =
        placementIndex === undefined
            ? undefined
            : packed.placementRanges?.[placementIndex];
    if (placementRange) return placementRange;

    const facet = getMarkFacet(mark, options);
    return (
        (facet && packed.ranges.get(facet)) ?? {
            firstInstance: 0,
            instanceCount: 0,
        }
    );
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
 * @property {MarkData} data
 * @property {Map<FacetRows, PackedMarkRange>} ranges
 * @property {PackedMarkRange[] | undefined} placementRanges
 */

/**
 * @typedef {object} PackedMarkRange
 * @property {number} firstInstance
 * @property {number} instanceCount
 * @property {import("../../utils/binnedIndex.js").Lookup} [xIndex]
 */

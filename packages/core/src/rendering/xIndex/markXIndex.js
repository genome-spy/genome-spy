import { isMarkClamped } from "../../marks/markUtils.js";
import { isContinuous } from "vega-scale";
import { getEncoderDataAccessor } from "../../encoder/encoder.js";
import {
    createRowIndexer,
    preparedIndexes,
} from "../../data/columnarXIndex.js";
import { finiteNumber } from "../../encoder/accessor.js";
import { createBinnedLookup } from "../../utils/binnedIndex.js";
import forEachInBatch from "../../utils/forEachInBatch.js";

/**
 * Builds an index over a stable data interval. Native indices correspond
 * one-to-one with positions in the data array.
 *
 * @param {MarkXIndexSpec} spec
 * @param {object[]} data
 * @param {number} [start]
 * @param {number} [end]
 */
export function buildMarkXIndex(spec, data, start = 0, end = data.length) {
    if (start === end) {
        return undefined;
    }
    const indexer = createRowIndexer(
        end - start,
        spec.indexDomain,
        spec.xAccessor,
        spec.x2Accessor
    );
    forEachInBatch(data, (datum, i) => indexer(datum, i, i + 1), start, end);
    return indexer.getIndex();
}

/**
 * The binner already rejects non-numbers and non-finite values. Only
 * identity and finiteNumber have equivalent behavior on raw fields.
 * @param {MarkXIndexSpec} spec
 * @returns {import("../../data/columnarXIndex.js").IndexRequest | undefined}
 */
export function rangeIndexRequest(spec) {
    const x = spec.xAccessor.fieldBinding;
    const x2 = spec.x2Accessor?.fieldBinding;
    if (
        !x ||
        !x2 ||
        x.field === x2.field ||
        (x.normalize && x.normalize !== finiteNumber) ||
        (x2.normalize && x2.normalize !== finiteNumber)
    )
        return;
    return { x: x.field, x2: x2.field, domain: spec.indexDomain };
}

/**
 * @param {MarkXIndexSpec} spec
 * @param {import("../../data/columnarXIndex.js").Batch} batch
 * @param {number} [offset]
 */
export function preparedMarkXIndex(spec, batch, offset) {
    const index = preparedIndexes.get(batch);
    if (!index) return;
    const request = rangeIndexRequest(spec);
    if (
        request &&
        index.x === request.x &&
        index.x2 === request.x2 &&
        index.domain[0] === request.domain[0] &&
        index.domain[1] === request.domain[1]
    )
        return createBinnedLookup(index.bins, offset);
}

/**
 * Checks cheap encoder and geometry prerequisites without reading the live
 * extent. Cache owners must still observe invalid extents becoming valid.
 *
 * @param {import("../../marks/mark.js").default} mark
 * @returns {import("../../scales/scaleResolution.js").default | undefined}
 */
export function getMarkXIndexScaleResolution(mark) {
    const xEncoder = mark.encoders?.x;
    const x2Encoder = mark.encoders?.x2;
    if (
        !xEncoder?.channelDef ||
        !("buildIndex" in xEncoder.channelDef) ||
        !xEncoder.channelDef.buildIndex ||
        !xEncoder.scale ||
        (!isContinuous(xEncoder.scale.type) &&
            !["index", "locus"].includes(xEncoder.scale.type)) ||
        xEncoder.branches.length !== 1 ||
        (x2Encoder &&
            (x2Encoder.scale !== xEncoder.scale ||
                x2Encoder.branches.length !== 1))
    ) {
        return undefined;
    }
    const markType = mark.getType();
    // Clipping spans can hide geometry; clamping anchors can reveal offscreen rows.
    if (
        markType !== "rect" &&
        markType !== "rule" &&
        markType !== "tick" &&
        isMarkClamped(mark, "x")
    ) {
        return undefined;
    }
    if (markType === "link") {
        const shape = /** @type {import("../../spec/mark.js").LinkProps} */ (
            mark.properties
        ).linkShape;
        // Generic arcs can bow past both x endpoints; expression shapes can change.
        if (
            shape !== "line" &&
            shape !== "diagonal" &&
            shape !== "orthogonal" &&
            shape !== "dome"
        ) {
            return undefined;
        }
    }
    return mark.unitView.getEncodingScaleResolution("x");
}

/**
 * Resolves the immutable data-side contract needed to build an x index.
 * Renderer-native ranges and cache state remain adapter-owned.
 *
 * @param {import("../../marks/mark.js").default} mark
 * @returns {MarkXIndexSpec | undefined}
 */
export function createMarkXIndexSpec(mark) {
    const scaleResolution = getMarkXIndexScaleResolution(mark);
    if (!scaleResolution) {
        return undefined;
    }
    const xEncoder = mark.encoders.x;
    const x2Encoder = mark.encoders.x2;

    const xAccessor = getEncoderDataAccessor(xEncoder)?.asNumberAccessor();
    if (!xAccessor) {
        return undefined;
    }

    let x2Accessor;
    if (x2Encoder) {
        x2Accessor = getEncoderDataAccessor(x2Encoder)?.asNumberAccessor();
        if (!x2Accessor) {
            return undefined;
        }
    }

    const zoomExtent = scaleResolution.zoomExtent;
    if (
        !zoomExtent ||
        !Number.isFinite(zoomExtent[0]) ||
        !Number.isFinite(zoomExtent[1]) ||
        zoomExtent[1] <= zoomExtent[0]
    ) {
        return undefined;
    }

    return {
        xAccessor,
        x2Accessor,
        scaleResolution,
        indexDomain: /** @type {[number, number]} */ ([
            zoomExtent[0],
            zoomExtent[1],
        ]),
        domainStartOffset: ["index", "locus"].includes(xEncoder.scale.type)
            ? -1
            : 0,
    };
}

/**
 * Resolves the live conservative data-domain query. False instructs the
 * adapter to use its complete native range.
 *
 * @param {MarkXIndexSpec} spec
 * @param {[number, number]} targetDomain
 * @returns {boolean}
 */
export function resolveMarkXIndexQuery(spec, targetDomain) {
    const scale = spec.scaleResolution.getScale();
    const domain = scale.domain();
    if (
        domain.length !== 2 ||
        !Number.isFinite(domain[0]) ||
        !Number.isFinite(domain[1]) ||
        domain[1] <= domain[0]
    ) {
        return false;
    }

    const span = domain[1] - domain[0];
    targetDomain[0] = domain[0] + spec.domainStartOffset - span;
    targetDomain[1] = domain[1] + span;
    return true;
}

/**
 * @typedef {object} MarkXIndexSpec
 * @property {import("../../types/encoder.js").Accessor<number>} xAccessor
 * @property {import("../../types/encoder.js").Accessor<number> | undefined} x2Accessor
 * @property {import("../../scales/scaleResolution.js").default} scaleResolution
 * @property {[number, number]} indexDomain
 * @property {number} domainStartOffset
 */

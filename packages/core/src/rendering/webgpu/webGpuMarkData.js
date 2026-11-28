import { getMarkFacet } from "../immediate/markData.js";
import { getFacetRowArray } from "../facetRows.js";
import { countPerformance } from "../../debug/performanceProfiler.js";
import {
    buildMarkXIndex,
    createMarkXIndexSpec,
    getMarkXIndexScaleResolution,
} from "../xIndex/markXIndex.js";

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

    const unFaceted = readout.getFacetRows(undefined);
    const xIndexSpec = createMarkXIndexSpec(mark);
    /** @type {Map<import("../../data/dataReadout.js").FacetRows, PackedMarkRange>} */
    const ranges = new Map();
    /** @type {PackedMarkRange[] | undefined} */
    let placementRanges;
    /** @type {object[]} */
    let data;

    if (unFaceted?.length) {
        data = getFacetRowArray(unFaceted);
        ranges.set(
            unFaceted,
            createPackedRange(xIndexSpec, data, 0, data.length)
        );
    } else {
        const batches = topology
            ? topology.facetIds.map((facetId) =>
                  facetId ? readout.getFacetRows(facetId) : undefined
              )
            : Array.from(readout.getFacetBatches(), ([, rows]) => rows);
        data = new Array(
            batches.reduce((total, batch) => total + (batch?.length ?? 0), 0)
        );
        if (topology) {
            placementRanges = [];
        }
        let dataIndex = 0;
        for (
            let placementIndex = 0;
            placementIndex < batches.length;
            placementIndex++
        ) {
            const batch = batches[placementIndex];
            const firstInstance = dataIndex;
            if (batch) {
                for (const datum of batch) {
                    data[dataIndex++] = datum;
                }
            }
            const range = createPackedRange(
                xIndexSpec,
                data,
                firstInstance,
                dataIndex
            );
            if (batch) ranges.set(batch, range);
            placementRanges?.push(range);
        }
    }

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

/**
 * @param {import("../xIndex/markXIndex.js").MarkXIndexSpec | undefined} spec
 * @param {object[]} data
 * @param {number} firstInstance
 * @param {number} endInstance
 * @returns {PackedMarkRange}
 */
function createPackedRange(spec, data, firstInstance, endInstance) {
    /** @type {PackedMarkRange} */
    const range = {
        firstInstance,
        instanceCount: endInstance - firstInstance,
    };
    if (!spec || !range.instanceCount) {
        return range;
    }

    countPerformance("webgpuXIndexBuilds");
    const xIndex = buildMarkXIndex(spec, data, firstInstance, endInstance);
    if (!xIndex) {
        countPerformance("webgpuXIndexRejectedBuilds");
        return range;
    }
    range.xIndex = xIndex;
    return range;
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
 * @property {object[]} data
 * @property {Map<import("../../data/dataReadout.js").FacetRows, PackedMarkRange>} ranges
 * @property {PackedMarkRange[] | undefined} placementRanges
 */

/**
 * @typedef {object} PackedMarkRange
 * @property {number} firstInstance
 * @property {number} instanceCount
 * @property {import("../../utils/binnedIndex.js").Lookup} [xIndex]
 */

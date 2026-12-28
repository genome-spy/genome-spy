import { getMarkReadout } from "../markReadout.js";
import { buildColumnarBins } from "../../data/columnarXIndex.js";
import { createBinnedLookup } from "../../utils/binnedIndex.js";
import { getFacetRowArray } from "../facetRows.js";
import { countPerformance } from "../../debug/performanceProfiler.js";
import {
    buildMarkXIndex,
    createMarkXIndexSpec,
    getMarkXIndexScaleResolution,
    resolveMarkXIndexQuery,
    preparedMarkXIndex,
} from "../xIndex/markXIndex.js";

/** @typedef {import("../../data/dataReadout.js").FacetRows} FacetRows */

/**
 * Owns source-row x indexes shared by live Canvas rendering and picking.
 */
export default class CanvasXIndexManager {
    /** @type {WeakMap<import("../../marks/mark.js").default, MarkCacheEntry>} */
    #marks = new WeakMap();

    /** @type {[number, number]} */
    #queryDomain = [0, 0];

    /** @type {MarkCacheEntry | undefined} */
    #preparedEntry;

    /**
     * Prepares eligibility and the live query envelope once for a mark replay.
     *
     * @param {import("../../marks/mark.js").default} mark
     * @returns {boolean}
     */
    prepare(mark) {
        this.#preparedEntry = undefined;
        const readout = getMarkReadout(mark);
        const xScaleResolution = getMarkXIndexScaleResolution(mark);
        const xIndexDomain = xScaleResolution?.zoomExtent;
        let markEntry = this.#marks.get(mark);
        if (
            !markEntry ||
            markEntry.readout !== readout ||
            markEntry.dataRevision !== readout.dataRevision ||
            markEntry.xEncoder !== mark.encoders.x ||
            markEntry.x2Encoder !== mark.encoders.x2 ||
            markEntry.xScaleResolution !== xScaleResolution ||
            markEntry.xIndexDomainStart !== xIndexDomain?.[0] ||
            markEntry.xIndexDomainEnd !== xIndexDomain?.[1]
        ) {
            const spec = createMarkXIndexSpec(mark);
            markEntry = {
                readout,
                dataRevision: readout.dataRevision,
                xEncoder: mark.encoders.x,
                x2Encoder: mark.encoders.x2,
                xScaleResolution,
                xIndexDomainStart: xIndexDomain?.[0],
                xIndexDomainEnd: xIndexDomain?.[1],
                spec,
                batches: new WeakMap(),
            };
            this.#marks.set(mark, markEntry);
        }

        const spec = markEntry.spec;
        if (!spec) {
            return this.#fallback();
        }
        if (!resolveMarkXIndexQuery(spec, this.#queryDomain)) {
            return this.#fallback();
        }

        this.#preparedEntry = markEntry;
        return true;
    }

    /**
     * Writes the candidate source-row range for the prepared mark.
     *
     * @param {FacetRows} data
     * @param {[number, number]} target
     * @returns {boolean}
     */
    query(data, target) {
        const markEntry = this.#preparedEntry;
        if (!markEntry?.spec) {
            throw new Error("Canvas x-index query was not prepared.");
        }

        countPerformance("canvasXIndexNativeItems", data.length);

        let index = markEntry.batches.get(data);
        if (index === undefined) {
            index =
                data.blocks && preparedMarkXIndex(markEntry.spec, data.blocks);
            if (!index) {
                countPerformance("canvasXIndexBuilds");
                index = buildFacetIndex(markEntry.spec, data) ?? null;
                if (!index) countPerformance("canvasXIndexRejectedBuilds");
            }
            markEntry.batches.set(data, index);
        }
        if (!index) {
            return this.#fallback();
        }

        index(this.#queryDomain[0], this.#queryDomain[1], target);

        countPerformance("canvasXIndexQueries");
        countPerformance("canvasXIndexCandidateItems", target[1] - target[0]);
        if (target[0] === target[1]) {
            countPerformance("canvasXIndexEmptyRanges");
        }
        return true;
    }

    #fallback() {
        countPerformance("canvasXIndexFallbackQueries");
        return false;
    }
}

/**
 * @typedef {object} MarkCacheEntry
 * @property {import("../../data/dataReadout.js").DataReadout} readout
 * @property {number} dataRevision
 * @property {import("../../types/encoder.js").Encoder | undefined} xEncoder
 * @property {import("../../types/encoder.js").Encoder | undefined} x2Encoder
 * @property {import("../../scales/scaleResolution.js").default | undefined} xScaleResolution
 * @property {number | undefined} xIndexDomainStart
 * @property {number | undefined} xIndexDomainEnd
 * @property {import("../xIndex/markXIndex.js").MarkXIndexSpec | undefined} spec
 * @property {WeakMap<FacetRows, import("../../utils/binnedIndex.js").Lookup | null>} batches
 */

/**
 * @param {import("../xIndex/markXIndex.js").MarkXIndexSpec} spec
 * @param {FacetRows} facet
 */
function buildFacetIndex(spec, facet) {
    const x = spec.xAccessor.fieldBinding;
    const x2 = spec.x2Accessor?.fieldBinding;
    if (facet.blocks && x && (!spec.x2Accessor || x2)) {
        return createBinnedLookup(
            buildColumnarBins(
                facet.blocks,
                facet.length,
                spec.indexDomain,
                x,
                x2
            )
        );
    }
    return buildMarkXIndex(spec, getFacetRowArray(facet));
}

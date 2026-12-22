import {
    getMarkFacet,
    getMarkOccurrenceCoords,
} from "../immediate/markData.js";
import { getColumnRows } from "./canvasColumnRows.js";
import { getFacetRowArray } from "../facetRows.js";

/**
 * Resolve the logical range before reading records. The visitor consumes
 * the occurrence synchronously with bounds relative to the supplied data.
 * @param {import("../../marks/mark.js").default} mark
 * @param {import("../../types/rendering.js").RenderingOptions} options
 * @param {import("../../view/layout/rectangle.js").default} coords
 * @param {import("../immediate/markData.js").SampleFacetCoordsResolver} sampleFacetCoords
 * @param {import("./canvasXIndexManager.js").default | undefined} manager
 * @param {[number, number]} range
 * @param {(coords:import("../../view/layout/rectangle.js").default, data:import("../immediate/markData.js").IndexedData, start:number, end:number)=>void} visitor
 */
export function visitCanvasRows(
    mark,
    options,
    coords,
    sampleFacetCoords,
    manager,
    range,
    visitor
) {
    const occurrence = getMarkOccurrenceCoords(
        mark,
        options,
        coords,
        sampleFacetCoords
    );
    if (!occurrence) return;
    const facet = getMarkFacet(mark, options);
    if (!facet?.length) return;
    const edge = mark.unitView.navigationEdge?.getRange(facet.length);
    if (edge) {
        [range[0], range[1]] = edge;
    } else if (!manager?.prepare(mark) || !manager.query(facet, range)) {
        range[0] = 0;
        range[1] = facet.length;
    }
    if (range[0] === range[1]) return;
    const rows = getColumnRows(mark, facet) ?? getFacetRowArray(facet, range);
    visitor(occurrence, rows, range[0], range[1]);
}

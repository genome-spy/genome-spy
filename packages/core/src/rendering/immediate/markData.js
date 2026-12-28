import { getMarkReadout } from "../markReadout.js";
import Rectangle from "../../view/layout/rectangle.js";
import { getFacetRowArray } from "../facetRows.js";

/** @type {object[]} */
const EMPTY_DATA = [];
const AXES = /** @type {const} */ (["x", "y"]);

/**
 * @typedef {object} IndexedRows
 * @prop {number} length
 * @prop {(start:number,end:number)=>()=>object | undefined} createReader Returns borrowed rows for synchronous use.
 */

/** @typedef {object[] | IndexedRows} IndexedData */

/**
 * @typedef {object} MarkRows
 * @prop {Iterable<object> | IndexedRows} data
 * @prop {number} [start] Start of an indexed candidate range.
 * @prop {number} [end] Exclusive end of an indexed candidate range.
 */

/**
 * Immediate renderers accept streamed rows and indexed candidate ranges.
 * @param {MarkRows} options
 * @returns {() => object | undefined}
 */
export function createMarkRowReader({ data, start, end }) {
    if (Array.isArray(data)) {
        let index = start ?? 0;
        const limit = end ?? data.length;
        return () => (index < limit ? data[index++] : undefined);
    }
    if ("createReader" in data)
        return data.createReader(start ?? 0, end ?? data.length);
    if (start !== undefined || end !== undefined) {
        throw new Error("Mark row ranges require indexed data.");
    }
    const rows = data[Symbol.iterator]();
    return () => rows.next().value;
}

/**
 * Reuses one materialized rectangle while visiting mark occurrences. Rendering
 * contexts own an instance for one synchronous rendering pass.
 */
export class SampleFacetCoordsResolver {
    #coords = Rectangle.create(0, 0, 0, 0);

    /** @type {import("../../view/layout/rectangle.js").Bounds} */
    #values = this.#coords;

    /** @type {Rectangle | undefined} */
    #sourceCoords;

    #sourceY = 0;

    #sourceHeight = 0;

    #location = NaN;

    #size = NaN;

    #pixelToUnit = NaN;

    /**
     * Materializes explicit sample coordinates once for consecutive marks in
     * the same sample occurrence.
     *
     * @param {Rectangle} coords
     * @param {import("../../types/rendering.js").SampleFacetRenderingOptions} facet
     * @returns {Rectangle}
     */
    resolveFacet(coords, facet) {
        this.#resolveSource(coords);
        const location = facet.locSize.location;
        const size = facet.locSize.size;
        if (
            this.#location !== location ||
            this.#size !== size ||
            this.#pixelToUnit !== facet.pixelToUnit
        ) {
            this.#resolveFacet(location, size, facet.pixelToUnit);
            this.#location = location;
            this.#size = size;
            this.#pixelToUnit = facet.pixelToUnit;
        }
        return this.#coords;
    }

    /**
     * @param {Rectangle} coords
     */
    #resolveSource(coords) {
        if (this.#sourceCoords === coords) {
            return;
        }
        this.#values.x = coords.x;
        this.#sourceY = coords.y;
        this.#values.width = coords.width;
        this.#sourceHeight = coords.height;
        this.#sourceCoords = coords;
        this.#location = NaN;
        this.#size = NaN;
        this.#pixelToUnit = NaN;
    }

    /**
     * @param {number} location
     * @param {number} size
     * @param {number} pixelToUnit
     */
    #resolveFacet(location, size, pixelToUnit) {
        this.#values.y =
            this.#sourceY + location * pixelToUnit * this.#sourceHeight;
        this.#values.height = size * pixelToUnit * this.#sourceHeight;
    }
}

/**
 * Selects the collector batch that corresponds to the rendered occurrence.
 *
 * @param {import("../../marks/mark.js").default} mark
 * @param {import("../../types/rendering.js").RenderingOptions} options
 */
export function getMarkFacet(mark, options) {
    const readout = getMarkReadout(mark);
    if (!readout) {
        throw new Error(
            `Cannot render an uninitialized mark. View: ${mark.unitView.getPathString()}`
        );
    }

    const unfaceted = readout.getFacetRows(undefined);
    if (unfaceted?.length) {
        return unfaceted;
    }

    return readout.getFacetRows(options.facetId);
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {import("../../types/rendering.js").RenderingOptions} options
 * @returns {object[]}
 */
export function getMarkData(mark, options) {
    const rows = getMarkFacet(mark, options);
    return rows ? getFacetRowArray(rows) : EMPTY_DATA;
}

/**
 * Visits the data and coordinates for each rendered occurrence of a mark. The
 * visitor must consume the coordinates synchronously and must not retain them.
 *
 * @param {import("../../marks/mark.js").default} mark
 * @param {import("../../types/rendering.js").RenderingOptions} options
 * @param {import("../../view/layout/rectangle.js").default} coords
 * @param {SampleFacetCoordsResolver} sampleFacetCoords
 * @param {(coords: import("../../view/layout/rectangle.js").default, data: object[]) => void} visitor
 */
export function visitMarkOccurrences(
    mark,
    options,
    coords,
    sampleFacetCoords,
    visitor
) {
    const occurrenceCoords = getMarkOccurrenceCoords(
        mark,
        options,
        coords,
        sampleFacetCoords
    );
    if (occurrenceCoords) {
        visitor(occurrenceCoords, getMarkData(mark, options));
    }
}

/**
 * Resolves the occurrence before a consumer reads its rows.
 * @param {import("../../marks/mark.js").default} mark
 * @param {import("../../types/rendering.js").RenderingOptions} options
 * @param {Rectangle} coords
 * @param {SampleFacetCoordsResolver} sampleFacetCoords
 */
export function getMarkOccurrenceCoords(
    mark,
    options,
    coords,
    sampleFacetCoords
) {
    const occurrenceCoords = options.sampleFacetRenderingOptions
        ? sampleFacetCoords.resolveFacet(
              coords,
              options.sampleFacetRenderingOptions
          )
        : coords;
    if (isOccurrenceVisible(mark, occurrenceCoords)) {
        return occurrenceCoords;
    }
}

/** @param {import("../../marks/mark.js").default} mark
 * @param {Rectangle} coords
 */
function isOccurrenceVisible(mark, coords) {
    if (mark.properties.clamp && coords.height <= 0) return false;
    for (const axis of AXES) {
        const scale = mark.encoders[axis]?.scale;
        if (scale && "gapMapping" in scale) {
            const extent = axis === "x" ? coords.width : coords.height;
            if (scale.gapMapping(extent)?.fits === false) return false;
        }
    }
    return true;
}

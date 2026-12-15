import { readRasterDimension } from "../../../data/rasterTile.js";
import RasterMark from "../../../marks/raster.js";
import { intersectsBounds } from "../bounds.js";
import { prepareRangeProjection } from "../markEncoding.js";
import {
    getMarkData,
    createMarkRowReader,
    SampleFacetCoordsResolver,
} from "../markData.js";
import { shallowArrayEquals } from "../../../utils/arrayUtils.js";

/**
 * @param {number} x0
 * @param {number} y0
 * @param {number} dx
 * @param {number} dy
 * @param {number} columns
 * @param {number} rows
 * @param {ReturnType<typeof getRasterTriangle>} [triangle]
 */
export function createRasterCellLookup(
    x0,
    y0,
    dx,
    dy,
    columns,
    rows,
    triangle
) {
    /** @param {number} x @param {number} y */
    return (x, y) => {
        if (triangle) {
            const separation = (y - triangle.baseline) * triangle.direction;
            y = x - separation;
            x += separation;
        }
        const u = (x - x0) / dx;
        const v = (y - y0) / dy;
        return u >= 0 && u < 1 && v >= 0 && v < 1
            ? Math.floor(v * rows) * columns + Math.floor(u * columns)
            : -1;
    };
}

const UNBOUNDED = { x1: -Infinity, y1: -Infinity, x2: Infinity, y2: Infinity };

/**
 * @param {import("../../../view/layout/layoutResult.js").default} layout
 * @param {(mark: RasterMark, x: number, y: number) => {x: number, y: number}} pixelCenter
 * @returns {import("../../../genomeSpy/interactionController.js").ResolveCellIndex}
 */
export function createRasterCellResolver(layout, pixelCenter) {
    const byMark = layout.getMarkOccurrences(
        (mark) => mark instanceof RasterMark && mark.isPickingParticipant()
    );
    return (mark, datum, x, y, facetId) => {
        if (!(mark instanceof RasterMark)) return;
        const occurrences = byMark?.get(mark);
        return occurrences
            ? (resolveRasterCell(
                  occurrences,
                  mark,
                  datum,
                  pixelCenter(mark, x, y),
                  facetId
              ) ?? null)
            : null;
    };
}

/**
 * Resolves the cell against the drawing occurrence, including sample placement.
 * The picking pass has already checked clips and visibility.
 * @param {import("../../../view/layout/layoutResult.js").MarkOccurrence[]} occurrences
 * @param {import("../../../marks/raster.js").default} mark
 * @param {object} datum
 * @param {{x: number, y: number}} point
 * @param {import("../../../spec/channel.js").Scalar[]} [facetId]
 * @returns {number | undefined}
 */
function resolveRasterCell(occurrences, mark, datum, point, facetId) {
    const { column, row } = mark.getCellBinding();
    const columns = readRasterDimension(datum, column).count;
    const rows = readRasterDimension(datum, row).count;
    /** @type {SampleFacetCoordsResolver | undefined} */
    let sampleCoords;
    for (let i = occurrences.length - 1; i >= 0; i--) {
        const { coords: placement, options } = occurrences[i];
        const coords = placement.presented();
        if (
            facetId &&
            (!options.facetId || !shallowArrayEquals(facetId, options.facetId))
        )
            continue;
        const occurrence = options.sampleFacetRenderingOptions
            ? (sampleCoords ??= new SampleFacetCoordsResolver()).resolveFacet(
                  coords,
                  options.sampleFacetRenderingOptions
              )
            : coords;
        const frame = options.rotationFrame?.presented();
        const x = frame ? frame.y2 - point.y : point.x;
        const y = frame ? point.x - frame.x : point.y;
        let index = -1;
        visitRasterTiles(
            mark,
            { coords: occurrence, data: [datum], visibleBounds: UNBOUNDED },
            (_datum, x0, y0, dx, dy, triangle) => {
                index = createRasterCellLookup(
                    x0,
                    y0,
                    dx,
                    dy,
                    columns,
                    rows,
                    triangle
                )(x, y);
            }
        );
        if (
            index >= 0 &&
            (!options.facetId || getMarkData(mark, options).includes(datum))
        )
            return index;
    }
}

/**
 * Restrict the projection to the track and bound that clip in source pixels.
 * Both source axes use the track's horizontal scale.
 * @param {import("../../../marks/raster.js").default} mark
 * @param {import("../../../view/layout/rectangle.js").default} coords
 * @param {import("../bounds.js").RenderBounds} visibleBounds
 */
export function getRasterTriangle(mark, coords, visibleBounds) {
    if (!mark.isTriangle) return;
    const down = mark.triangleDirection === "down";
    const baseline = down ? coords.y : coords.y2;
    const direction = down === !!mark.encoders.x.scale.props.reverse ? 1 : -1;
    const clip = {
        x1: Math.max(visibleBounds.x1, coords.x),
        y1: Math.max(visibleBounds.y1, coords.y),
        x2: Math.min(visibleBounds.x2, coords.x2),
        y2: Math.min(visibleBounds.y2, coords.y2),
    };
    const near = (clip.y2 - baseline) * direction;
    const far = (clip.y1 - baseline) * direction;
    const lo = Math.min(near, far);
    const hi = Math.max(near, far);
    const sourceBounds = {
        x1: clip.x1 + lo,
        y1: clip.x1 - hi,
        x2: clip.x2 + hi,
        y2: clip.x2 - lo,
    };
    return { baseline, direction, clip, sourceBounds };
}

/**
 * @param {number} x0
 * @param {number} y0
 * @param {number} dx
 * @param {number} dy
 * @param {ReturnType<typeof getRasterTriangle>} triangle
 */
export function getRasterTileBounds(x0, y0, dx, dy, triangle) {
    const left = Math.min(x0, x0 + dx);
    const right = Math.max(x0, x0 + dx);
    const top = Math.min(y0, y0 + dy);
    const bottom = Math.max(y0, y0 + dy);
    if (!triangle) return { x1: left, x2: right, y1: top, y2: bottom };

    const { baseline, direction } = triangle;
    const a = (direction * (left - bottom)) / 2;
    const b = (direction * (right - top)) / 2;
    return {
        x1: (left + top) / 2,
        x2: (right + bottom) / 2,
        y1: baseline + Math.min(a, b),
        y2: baseline + Math.max(a, b),
    };
}

/**
 * Project both tile edges before clipping so partially visible tiles retain
 * their cell positions. Keep the direction of each axis for bitmap drawing.
 *
 * @param {import("../../../marks/raster.js").default} mark
 * @param {import("../markData.js").MarkRows & {
 *     coords: import("../../../view/layout/rectangle.js").default,
 *     visibleBounds: import("../bounds.js").RenderBounds,
 *     triangle?: ReturnType<typeof getRasterTriangle>,
 * }} options
 * @param {(datum: object, x0: number, y0: number, dx: number, dy: number, triangle?: ReturnType<typeof getRasterTriangle>) => void} draw
 */
export function visitRasterTiles(mark, options, draw) {
    const { coords, visibleBounds } = options;
    const triangle =
        options.triangle ?? getRasterTriangle(mark, coords, visibleBounds);
    const readRow = createMarkRowReader(options);
    const firstDatum = readRow();
    if (firstDatum === undefined) return 0;

    const projectX = prepareRangeProjection(
        coords,
        mark.encoders,
        "x",
        firstDatum
    );
    const projectY = triangle
        ? undefined
        : prepareRangeProjection(coords, mark.encoders, "y", firstDatum);
    const x = /** @type {[number, number]} */ ([0, 0]);
    const y = /** @type {[number, number]} */ ([0, 0]);
    const { row } = mark.getCellBinding();
    const xScale = mark.encoders.x.scale;
    let count = 0;
    for (let datum = firstDatum; datum !== undefined; datum = readRow()) {
        projectX(datum, x);
        if (triangle) {
            const vertical = readRasterDimension(datum, row);
            y[0] = coords.x + coords.width * xScale(vertical.origin);
            y[1] =
                coords.x +
                coords.width *
                    xScale(vertical.origin + vertical.step * vertical.count);
        } else {
            projectY(datum, y);
        }
        const [x0, x1] = x;
        const [y0, y1] = y;
        const dx = x1 - x0;
        const dy = y1 - y0;
        if (
            !dx ||
            !dy ||
            !Number.isFinite(dx) ||
            !Number.isFinite(dy) ||
            !intersectsBounds(
                triangle?.sourceBounds ?? visibleBounds,
                x0,
                y0,
                x1,
                y1
            )
        ) {
            continue;
        }
        draw(datum, x0, y0, dx, dy, triangle);
        count++;
    }
    return count;
}

import { createMarkRowReader } from "../markData.js";
import { intersectsBounds } from "../bounds.js";
import { isMarkClamped } from "../../../marks/markUtils.js";
import {
    prepareRangeProjection,
    resolveMarkProperty,
    encodeString,
    getPaintOpacityAccessor,
} from "../markEncoding.js";

/** @typedef {[number, number]} Point */
/** @typedef {[Point, Point, Point, Point]} Side */
/**
 * @typedef {object} Ribbon
 * @prop {Side} left Source start to target start.
 * @prop {Side} right Source end to target end.
 * @prop {boolean} curved
 * @prop {boolean} vertical
 * @prop {string} fill
 * @prop {string} stroke
 * @prop {number} fillOpacity
 * @prop {number} strokeOpacity
 * @prop {number} strokeWidth
 */

/** Project both boundaries with the same offset and each other as gap peers.
 * @param {import("../../../view/layout/rectangle.js").default} coords
 * @param {Record<string, import("../../../types/encoder.js").Encoder>} encoders
 * @param {"x" | "y"} axis
 * @param {string} start
 * @param {object} datum
 * @param {boolean} clamp
 */
function interval(coords, encoders, axis, start, datum, clamp) {
    return prepareRangeProjection(
        coords,
        {
            [axis]: encoders[start],
            [axis + "2"]: encoders[start + "End"],
            [axis + "Offset"]: encoders[start + "Offset"],
        },
        axis,
        datum,
        clamp
    );
}

/** @returns {Side} */
function side() {
    return [
        [0, 0],
        [0, 0],
        [0, 0],
        [0, 0],
    ];
}

/**
 * The two control points lie halfway between attachment lines, as in diagonal links.
 * @param {Side} points
 * @param {number} axis
 * @param {number} a
 * @param {number} b
 * @param {Point} positions
 */
function setSide(points, axis, a, b, positions) {
    const other = 1 - axis;
    points[0][axis] = points[1][axis] = a;
    points[2][axis] = points[3][axis] = b;
    points[0][other] = positions[0];
    points[3][other] = positions[1];
    points[1][other] = points[2][other] = (positions[0] + positions[1]) / 2;
}

/** Reuses the geometry for synchronous drawing, export and software picking.
 * @param {import("../../../marks/mark.js").default} baseMark
 * @param {import("../markData.js").MarkRows & {coords: import("../../../view/layout/rectangle.js").default, visibleBounds: import("../bounds.js").RenderBounds, viewOpacity:number}} options
 * @param {(ribbon:Ribbon,datum:object)=>void} visit
 */
export function visitRibbonInstances(baseMark, options, visit) {
    const mark = /** @type {import("../../../marks/ribbon.js").default} */ (
        baseMark
    );
    const { coords, visibleBounds, viewOpacity } = options;
    const read = createMarkRowReader(options);
    const first = read();
    if (first === undefined || viewOpacity <= 0) return 0;
    const shape = resolveMarkProperty(mark, mark.properties.linkShape);
    if (shape !== "diagonal" && shape !== "line")
        throw new Error("Unsupported ribbon linkShape: " + shape);
    const vertical = mark.properties.orient === "vertical";
    const axis = vertical ? "x" : "y";
    const other = vertical ? "y" : "x";
    const index = vertical ? 0 : 1;
    const e = mark.encoders;
    const clamp = isMarkClamped(mark, axis);
    const source = interval(coords, e, axis, axis, first, clamp);
    const target = interval(coords, e, axis, axis + "2", first, clamp);
    const attach = prepareRangeProjection(
        coords,
        e,
        other,
        first,
        isMarkClamped(mark, other)
    );
    const fillAlpha = getPaintOpacityAccessor(e.fill);
    const strokeAlpha = getPaintOpacityAccessor(e.stroke);
    /** @type {Point} */
    const a = [0, 0];
    /** @type {Point} */
    const b = [0, 0];
    /** @type {Point} */
    const positions = [0, 0];
    const ribbon = {
        left: side(),
        right: side(),
        curved: shape === "diagonal",
        vertical,
        fill: "",
        stroke: "",
        strokeWidth: 0,
        fillOpacity: 0,
        strokeOpacity: 0,
    };
    let count = 0;

    for (let datum = first; datum !== undefined; datum = read()) {
        source(datum, a);
        target(datum, b);
        attach(datum, positions);
        if (positions[0] === positions[1] || (a[0] === a[1] && b[0] === b[1]))
            continue;
        const lo = Math.min(a[0], a[1], b[0], b[1]);
        const hi = Math.max(a[0], a[1], b[0], b[1]);
        const width = +e.strokeWidth(datum);
        if (
            !Number.isFinite(lo + hi + positions[0] + positions[1]) ||
            !intersectsBounds(
                visibleBounds,
                vertical ? lo : positions[0],
                vertical ? positions[0] : lo,
                vertical ? hi : positions[1],
                vertical ? positions[1] : hi,
                width / 2
            )
        )
            continue;

        ribbon.fill = encodeString(e.fill, datum);
        ribbon.stroke = encodeString(e.stroke, datum);
        ribbon.fillOpacity = +e.fillOpacity(datum) * viewOpacity;
        ribbon.strokeOpacity = +e.strokeOpacity(datum) * viewOpacity;
        ribbon.strokeWidth = width;
        if (!fillAlpha(ribbon.fill)) ribbon.fillOpacity = 0;
        if (!strokeAlpha(ribbon.stroke) || width <= 0) ribbon.strokeOpacity = 0;
        if (ribbon.fillOpacity <= 0 && ribbon.strokeOpacity <= 0) continue;

        setSide(ribbon.left, index, a[0], b[0], positions);
        setSide(ribbon.right, index, a[1], b[1], positions);
        count++;
        visit(ribbon, datum);
    }
    return count;
}

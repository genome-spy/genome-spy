import { bisectLeft, bisector } from "d3-array";
import { getScalePositionAdjustment } from "./scalePosition.js";
import ReservationMap from "./reservationMap.js";
import { topK } from "./topK.js";

/** @param {import("../../../spec/transform.js").FilterScoredLabelsParams} spec */
export function getScoredLabelChannel(spec) {
    const channel = spec.channel ?? "x";
    if (channel !== "x" && channel !== "y") {
        throw new Error("Invalid channel: " + channel);
    }
    return channel;
}

/**
 * Bind the field reads once. A call fits labels against the current domain and
 * axis length, in stable score order.
 * @template Row
 * @param {import("../../../spec/transform.js").FilterScoredLabelsParams} spec
 * @param {{getScale: () => import("./scalePosition.js").LayoutScale, getAxisLength: () => number}} resolution
 * @param {{
 *     start: (row: Row) => number,
 *     end: (row: Row) => number,
 *     score: (row: Row) => number,
 *     width: (row: Row) => number,
 *     lane: (row: Row) => unknown,
 * }} access
 * @returns {(index: {order: Row[], maxEnds?: Float64Array}, emit: (row: Row, midpoint?: number) => void) => boolean}
 */
export function createScoredLabelSelector(spec, resolution, access) {
    const startBisector = bisector(access.start);
    const padding = spec.padding ?? 0;
    /** @type {ReservationMap[]} */
    const reservations = [];

    return ({ order, maxEnds }, emit) => {
        const scale = resolution.getScale();
        const rangeSpan = resolution.getAxisLength();
        if (!rangeSpan) return false;

        const positionAdjustment = getScalePositionAdjustment(scale);
        const gapMapping =
            spec.pos2 != null &&
            "gapMapping" in scale &&
            /** @type {import("./scalePosition.js").LayoutScale} */ (
                scale
            ).gapMapping(rangeSpan);
        const domain = scale.domain();

        const hi = startBisector.right(order, domain[1]);
        const lo = maxEnds
            ? bisectLeft(maxEnds, domain[0], 0, hi)
            : startBisector.left(order, domain[0], 0, hi);

        // Only intervals starting before the viewport can have expired.
        // Exclude them before ranking so they cannot displace visible labels.
        let i = lo;
        while (
            i < hi &&
            access.start(order[i]) < domain[0] &&
            access.end(order[i]) >= domain[0]
        )
            i++;
        let candidates;
        if (i < hi && access.start(order[i]) < domain[0]) {
            const visible = order.slice(lo, i);
            for (i++; i < hi; i++) {
                if (access.end(order[i]) >= domain[0]) visible.push(order[i]);
            }
            candidates = topK(visible, 70, access.score);
        } else {
            candidates = topK(order, 70, access.score, lo, hi);
        }
        /** @type {Map<unknown, ReservationMap>} */
        const lanes = new Map();
        for (const row of candidates) {
            const start = access.start(row);
            const end = access.end(row);
            const startPos =
                (gapMapping
                    ? gapMapping.position(start)
                    : scale(start) + positionAdjustment) * rangeSpan;
            const endPos =
                (gapMapping
                    ? gapMapping.position(end, 0, true)
                    : scale(end) + positionAdjustment) * rangeSpan;
            const width = access.width(row) + padding * 2;

            let midpoint = (startPos + endPos) / 2;
            const extra = Math.max(0, (endPos - startPos - width) / 2);
            if (extra > 0) {
                midpoint += Math.min(Math.max(0, width / 2 - midpoint), extra);
                midpoint -= Math.min(
                    Math.max(0, width / 2 + midpoint - rangeSpan),
                    extra
                );
            }

            const lane = access.lane(row);
            let reservation = lanes.get(lane);
            if (!reservation) {
                reservation = reservations[lanes.size] ??= new ReservationMap(
                    200
                );
                reservation.reset();
                lanes.set(lane, reservation);
            }
            if (
                reservation.reserve(midpoint - width / 2, midpoint + width / 2)
            ) {
                emit(
                    row,
                    spec.asMidpoint
                        ? /** @type {{invert: (value: number) => number}} */ (
                              scale
                          ).invert(
                              midpoint / rangeSpan -
                                  (gapMapping ? 0 : positionAdjustment)
                          )
                        : undefined
                );
            }
        }
        return true;
    };
}

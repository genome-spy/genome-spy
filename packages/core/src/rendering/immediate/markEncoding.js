import clamp from "../../utils/clamp.js";
import { isExprRef } from "../../paramRuntime/exprRef.js";
import { getScalePositionAdjustment } from "../../scales/scalePosition.js";
import { getGapPeer } from "../../marks/markUtils.js";
import { isValueDef } from "../../encoder/channelDef.js";
import { cssColorToRgba } from "../color.js";

/** Constant encoders can be evaluated before the first row is read. */
export const EMPTY_DATUM = Object.freeze({});

/** @type {WeakMap<import("../../types/encoder.js").Encoder, (paint: string) => number>} */
const paintOpacityAccessors = new WeakMap();

/**
 * Prepare once before traversing instances. The encoder-owned cache survives
 * repainting; repeated paints reuse the last alpha without querying a map.
 * Native painting applies CSS alpha itself, so this accessor is for geometry.
 *
 * @param {import("../../types/encoder.js").Encoder} encoder
 * @returns {(paint: string) => number}
 */
export function getPaintOpacityAccessor(encoder) {
    let accessor = paintOpacityAccessors.get(encoder);
    if (!accessor) {
        const cache = new Map([["none", 0]]);
        let lastPaint = "none";
        let lastOpacity = 0;
        accessor = (paint) => {
            if (paint !== lastPaint) {
                let opacity = cache.get(paint);
                if (opacity === undefined) {
                    opacity = cssColorToRgba(paint)[3];
                    cache.set(paint, opacity);
                }
                lastPaint = paint;
                lastOpacity = opacity;
            }
            return lastOpacity;
        };
        paintOpacityAccessors.set(encoder, accessor);
    }
    return accessor;
}

/**
 * Prepares one axis for repeated projection during a synchronous mark
 * traversal. Constant encoders and scale band adjustments are evaluated when
 * the projection is prepared; data-dependent encoders remain in the returned
 * datum function.
 *
 * @param {import("../../view/layout/rectangle.js").default} coords
 * @param {Record<string, import("../../types/encoder.js").Encoder>} encoders
 * @param {"x" | "y"} axis
 * @param {object} firstDatum
 * @param {boolean} [clampToView]
 * @returns {(datum: object, result: [number, number]) => [number, number]}
 */
export function prepareRangeProjection(
    coords,
    encoders,
    axis,
    firstDatum,
    clampToView = false
) {
    const primary = encoders[axis];
    const secondary = encoders[axis + "2"];
    const primaryOffset = encoders[axis + "Offset"];
    const secondaryOffset = encoders[axis + "2Offset"];
    const coordinateSpan = axis == "x" ? coords.width : coords.height;
    const coordinateOrigin = axis == "x" ? coords.x : coords.y + coordinateSpan;
    const coordinateScale = axis == "x" ? coordinateSpan : -coordinateSpan;
    const min = axis == "x" ? coords.x : coords.y;
    const max = min + coordinateSpan;
    const primaryAdjustment = getPositionAdjustment(primary);
    const secondaryAdjustment = secondary
        ? getPositionAdjustment(secondary)
        : 0;
    const primaryOffsetAdjustment = primaryOffset
        ? getPositionAdjustment(primaryOffset)
        : 0;
    const secondaryOffsetAdjustment = secondaryOffset
        ? getPositionAdjustment(secondaryOffset)
        : 0;
    const gapPrimary = createGapProjection(primary, coordinateSpan, secondary);
    const gapSecondary =
        secondary && createGapProjection(secondary, coordinateSpan, primary);
    const constantPrimary =
        primary.constant && !gapPrimary
            ? encodeNumber(primary, firstDatum) + primaryAdjustment
            : 0;
    const constantSecondary =
        secondary?.constant && !gapSecondary
            ? encodeNumber(secondary, firstDatum) + secondaryAdjustment
            : 0;
    const constantPrimaryOffset = primaryOffset?.constant
        ? encodeNumber(primaryOffset, firstDatum) + primaryOffsetAdjustment
        : 0;
    const constantSecondaryOffset =
        secondary && secondaryOffset?.constant
            ? encodeNumber(secondaryOffset, firstDatum) +
              secondaryOffsetAdjustment
            : 0;

    return (datum, result) => {
        const offset =
            primaryOffset && !primaryOffset.constant
                ? encodeNumber(primaryOffset, datum) + primaryOffsetAdjustment
                : constantPrimaryOffset;
        const primaryPosition = gapPrimary
            ? gapPrimary(datum)
            : primary.constant
              ? constantPrimary
              : encodeNumber(primary, datum) + primaryAdjustment;
        const first =
            coordinateOrigin + primaryPosition * coordinateScale + offset;
        let second = first;
        if (secondary) {
            const secondaryPosition = gapSecondary
                ? gapSecondary(datum)
                : secondary.constant
                  ? constantSecondary
                  : encodeNumber(secondary, datum) + secondaryAdjustment;
            const offset2 = secondaryOffset
                ? secondaryOffset.constant
                    ? constantSecondaryOffset
                    : encodeNumber(secondaryOffset, datum) +
                      secondaryOffsetAdjustment
                : offset;
            second =
                coordinateOrigin +
                secondaryPosition * coordinateScale +
                offset2;
        }
        result[0] = clampToView ? clamp(first, min, max) : first;
        result[1] = clampToView ? clamp(second, min, max) : second;
        return result;
    };
}

/**
 * @param {import("../../types/encoder.js").Encoder} encoder
 * @param {object} datum
 */
export function encodeNumber(encoder, datum) {
    return /** @type {number} */ (encoder(datum));
}

/** @param {import("../../types/encoder.js").Encoder} encoder
 * @param {number} [extent]
 * @param {import("../../types/encoder.js").Encoder} [peer]
 */
function createGapProjection(encoder, extent, peer) {
    const scale = encoder.scale;
    if (!scale || !("gapMapping" in scale)) return;
    const mapping = scale.gapMapping(extent);
    if (!mapping) return;

    const peerAccessor =
        peer &&
        (scale.type === "index" || scale.type === "locus") &&
        getGapPeer(encoder.channelDef) &&
        peer.branches[0].accessor;
    const defaultBand = peerAccessor ? 0 : 0.5;
    const projectors = encoder.branches.map(({ accessor }) => {
        const def = accessor.channelDef;
        if (isValueDef(def)) return accessor.asNumberAccessor();
        const band = "band" in def ? (def.band ?? defaultBand) : defaultBand;
        return (/** @type {object} */ datum) => {
            const value = accessor(datum);
            const before =
                !!peerAccessor && Number(value) > Number(peerAccessor(datum));
            return /** @type {import("../../scales/scaleBand.js").GroupingGapMapping} */ (
                mapping
            ).position(value, band, before);
        };
    });

    return (/** @type {object} */ datum) => {
        for (let i = 0; i < projectors.length; i++) {
            if (encoder.branches[i].predicate(datum))
                return projectors[i](datum);
        }
    };
}

/** @param {import("../../types/encoder.js").Encoder} encoder */
function getPositionAdjustment(encoder) {
    const scale = encoder.scale;

    if (!scale) {
        return 0;
    }

    const channelDef = encoder.channelDef;
    const band =
        channelDef && "band" in channelDef ? (channelDef.band ?? 0.5) : 0.5;

    return getScalePositionAdjustment(scale, band);
}

/**
 * @param {import("../../types/encoder.js").Encoder} encoder
 * @param {object} datum
 */
export function encodeString(encoder, datum) {
    return toPaintString(encoder(datum));
}

/**
 * @param {import("../../types/encoder.js").Encoder} encoder
 * @param {{data: import("./markData.js").IndexedData, start?: number, end?: number}} options
 */
export function getDrawConstantPaint(encoder, options) {
    const start = options.start ?? 0;
    if (start !== (options.end ?? options.data.length)) {
        return getConstantPaint(encoder, EMPTY_DATUM);
    }
}

/**
 * Snapshots a repeatable, datum-independent color for one synchronous draw.
 * Only direct parameter reads, optionally with a literal fallback, are cached:
 * datum independence alone does not make random(), now(), or helper calls safe.
 * @param {import("../../types/encoder.js").Encoder} encoder
 * @param {object} datum
 * @returns {string | undefined} Undefined retains per-instance evaluation.
 */
export function getConstantPaint(encoder, datum) {
    if (!encoder.constant) return;

    const accessor = encoder.branches[0].accessor;
    const def = accessor.channelDef;
    const value = "value" in def ? def.value : "datum" in def ? def.datum : def;
    if (isExprRef(value)) {
        const expression =
            /** @type {import("../../paramRuntime/types.js").ExprRefFunction} */ (
                /** @type {unknown} */ (accessor)
            );
        if (
            !/^[$A-Z_a-z][$\w]*(?:\s*\.\s*[$A-Z_a-z][$\w]*)*(?:\s*\|\|\s*(?:"(?:[^"\\]|\\.)*"|null))?$/.test(
                value.expr.trim()
            ) ||
            !expression.dependencies?.every((ref) => ref.batchStable)
        ) {
            return;
        }
    }

    return toPaintString(encoder(datum));
}

/**
 * Resolves the current value of an expression-valued mark property.
 *
 * @template T
 * @param {import("../../marks/mark.js").default} mark
 * @param {T | import("../../spec/parameter.js").ExprRef} value
 * @returns {T}
 */
export function resolveMarkProperty(mark, value) {
    return isExprRef(value)
        ? mark.unitView.paramRuntime.evaluateAndGet(value)
        : value;
}

/** @param {import("../../spec/channel.js").Scalar} value */
export function toPaintString(value) {
    return value == null ? "none" : "" + value;
}

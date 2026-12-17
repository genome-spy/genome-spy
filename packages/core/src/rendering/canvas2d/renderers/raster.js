import { readNumericRasterCell } from "../../../data/rasterTile.js";
import { shallowArrayEquals } from "../../../utils/arrayUtils.js";
import clamp from "../../../utils/clamp.js";
import ViewError from "../../../view/viewError.js";
import { packCssColor } from "../../color.js";
import {
    getRasterTriangle,
    visitRasterTiles,
} from "../../immediate/marks/raster.js";
import { getCanvasRasterPaintSpans } from "../rasterPaint.js";

/**
 * A collector publication replaces its tile payloads. Mapping updates can
 * mutate the Vega scale in place, so use the completed mapping snapshot.
 * @type {WeakMap<import("../../../marks/raster.js").default, {
 *     signature: unknown[],
 *     getTile: (datum: object) => ReturnType<typeof paintTile>
 * }>}
 */
const tileCaches = new WeakMap();

/**
 * @param {import("../../../marks/raster.js").default} mark
 * @param {ReturnType<import("../../../marks/raster.js").default["validateRenderingScales"]>} resolution
 */
export function prepareCanvasRasterTiles(mark, resolution) {
    const paintSpans = getCanvasRasterPaintSpans(mark);
    const pickable = mark.isPickingParticipant();
    const { channel, readTile, type } = mark.getCellBinding();
    const signature = [
        resolution?.getMappingRef().get(),
        mark.unitView.getDataReadout().dataRevision,
        paintSpans,
        pickable,
    ];
    let cache = tileCaches.get(mark);
    if (!cache || !shallowArrayEquals(signature, cache.signature)) {
        const scale = resolution?.getScale();
        const colorize =
            scale && channel === "color"
                ? makeCellColorMapper(scale, type !== "quantitative")
                : undefined;
        const opacityForValue =
            channel === "opacity"
                ? (/** @type {string | number | null} */ value) => {
                      const raw = readNumericRasterCell(value);
                      return Number.isFinite(raw)
                          ? clamp(scale ? scale(raw) : raw)
                          : 0;
                  }
                : undefined;
        /** @type {WeakMap<object, ReturnType<typeof paintTile>>} */
        const tiles = new WeakMap();
        cache = {
            signature,
            getTile(datum) {
                let tile = tiles.get(datum);
                if (!tile) {
                    try {
                        tile = paintTile(
                            datum,
                            readTile(datum),
                            colorize,
                            opacityForValue,
                            paintSpans,
                            pickable
                        );
                    } catch (error) {
                        throw new ViewError(error.message, mark.unitView);
                    }
                    tiles.set(datum, tile);
                }
                return tile;
            },
        };
        tileCaches.set(mark, cache);
    }
    return cache.getTile;
}

/**
 * @param {import("../../../marks/raster.js").default} mark
 * @param {import("./index.js").CanvasMarkRenderingOptions} options
 */
export function renderRasterCanvas(mark, options) {
    const { context, visibleBounds } = options;
    const resolution = mark.validateRenderingScales();
    const alpha = mark.getUniformOpacity() * options.viewOpacity;
    if (!(alpha > 0)) return 0;
    const getTile = prepareCanvasRasterTiles(mark, resolution);
    const triangle = getRasterTriangle(mark, options.coords, visibleBounds);
    const sourceBounds = triangle?.sourceBounds ?? visibleBounds;
    const placement = triangle ? { ...options, triangle } : options;
    context.save();
    try {
        context.imageSmoothingEnabled = false;
        context.globalAlpha = Math.min(1, alpha);
        if (triangle) {
            const { x1, x2, y1, y2 } = triangle.clip;
            if (x1 >= x2 || y1 >= y2) return 0;
            context.beginPath();
            context.rect(x1, y1, x2 - x1, y2 - y1);
            context.clip();
            const half = triangle.direction * 0.5;
            context.transform(0.5, half, 0.5, -half, 0, triangle.baseline);
        }
        const transform = context.getTransform();
        return visitRasterTiles(mark, placement, (datum, x0, y0, dx, dy) => {
            const bitmap = getTileBitmap(
                getTile(datum),
                context.canvas.ownerDocument
            );
            const x = cropRasterAxis(
                x0,
                dx / bitmap.width,
                bitmap.width,
                sourceBounds.x1,
                sourceBounds.x2
            );
            const y = cropRasterAxis(
                y0,
                dy / bitmap.height,
                bitmap.height,
                sourceBounds.y1,
                sourceBounds.y2
            );
            const signX = Math.sign(dx);
            const signY = Math.sign(dy);
            context.setTransform(transform);
            context.scale(signX, signY);
            for (const row of y) {
                for (const column of x) {
                    context.drawImage(
                        bitmap,
                        column.first,
                        row.first,
                        column.count,
                        row.count,
                        column.origin * signX,
                        row.origin * signY,
                        column.span,
                        row.span
                    );
                }
            }
        });
    } finally {
        context.restore();
    }
}

/**
 * Crop the geometry to the viewport. Stretch each partial edge cell
 * separately so source rectangles still use whole texels.
 * @param {number} start
 * @param {number} step Signed pixel span of one cell.
 * @param {number} count
 * @param {number} min
 * @param {number} max
 */
function cropRasterAxis(start, step, count, min, max) {
    const a = (min - start) / step;
    const b = (max - start) / step;
    const lo = clamp(Math.min(a, b), 0, count);
    const hi = clamp(Math.max(a, b), 0, count);
    const firstWhole = Math.min(Math.ceil(lo), hi);
    const lastWhole = Math.max(firstWhole, Math.floor(hi));
    return [
        [lo, firstWhole],
        [firstWhole, lastWhole],
        [lastWhole, hi],
    ]
        .filter(([from, to]) => from < to)
        .map(([from, to]) => {
            const first = Math.floor(from);
            return {
                first,
                count: Math.ceil(to) - first,
                origin: start + from * step,
                span: (to - from) * Math.abs(step),
            };
        });
}

/**
 * @param {import("../../../types/encoder.js").VegaScale} scale
 * @param {boolean} categorical
 * @returns {(value: string | number | null) => number}
 */
export function makeCellColorMapper(scale, categorical) {
    if (categorical) {
        const palette = new Map(
            scale.domain().map((value) => [value, packCssColor(scale(value))])
        );
        return (value) => palette.get(value) ?? 0;
    }
    const logarithmic = scale.type === "log" || scale.type === "sequential-log";
    const color = makePackedScale(scale);
    const domain = scale.domain();
    const lower = Math.min(domain[0], domain.at(-1));
    const upper = Math.max(domain[0], domain.at(-1));
    const clamped = "clamp" in scale && scale.clamp();
    const lowColor = clamped ? color(lower) : 0;
    const highColor = clamped ? color(upper) : 0;

    return (value) => {
        const number = readNumericRasterCell(value);
        if (!Number.isFinite(number)) return 0;
        // Clamp before the log transform, including zero and reversed domains.
        if (clamped) {
            if (number <= lower) return lowColor;
            if (number >= upper) return highColor;
        }
        if (logarithmic && Math.sign(number) !== Math.sign(lower)) return 0;
        return color(number);
    };
}

/** @param {import("../../../types/encoder.js").VegaScale} scale */
function makePackedScale(scale) {
    if (!("interpolator" in scale)) {
        return (/** @type {number} */ value) => packCssColor(scale(value));
    }

    // Domain updates can reuse the palette. Keep normalization on a private
    // copy so legends and other marks still receive CSS colors.
    const interpolate = scale.interpolator();
    let packed = packedInterpolators.get(interpolate);
    if (!packed) {
        packed = makePackedInterpolator(interpolate);
        packedInterpolators.set(interpolate, packed);
    }
    return scale.copy().interpolator(packed);
}

/** @type {WeakMap<(t: number) => string, (t: number) => number>} */
const packedInterpolators = new WeakMap();

/**
 * @param {(t: number) => string} interpolate
 * @returns {(t: number) => number}
 */
function makePackedInterpolator(interpolate) {
    // An odd multiple of 255 intervals aligns nearest-sample boundaries
    // with byte rounding for full-channel ramps such as juiceboxred.
    const intervals = 15 * 255;
    const colors = new Uint32Array(intervals + 1);
    for (let i = 0; i <= intervals; i++) {
        const color = packCssColor(interpolate(i / intervals));
        // Picking depends on the exact rounded alpha, even near zero.
        if (color >>> 24 !== 255) return (t) => packCssColor(interpolate(t));
        colors[i] = color;
    }

    // The midpoint falls between samples and can be a diverging scale's pivot.
    const midpoint = packCssColor(interpolate(0.5));
    return (t) => {
        if (t === 0.5) return midpoint;
        if (t < 0 || t > 1) return packCssColor(interpolate(t));
        return colors[Math.round(t * intervals)];
    };
}

/**
 * @param {object} datum
 * @param {ReturnType<import("../../../data/rasterTile.js").readRasterTile>} tile
 * @param {((value: string | number | null) => number) | undefined} colorize
 * @param {((value: string | number | null) => number) | undefined} opacityForValue
 * @param {ReturnType<typeof getCanvasRasterPaintSpans>} paintSpans
 * @param {boolean} pickable
 */
function paintTile(
    datum,
    tile,
    colorize,
    opacityForValue,
    paintSpans,
    pickable
) {
    const { horizontal, vertical, values } = tile;
    const width = horizontal.count;
    const height = vertical.count;
    const pixels = new ImageData(width, height);
    // Cache the painted alpha bytes so picking uses the same rounded opacity
    // as drawing and can read it before the bitmap exists.
    const alpha = pickable ? new Uint8Array(values.length) : undefined;
    const bytes = new DataView(
        pixels.data.buffer,
        pixels.data.byteOffset,
        pixels.data.byteLength
    );
    /** @param {number} start @param {number} end @param {number} [opacity] @param {number} [color] */
    function paint(start, end, opacity, color) {
        for (let i = start; i < end; i++) {
            let packed =
                color ??
                (colorize
                    ? colorize(values[i])
                    : /** @type {number} */ (values[i]));
            const cellOpacity = opacity ?? opacityForValue?.(values[i]) ?? 1;
            if (cellOpacity !== 1) {
                packed =
                    (packed & 0xffffff) |
                    (Math.round((packed >>> 24) * cellOpacity) << 24);
            }
            bytes.setUint32(i * 4, packed, true);
            if (alpha) alpha[i] = packed >>> 24;
        }
    }
    if (paintSpans) {
        paintSpans(datum, tile, paint);
    } else if (colorize && mostlyZeros(values)) {
        const zero = colorize(0);
        // Seed the fill word in RGBA byte order regardless of native endianness.
        bytes.setUint32(0, zero, true);
        const words = new Uint32Array(pixels.data.buffer);
        words.fill(words[0]);
        alpha?.fill(zero >>> 24);

        for (let i = 0; i < values.length; i++) {
            if (values[i] === 0) continue;
            const packed = colorize(values[i]);
            bytes.setUint32(i * 4, packed, true);
            if (alpha) alpha[i] = packed >>> 24;
        }
    } else {
        paint(0, values.length);
    }

    return {
        width,
        height,
        alpha,
        pixels,
        bitmap: /** @type {HTMLCanvasElement | undefined} */ (undefined),
    };
}

/**
 * Sample across the tile to avoid a full counting pass on every repaint.
 * @param {ReturnType<import("../../../data/rasterTile.js").readRasterTile>["values"]} values
 */
function mostlyZeros(values) {
    if (values.length < 16) return false;
    let zeros = 0;
    for (let i = 1; i <= 16; i++) {
        if (values[Math.floor((i * values.length) / 17)] === 0) zeros++;
    }
    return zeros >= 8;
}

/**
 * Picking can arrive before the color pass creates the bitmap.
 * @param {ReturnType<typeof paintTile>} tile
 * @param {Document} document
 */
function getTileBitmap(tile, document) {
    if (!tile.bitmap) {
        const canvas = document.createElement("canvas");
        canvas.width = tile.width;
        canvas.height = tile.height;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Unable to create a raster tile bitmap.");
        context.putImageData(tile.pixels, 0, 0);
        tile.pixels = undefined;
        tile.bitmap = canvas;
    }
    return tile.bitmap;
}

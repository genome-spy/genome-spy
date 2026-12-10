/**
 * A numerical rectangle. Presentation is sampled explicitly, so a layout
 * rectangle keeps its original values even as its placement moves.
 *
 * @typedef {import("./padding.js").default} Padding
 * @typedef {{x: number, y: number, width: number, height: number}} Bounds
 * @typedef {(out: Bounds, a: Rectangle, b: Rectangle, x?: boolean, y?: boolean) => void} Combine
 * @typedef {
 *   | {kind: "source", update: (out: Bounds) => void}
 *   | {kind: "replace", rect: Rectangle, x?: number, y?: number, width?: number, height?: number}
 *   | {kind: "offset", rect: Rectangle, x: number, y: number, width: number, height: number}
 *   | {kind: "origin", rect: Rectangle, origin: Rectangle}
 *   | {kind: "combine", rect: Rectangle, other: Rectangle, combine: Combine, x: boolean, y: boolean}
 * } Placement
 * @typedef {{placement: Placement, output?: Rectangle, sample: number}} Projection
 */

let nextSample = 0;
let activeSample = 0;

/**
 * Share a single numerical reading of each changing placement during a
 * synchronous paint or query.
 * @template T
 * @param {() => T} fn
 * @returns {T}
 */
export function withPresentation(fn) {
    if (activeSample) return fn();
    activeSample = ++nextSample;
    try {
        return fn();
    } finally {
        activeSample = 0;
    }
}

export default class Rectangle {
    /** @param {number} x @param {number} y @param {number} width @param {number} height */
    static create(x, y, width, height) {
        return new Rectangle(x, y, width, height);
    }

    /**
     * Materializes the arranged bounding box in one pass.
     * @param {Rectangle[]} rectangles
     */
    static unionAll(rectangles) {
        if (!rectangles.length) return;
        let { x, y, x2, y2 } = rectangles[0];
        for (let i = 1; i < rectangles.length; i++) {
            const rectangle = rectangles[i];
            x = Math.min(x, rectangle.x);
            y = Math.min(y, rectangle.y);
            x2 = Math.max(x2, rectangle.x2);
            y2 = Math.max(y2, rectangle.y2);
        }
        return Rectangle.create(x, y, x2 - x, y2 - y);
    }

    static ZERO = Rectangle.create(0, 0, 0, 0);

    /** @type {Projection | undefined} */
    #projection;

    /** @param {number} x @param {number} y @param {number} width @param {number} height */
    constructor(x, y, width, height) {
        /** @readonly */ this.x = x;
        /** @readonly */ this.y = y;
        /** @readonly */ this.width = width;
        /** @readonly */ this.height = height;
    }

    /**
     * Attach a source of presented bounds to this placement. The writer owns
     * only the fields that vary, and the presented storage is never exposed by
     * a layout-coordinate read. Call this on a newly allocated rectangle.
     * @param {(out: Bounds) => void} update
     */
    withPresentation(update) {
        return this.#project({ kind: "source", update });
    }

    /**
     * Numerical scratch for synchronous consumers. Use snapshot() for a
     * rectangle whose lifetime extends beyond the read.
     * @returns {Rectangle}
     */
    presented() {
        return this.#projection
            ? this.#resolve(activeSample || ++nextSample)
            : this;
    }

    /** @returns {Rectangle} */
    snapshot() {
        return this.#projection ? this.presented().copy() : this;
    }

    copy() {
        return Rectangle.create(this.x, this.y, this.width, this.height);
    }

    /** @param {number} sample @returns {Rectangle} */
    #resolve(sample) {
        const projection = this.#projection;
        if (!projection) return this;
        const output = (projection.output ??= this.copy());
        if (projection.sample !== sample) {
            const placement = projection.placement;
            if (placement.kind === "source") {
                placement.update(output);
            } else {
                this.#applyPlacement(output, placement, sample);
            }
            projection.sample = sample;
        }
        return output;
    }

    /**
     * @param {Bounds} out
     * @param {Exclude<Placement, {kind: "source"}>} placement
     * @param {number} sample
     */
    #applyPlacement(out, placement, sample) {
        const rect = placement.rect.#resolve(sample);
        switch (placement.kind) {
            case "replace":
                out.x = placement.x ?? rect.x;
                out.y = placement.y ?? rect.y;
                out.width = placement.width ?? rect.width;
                out.height = placement.height ?? rect.height;
                break;
            case "offset":
                out.x = rect.x + placement.x;
                out.y = rect.y + placement.y;
                out.width = rect.width + placement.width;
                out.height = rect.height + placement.height;
                break;
            case "origin": {
                const origin = placement.origin.#resolve(sample);
                out.x = rect.x + origin.x;
                out.y = rect.y + origin.y;
                out.width = rect.width;
                out.height = rect.height;
                break;
            }
            case "combine":
                placement.combine(
                    out,
                    rect,
                    placement.other.#resolve(sample),
                    placement.x,
                    placement.y
                );
                break;
            default:
                throw new Error("Unknown rectangle placement");
        }
    }

    /** @param {Placement} placement */
    #project(placement) {
        this.#projection = { placement, sample: 0 };
        return this;
    }

    get x2() {
        return this.x + this.width;
    }

    get y2() {
        return this.y + this.height;
    }

    /** @param {Rectangle} rectangle */
    equals(rectangle) {
        return (
            this === rectangle ||
            (!!rectangle &&
                this.x === rectangle.x &&
                this.y === rectangle.y &&
                this.width === rectangle.width &&
                this.height === rectangle.height)
        );
    }

    /**
     * Can a retained draw share the same bounds update with an adjacent draw?
     * @param {Rectangle} rectangle
     */
    sharesPresentation(rectangle) {
        return (
            this === rectangle ||
            (!this.#projection &&
                rectangle &&
                !rectangle.#projection &&
                this.equals(rectangle))
        );
    }

    /** @param {Partial<Bounds>} props */
    modify(props) {
        const { x, y, width, height } = props;
        if (x == null && y == null && width == null && height == null)
            return this;
        const result = Rectangle.create(
            x ?? this.x,
            y ?? this.y,
            width ?? this.width,
            height ?? this.height
        );
        return this.#projection
            ? result.#project({
                  kind: "replace",
                  rect: this,
                  x,
                  y,
                  width,
                  height,
              })
            : result;
    }

    /** @param {number} x @param {number} y */
    translate(x, y) {
        return this.#offset(x, y, 0, 0);
    }

    /** @param {Rectangle} origin */
    translateBy(origin) {
        if (!origin.#projection) return this.translate(origin.x, origin.y);
        return Rectangle.create(
            this.x + origin.x,
            this.y + origin.y,
            this.width,
            this.height
        ).#project({ kind: "origin", rect: this, origin });
    }

    /** @param {number} x @param {number} y @param {number} width @param {number} height */
    #offset(x, y, width, height) {
        if (x === 0 && y === 0 && width === 0 && height === 0) return this;
        const result = Rectangle.create(
            this.x + x,
            this.y + y,
            this.width + width,
            this.height + height
        );
        return this.#projection
            ? result.#project({
                  kind: "offset",
                  rect: this,
                  x,
                  y,
                  width,
                  height,
              })
            : result;
    }

    /** @param {Padding} padding */
    expand(padding, direction = 1) {
        return this.#offset(
            -padding.left * direction,
            -padding.top * direction,
            padding.width * direction,
            padding.height * direction
        );
    }

    /** @param {Padding} padding */
    shrink(padding) {
        return this.expand(padding, -1);
    }

    /**
     * Combine the horizontal span of this rectangle and the vertical span of
     * another. Each span keeps its own presentation origin.
     * @param {Rectangle} vertical
     */
    withVerticalSpan(vertical) {
        if (this === vertical) return this;
        return this.#combine(vertical, copySpans);
    }

    /** @param {Rectangle} rectangle */
    intersect(rectangle) {
        return this.#combine(rectangle, intersect, true, true);
    }

    /** @param {Rectangle} rectangle */
    intersectX(rectangle) {
        return this.#combine(rectangle, intersect, true, false);
    }

    /** @param {Rectangle} rectangle */
    intersectY(rectangle) {
        return this.#combine(rectangle, intersect, false, true);
    }

    /** @param {Rectangle} rectangle */
    union(rectangle) {
        return this.#combine(rectangle, union);
    }

    /**
     * @param {Rectangle} other
     * @param {Combine} combine
     */
    #combine(other, combine, x = true, y = true) {
        if (!other || this === other) return this;
        const result = Rectangle.create(0, 0, 0, 0);
        combine(result, this, other, x, y);
        return this.#projection || other.#projection
            ? result.#project({
                  kind: "combine",
                  rect: this,
                  other,
                  combine,
                  x,
                  y,
              })
            : result;
    }

    /**
     * Returns true if width and height are greater than equal to zero.
     */
    isDefined() {
        return this.width >= 0 && this.height >= 0;
    }

    /**
     * Tests whether the rectangle contains the given point. Uses half open intervals.
     *
     * @param {number} x
     * @param {number} y
     */
    containsPoint(x, y) {
        return x >= this.x && x < this.x2 && y >= this.y && y < this.y2;
    }

    /**
     * Normalizes a point with respect to this rectangle
     *
     * @param {number} x
     * @param {number} y
     * @param {boolean} [flipY]
     */
    normalizePoint(x, y, flipY = false) {
        const point = {
            x: (x - this.x) / this.width,
            y: (y - this.y) / this.height,
        };
        if (flipY) {
            point.y = 1 - point.y;
        }
        return point;
    }

    /**
     * @param {number} x
     * @param {number} y
     * @param {boolean} flipY
     */
    denormalizePoint(x, y, flipY = false) {
        if (flipY) {
            y = 1 - y;
        }
        return {
            x: this.x + x * this.width,
            y: this.y + y * this.height,
        };
    }

    toString() {
        return `Rectangle: x: ${this.x}, y: ${this.y}, width: ${this.width}, height: ${this.height}`;
    }

    toRoundedString() {
        return `Rectangle: x: ${Math.round(this.x)}, y: ${Math.round(
            this.y
        )}, width: ${Math.round(this.width)}, height: ${Math.round(
            this.height
        )}`;
    }
}

/** @param {Bounds} out @param {Rectangle} a @param {Rectangle} b */
function copySpans(out, a, b) {
    out.x = a.x;
    out.width = a.width;
    out.y = b.y;
    out.height = b.height;
}

/** @param {Bounds} out @param {Rectangle} a @param {Rectangle} b */
function intersect(out, a, b, x = true, y = true) {
    out.x = x ? Math.max(a.x, b.x) : a.x;
    out.y = y ? Math.max(a.y, b.y) : a.y;
    out.width = x ? Math.min(a.x2, b.x2) - out.x : a.width;
    out.height = y ? Math.min(a.y2, b.y2) - out.y : a.height;
}

/** @param {Bounds} out @param {Rectangle} a @param {Rectangle} b */
function union(out, a, b) {
    out.x = Math.min(a.x, b.x);
    out.y = Math.min(a.y, b.y);
    out.width = Math.max(a.x2, b.x2) - out.x;
    out.height = Math.max(a.y2, b.y2) - out.y;
}

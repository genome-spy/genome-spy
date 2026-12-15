/**
 * A numerical rectangle. Presentation is sampled explicitly, so a layout
 * rectangle keeps its original values even as its placement moves.
 *
 * @typedef {import("./padding.js").default} Padding
 * @typedef {{x: number, y: number, width: number, height: number}} Bounds
 * @typedef {(out: Bounds, a: Rectangle, b: Bounds, x?: boolean, y?: boolean) => void} Combine
 * @typedef {
 *   | {update: (out: Bounds) => void}
 *   | {rect: Rectangle, props: Partial<Bounds>}
 *   | {rect: Rectangle, other: Bounds, combine: Combine, x?: boolean, y?: boolean}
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
     * Samples initial bounds for arrangement and retains the writer for replay.
     * @param {(out: Bounds) => void} update
     * @param {Rectangle} [target]
     */
    static fromPresentation(update, target) {
        const rect = target?.copy() ?? Rectangle.create(0, 0, 0, 0);
        if (!target) update(rect);
        return rect.#project({ update });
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
            if ("update" in placement) {
                placement.update(output);
            } else {
                const rect = placement.rect.#resolve(sample);
                if ("props" in placement) {
                    replace(output, rect, placement.props);
                } else {
                    const { other, combine, x, y } = placement;
                    combine(
                        output,
                        rect,
                        other instanceof Rectangle
                            ? other.#resolve(sample)
                            : other,
                        x,
                        y
                    );
                }
            }
            projection.sample = sample;
        }
        return output;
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
            ? result.#project({ rect: this, props: { x, y, width, height } })
            : result;
    }

    /** @param {number} x @param {number} y */
    translate(x, y) {
        return this.#offset(x, y, 0, 0);
    }

    /** Map local bounds to a counterclockwise quarter-turn frame.
     * @param {Rectangle} frame
     */
    turnIn(frame) {
        const result = Rectangle.create(0, 0, 0, 0);
        turn(result, this, frame);
        return this.#projection || frame.#projection
            ? result.#project({ rect: this, other: frame, combine: turn })
            : result;
    }

    /** @param {Rectangle} origin */
    translateBy(origin) {
        if (!origin.#projection) return this.translate(origin.x, origin.y);
        return Rectangle.create(
            this.x + origin.x,
            this.y + origin.y,
            this.width,
            this.height
        ).#project({ rect: this, other: origin, combine: translate });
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
                  rect: this,
                  other: { x, y, width, height },
                  combine: offset,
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
        return this.#combine(vertical, copySpans);
    }

    /** @param {Rectangle} rectangle */
    intersect(rectangle) {
        return this.#combine(rectangle, intersect);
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
            ? result.#project({ rect: this, other, combine, x, y })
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

/** @param {Bounds} out @param {Rectangle} rect @param {Partial<Bounds>} props */
function replace(out, rect, props) {
    out.x = props.x ?? rect.x;
    out.y = props.y ?? rect.y;
    out.width = props.width ?? rect.width;
    out.height = props.height ?? rect.height;
}

/** @type {Combine} */
function turn(out, rect, frame) {
    out.x = frame.x + rect.y;
    out.y = frame.y + frame.height - rect.x2;
    out.width = rect.height;
    out.height = rect.width;
}

/** @type {Combine} */
function translate(out, rect, delta) {
    out.x = rect.x + delta.x;
    out.y = rect.y + delta.y;
    out.width = rect.width;
    out.height = rect.height;
}

/** @type {Combine} */
function offset(out, rect, delta) {
    translate(out, rect, delta);
    out.width += delta.width;
    out.height += delta.height;
}

/** @type {Combine} */
function copySpans(out, a, b) {
    out.x = a.x;
    out.width = a.width;
    out.y = b.y;
    out.height = b.height;
}

/** @type {Combine} */
function intersect(out, a, b, x = true, y = true) {
    out.x = x ? Math.max(a.x, b.x) : a.x;
    out.y = y ? Math.max(a.y, b.y) : a.y;
    out.width = x ? Math.min(a.x2, b.x + b.width) - out.x : a.width;
    out.height = y ? Math.min(a.y2, b.y + b.height) - out.y : a.height;
}

/** @type {Combine} */
function union(out, a, b) {
    out.x = Math.min(a.x, b.x);
    out.y = Math.min(a.y, b.y);
    out.width = Math.max(a.x2, b.x + b.width) - out.x;
    out.height = Math.max(a.y2, b.y + b.height) - out.y;
}

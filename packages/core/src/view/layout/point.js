/*
 * Hmm. This looks quite a bit like a two-dimensional vector.
 * Maybe we should use a vector instead?
 */
export default class Point {
    /** @param {MouseEvent} event */
    static fromMouseEvent(event) {
        return new Point(event.clientX, event.clientY);
    }

    /** @param {MouseEvent} event */
    static fromCanvasEvent(event) {
        const canvas = /** @type {HTMLCanvasElement} */ (event.currentTarget);
        return canvas?.getBoundingClientRect
            ? Point.fromCanvas(canvas, event.clientX, event.clientY)
            : Point.fromMouseEvent(event);
    }

    /**
     * Converts viewport coordinates to the canvas's unscaled CSS coordinates.
     * @param {HTMLCanvasElement} canvas
     * @param {number} clientX
     * @param {number} clientY
     */
    static fromCanvas(canvas, clientX, clientY) {
        const rect = canvas.getBoundingClientRect();
        const scaleX =
            rect.width > 0 && canvas.offsetWidth > 0
                ? canvas.offsetWidth / rect.width
                : 1;
        const scaleY =
            rect.height > 0 && canvas.offsetHeight > 0
                ? canvas.offsetHeight / rect.height
                : 1;

        return new Point(
            (clientX - rect.left) * scaleX - canvas.clientLeft,
            (clientY - rect.top) * scaleY - canvas.clientTop
        );
    }

    /**
     *
     * @param {number} x
     * @param {number} y
     */
    constructor(x, y) {
        /** @readonly */ this.x = x;
        /** @readonly */ this.y = y;
    }

    /**
     * @param {Point} point
     */
    subtract(point) {
        return new Point(this.x - point.x, this.y - point.y);
    }

    /**
     * @param {Point} point
     */
    add(point) {
        return new Point(this.x - point.x, this.y - point.y);
    }

    /**
     * @param {number} scalar
     */
    multiply(scalar) {
        return new Point(this.x * scalar, this.y * scalar);
    }

    get length() {
        return Math.sqrt(this.x ** 2 + this.y ** 2);
    }

    /**
     * @param {Point} point
     */
    equals(point) {
        if (!point) {
            return false;
        }

        return point === this || (point.x === this.x && point.y === this.y);
    }
}

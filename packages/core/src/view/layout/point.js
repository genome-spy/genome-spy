/*
 * Hmm. This looks quite a bit like a two-dimensional vector.
 * Maybe we should use a vector instead?
 */
export default class Point {
    /**
     * @param {MouseEvent} event
     * @param {HTMLCanvasElement} [canvas]
     */
    static fromMouseEvent(event, canvas) {
        if (!canvas || typeof canvas.getBoundingClientRect !== "function") {
            return new Point(event.clientX, event.clientY);
        }

        const rect = canvas.getBoundingClientRect();
        const scaleX =
            rect.width > 0 && canvas.clientWidth > 0
                ? canvas.clientWidth / rect.width
                : 1;
        const scaleY =
            rect.height > 0 && canvas.clientHeight > 0
                ? canvas.clientHeight / rect.height
                : 1;

        return new Point(
            (event.clientX - rect.left - canvas.clientLeft) * scaleX,
            (event.clientY - rect.top - canvas.clientTop) * scaleY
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

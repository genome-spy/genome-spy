/** @typedef {{width: number, height: number}} Size */

/**
 * Keeps an auto-height embed from repeatedly toggling the page scrollbar.
 * @param {HTMLElement} wrapper
 */
export function createScrollbarOscillationGuard(wrapper) {
    const { documentElement, defaultView } = wrapper.ownerDocument;
    const canvas = wrapper.querySelector("canvas");
    let viewportWidth = defaultView.innerWidth;
    let viewportHeight = defaultView.innerHeight;
    let gutter = 0;
    /** @type {Size | undefined} */
    let wide;
    /** @type {Size | undefined} */
    let narrow;

    function reset() {
        wide = undefined;
        gutter = 0;
        if (narrow) {
            wrapper.style.removeProperty("min-block-size");
            defaultView.removeEventListener("resize", checkViewport);
            narrow = undefined;
        }
    }

    function checkViewport() {
        const { innerWidth, innerHeight } = defaultView;
        if (viewportWidth !== innerWidth || viewportHeight !== innerHeight) {
            viewportWidth = innerWidth;
            viewportHeight = innerHeight;
            reset();
        }
    }

    return {
        /**
         * @param {number} width Width used to arrange the view.
         * @param {number} height Height derived by that arrangement.
         */
        update(width, height) {
            checkViewport();
            const appliedWidth = parseFloat(canvas.style.width);
            if (!(Math.abs(appliedWidth - width) <= 0.01)) {
                return;
            }
            if (narrow) {
                const held = width === narrow.width ? narrow : wide;
                if (held.width === width && held.height === height) {
                    return;
                }
                reset();
            }

            const previousGutter = gutter;
            gutter = viewportWidth - documentElement.clientWidth;
            if (gutter !== 0) {
                return;
            }

            if (
                wide &&
                previousGutter > 0 &&
                wide.height > height &&
                Math.abs(wide.width - width - previousGutter) < 1
            ) {
                // The scrollbar narrowed the canvas enough to make it fit.
                // Keep the wider layout's height in flow so the scrollbar
                // stays visible and the narrower layout can settle.
                wrapper.style.minBlockSize = `${wide.height}px`;
                narrow = { width, height };
                defaultView.addEventListener("resize", checkViewport);
            } else {
                wide = { width, height };
            }
        },
        finalize: reset,
    };
}

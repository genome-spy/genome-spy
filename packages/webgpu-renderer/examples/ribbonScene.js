import { createExampleRenderer, setupResize } from "./utils.js";
import { ribbonMark } from "../src/marks/ribbon.js";
import { linearScale } from "../src/scales/linear.js";

/** A split flow, a twist and a taper with retained paint and shape updates.
 * @param {HTMLCanvasElement} canvas
 * @param {{linkShape?: "diagonal"|"line", opacity?: number}} args
 */
export default async function runRibbonScene(canvas, args = {}) {
    const renderer = await createExampleRenderer(canvas);
    /** @param {number[]} values */
    const position = (values) => ({
        data: new Float32Array(values),
        scale: linearScale({ domain: [0, 1] }),
    });
    const mark = renderer.createMark(ribbonMark, {
        channels: {
            x: position([0, 0, 0, 0]),
            x2: position([1, 1, 1, 1]),
            y: position([0.05, 0.2, 0.45, 0.78]),
            yEnd: position([0.2, 0.3, 0.65, 0.94]),
            y2: position([0.12, 0.35, 0.8, 0.54]),
            y2End: position([0.27, 0.45, 0.57, 0.54]),
            fill: {
                data: new Float32Array([
                    0.1, 0.37, 0.78, 1, 0.1, 0.65, 0.6, 1, 0.85, 0.36, 0.08, 1,
                    0.47, 0.32, 0.75, 1,
                ]),
            },
            opacity: { value: 0.65, dynamic: true },
        },
    });
    const cleanupResize = setupResize(canvas, renderer, ({ width, height }) => {
        for (const channel of ["x", "x2"])
            mark.scales[channel].setRange([30, Math.max(30, width - 30)]);
        for (const channel of ["y", "yEnd", "y2", "y2End"])
            mark.scales[channel].setRange([20, Math.max(20, height - 20)]);
    });
    /** @param {typeof args} next */
    const update = (next) => {
        mark.properties.linkShape.set(next.linkShape ?? "diagonal");
        mark.values.opacity.set(next.opacity ?? 0.65);
        renderer.render();
    };
    update(args);
    return {
        update,
        cleanup: () => {
            cleanupResize();
            renderer.destroy();
        },
    };
}

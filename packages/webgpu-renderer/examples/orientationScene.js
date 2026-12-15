import { createExampleRenderer, setupResize } from "./utils.js";
import { pointMark } from "../src/marks/point.js";
import { linearScale } from "../src/scales/linear.js";

/**
 * Reuse a sequence of direction markers in two perpendicular panels.
 * @param {HTMLCanvasElement} canvas
 * @returns {Promise<() => void>}
 */
export default async function runOrientationScene(canvas) {
    const renderer = await createExampleRenderer(canvas);
    const mark = renderer.createMark(pointMark, {
        shape: "triangle-right",
        channels: {
            x: {
                data: new Float32Array([0.1, 0.25, 0.4, 0.55, 0.7, 0.85]),
                type: "f32",
                scale: linearScale({ domain: [0, 1] }),
            },
            y: {
                data: new Float32Array([0.72, 0.45, 0.25, 0.5, 0.65, 0.3]),
                type: "f32",
                scale: linearScale({ domain: [0, 1] }),
            },
            size: {
                data: new Float32Array([100, 180, 270, 380, 510, 660]),
                type: "f32",
            },
            fill: { value: [0.02, 0.48, 0.52, 1] },
        },
    });
    const horizontal = { x: 0, y: 0, width: 0, height: 0 };
    const vertical = { x: 0, y: 0, width: 0, height: 0 };
    const cleanup = setupResize(
        canvas,
        renderer,
        ({ width, height }) => {
            const length = Math.min(width * 0.68, height * 0.86);
            const thickness = length * 0.28;
            horizontal.x = (width - length - thickness) / 2;
            horizontal.y = vertical.y = (height - length) / 2;
            vertical.x = horizontal.x + length;
            horizontal.width = vertical.height = length;
            horizontal.height = vertical.width = thickness;
            mark.scales.x.setRange([0, length]);
            mark.scales.y.setRange([0, thickness]);
        },
        () => ({
            draws: [
                { mark, viewport: horizontal },
                { mark, viewport: vertical, orientation: "rotate-90-ccw" },
            ],
        })
    );
    return () => {
        cleanup();
        renderer.destroy();
    };
}

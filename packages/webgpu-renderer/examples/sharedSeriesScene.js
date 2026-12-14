import { createExampleRenderer, setupResize } from "./utils.js";
import { pointMark } from "../src/marks/point.js";
import { linearScale } from "../src/scales/linear.js";

/** @param {HTMLCanvasElement} canvas */
export default async function runSharedSeriesScene(canvas) {
    const renderer = await createExampleRenderer(canvas);
    const count = 320;
    const a = Float32Array.from({ length: count }, (_, i) =>
        Math.sin(i * 0.045)
    );
    const b = a.map((x, i) => (x + Math.sin(i * 0.43)) * 0.5);
    const c = a.map((_, i) => Math.cos(i * 0.022));
    const shared = renderer.createSharedSeries({ a, b, c });
    const x = shared?.column("a") ?? a;
    const y = shared?.column("b") ?? b;
    const z = shared?.column("c") ?? c;

    const pairs = [
        [x, y],
        [x, z],
        [y, z],
        [z, y],
    ];
    const marks = pairs.map(([x, y]) =>
        renderer.createMark(pointMark, {
            shape: "circle",
            channels: {
                x: {
                    data: x,
                    type: "f32",
                    scale: linearScale({ domain: [-1, 1] }),
                },
                y: {
                    data: y,
                    type: "f32",
                    scale: linearScale({ domain: [-1, 1] }),
                },
                size: { value: 18 },
                fill: { value: [0.09, 0.54, 0.77, 0.7] },
            },
        })
    );
    shared?.release();

    let width = 0;
    let height = 0;
    const cleanupResize = setupResize(
        canvas,
        renderer,
        (size) => {
            width = size.width / 2;
            height = size.height / 2;
            for (const mark of marks) {
                mark.scales.x.setRange([12, width - 12]);
                mark.scales.y.setRange([height - 12, 12]);
            }
        },
        () => ({
            draws: marks.map((mark, i) => ({
                mark,
                viewport: {
                    x: (i % 2) * width,
                    y: Math.floor(i / 2) * height,
                    width,
                    height,
                },
            })),
        })
    );
    return () => {
        cleanupResize();
        renderer.destroy();
    };
}

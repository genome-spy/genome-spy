import { createExampleRenderer, setupResize } from "./utils.js";
import { series } from "../src/series.js";
import { rectMark } from "../src/marks/rect.js";
import { bandScale } from "../src/scales/band.js";
import { linearScale } from "../src/scales/linear.js";

/**
 * @param {HTMLCanvasElement} canvas
 * @returns {Promise<() => void>}
 */
export default async function runBarScene(canvas) {
    const renderer = await createExampleRenderer(canvas);

    const bands = {
        domain: [0, 1, 2, 3],
        paddingInner: 0.3,
        paddingOuter: 0.3,
    };
    const config = {
        channels: {
            x: {
                data: series(),
                type: "u32",
                scale: bandScale({ ...bands, band: 0 }),
            },
            x2: {
                data: series(),
                type: "u32",
                scale: bandScale({ ...bands, band: 1 }),
            },
            y: { data: series(), scale: linearScale({ domain: [0, 4] }) },
            y2: { value: 0, scale: linearScale({ domain: [0, 4] }) },
            fill: { value: [0.2, 0.45, 0.85, 1] },
        },
    };
    const layout = renderer.seriesLayout(rectMark, config);
    const worker = new Worker(new URL("./barWorker.js", import.meta.url), {
        type: "module",
    });

    let mark;
    let cleanupResize;
    worker.onmessage = ({ data }) => {
        if (mark) {
            mark.series.replace(data);
            renderer.render();
            return;
        }
        mark = renderer.createMark(rectMark, config, { series: data });
        const { scales } = mark;
        cleanupResize = setupResize(canvas, renderer, ({ width, height }) => {
            const padding = 20;
            const xRange = [padding, Math.max(padding, width - padding)];
            const yRange = [Math.max(padding, height - padding), padding];
            scales.x.setRange(xRange);
            scales.x2.setRange(xRange);
            scales.y.setRange(yRange);
            scales.y2.setRange(yRange);
        });
    };
    const update = () => worker.postMessage(layout);
    update();
    canvas.addEventListener("click", update);
    return () => {
        canvas.removeEventListener("click", update);
        worker.terminate();
        cleanupResize?.();
        renderer.destroy();
    };
}

import { test, expect } from "@playwright/test";
import { ensureWebGPU } from "./gpuTestUtils.js";

test("transferred series preserve colors and picks across updates", async ({
    page,
}) => {
    await ensureWebGPU(page);
    const result = await page.evaluate(async () => {
        const { createReadbackRenderer } =
            await import("/tests/fixtures/rgbaReadback.js");
        const { rectMark } = await import("/src/marks/rect.js");
        const { pointMark } = await import("/src/marks/point.js");
        const { linearScale } = await import("/src/scales/linear.js");
        const { series, prepareSeries } = await import("/src/series.js");
        const { renderer, renderPixels, finish } =
            await createReadbackRenderer(64);
        const scale = renderer.createSharedScale(
            linearScale({ domain: [0, 64], range: [0, 64] })
        );
        const set = renderer.createPlacementSet({
            rectangles: new Float32Array([0, 0, 1, 1]),
        });
        const config = (data) => ({
            placementIndex: { data: data.__placementIndex, type: "u32" },
            channels: {
                x: { data: data.x, scale },
                x2: { data: data.x2, scale },
                y: { value: 4, scale: undefined },
                y2: { value: 60, scale: undefined },
                uniqueId: { data: data.uniqueId },
                fill: {
                    value: [0, 0, 1, 1],
                    conditions: [
                        {
                            when: { selection: "selected", type: "single" },
                            channel: { type: "f32", data: data.fill },
                        },
                    ],
                },
            },
        });
        const data = {
            x: new Float32Array([4, 36]),
            x2: new Float32Array([28, 60]),
            uniqueId: new Uint32Array([42, 43]),
            fill: new Float32Array([1, 0, 0, 1, 1, 0, 0, 1]),
            __placementIndex: new Uint32Array(2),
        };
        const normal = renderer.createMark(rectMark, config(data));
        const deferred = config(
            Object.fromEntries(Object.keys(data).map((key) => [key, series()]))
        );
        const layout = structuredClone(
            renderer.seriesLayout(rectMark, deferred)
        );
        const transfer = (layout, arrays, count) => {
            const packet = prepareSeries(layout, arrays, count);
            return structuredClone(packet, { transfer: packet.transferables });
        };
        const first = transfer(layout, data);
        const prepared = renderer.createMark(rectMark, deferred, {
            series: first,
        });
        first.transferables[0].transfer();
        const read = async (mark) => {
            mark.selections.selected.set(42);
            const pixels = await renderPixels(
                mark,
                [
                    [16, 32],
                    [48, 32],
                ],
                { set }
            );
            return {
                pixels,
                ids: [await renderer.pick(16, 32), await renderer.pick(48, 32)],
            };
        };
        const reference = await read(normal);
        const initial = await read(prepared);
        let rejected = false;
        try {
            prepared.series.replace(first);
        } catch {
            rejected = true;
        }
        const retained = await read(prepared);
        scale.update({ domain: [32, 96] });
        const panned = await renderer.pick(16, 32);

        // Keep the large backing buffer when shrinking the separate point paint region.
        const pointConfig = {
            channels: {
                x: { type: "f32", data: series(), scale },
                y: { value: 32, scale: undefined },
                uniqueId: { data: series() },
                size: { value: 144 },
            },
        };
        const pointLayout = renderer.seriesLayout(pointMark, pointConfig);
        const points = (n) =>
            transfer(pointLayout, {
                x: new Float32Array(n).fill(48),
                uniqueId: new Uint32Array(n).fill(n + 80),
            });
        const point = renderer.createMark(pointMark, pointConfig, {
            series: points(12),
        });
        const picks = [];
        for (const n of [1, 0, 3]) {
            point.series.replace(points(n));
            renderer.render({ draws: [{ mark: point }] });
            picks.push(await renderer.pick(16, 32));
        }
        return {
            reference,
            initial,
            rejected,
            retained,
            panned,
            picks,
            error: await finish(),
        };
    });
    expect(result.error).toBeUndefined();
    expect(result.reference.ids).toEqual([42, 43]);
    expect(result.reference.pixels).toEqual([
        [255, 0, 0, 255],
        [0, 0, 255, 255],
    ]);
    expect(result.initial).toEqual(result.reference);
    expect(result.rejected).toBe(true);
    expect(result.retained).toEqual(result.reference);
    expect(result.panned).toBe(43);
    expect(result.picks).toEqual([81, null, 83]);
});

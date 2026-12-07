/* global document */

import { expect, test } from "@playwright/test";
import { ensureWebGPU } from "./gpuTestUtils.js";

test("circle marks share packed columns across replacements and release", async ({
    page,
}) => {
    await ensureWebGPU(page);
    const result = await page.evaluate(async () => {
        const [{ createRenderer }, { pointMark }, { identityScale }] =
            await Promise.all([
                import("/src/index.js"),
                import("/src/marks/point.js"),
                import("/src/scales/identity.js"),
            ]);
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 96;
        document.body.appendChild(canvas);
        const renderer = await createRenderer(canvas);
        renderer.updateGlobals({ width: 96, height: 96, dpr: 1 });
        renderer.device.pushErrorScope("validation");

        let writes = 0;
        /** @param {number[]} values */
        const source = (values) => ({
            count: values.length,
            /** @param {Float32Array} target */
            writeTo(target) {
                writes++;
                target.set(values);
                return undefined;
            },
        });
        /** @param {number[]} x @param {number[]} y @param {number[]} categories */
        const shared = (x, y, categories) =>
            renderer.createSharedSeries({
                x: source(x),
                y: Float32Array.from(y),
                category: Uint8Array.from(categories),
            });
        const initial = shared([18, 38, 58], [24, 44, 64], [0, 2, 3]);
        const scale = identityScale();
        const id = Uint32Array.of(101, 102, 103);
        /** @param {"x" | "y"} name @param {number} y */
        const config = (name, y) => ({
            shape: /** @type {const} */ ("circle"),
            channels: {
                x: {
                    data: initial.column(name),
                    type: /** @type {const} */ ("f32"),
                    scale,
                },
                y: { value: y, scale },
                uniqueId: { data: id, type: /** @type {const} */ ("u32") },
                size: { value: 64 },
            },
            inputs: {
                category: {
                    data: initial.column("category"),
                    type: /** @type {const} */ ("u32"),
                },
            },
            scalarSlots: {
                minimum: { value: 2, type: /** @type {const} */ ("u32") },
            },
            visibleWhen: {
                compare: /** @type {const} */ (">="),
                left: { input: "category" },
                right: { slot: "minimum" },
            },
        });
        const first = renderer.createMark(pointMark, config("x", 26));
        const second = renderer.createMark(pointMark, config("y", 66));
        renderer.render();
        const picks = [
            await renderer.pick(18, 26),
            await renderer.pick(38, 26),
            await renderer.pick(44, 66),
            await renderer.pick(64, 66),
        ];
        const initialWrites = writes;
        const lateConfig = config("x", 10);
        const oldY = initial.column("y");
        const oldCategory = initial.column("category");
        initial.release();
        let retired = false;
        try {
            renderer.createMark(pointMark, lateConfig);
        } catch (error) {
            retired = /released/i.test(String(error));
        }

        renderer.destroyMark(first.markId);
        second.series.replace({
            x: oldY,
            category: oldCategory,
            uniqueId: Uint32Array.of(201, 202, 203),
        });
        renderer.render();
        picks.push(await renderer.pick(44, 66));

        const bad = renderer.createSharedSeries({
            x: { count: 3, writeTo: () => Promise.resolve() },
            y: Float32Array.of(10, 30, 50),
            category: Uint8Array.of(2, 2, 2),
        });
        let failed = false;
        try {
            second.series.replace({
                x: bad.column("y"),
                category: bad.column("category"),
                uniqueId: id,
            });
        } catch (error) {
            failed = /synchronous/i.test(String(error));
        }
        bad.release();
        renderer.render();
        picks.push(await renderer.pick(44, 66));

        for (const [coordinates, ids] of [
            [[16, 36, 56, 76, 86], Uint32Array.of(301, 302, 303, 304, 305)],
            [[56], Uint32Array.of(401)],
        ]) {
            const next = shared(
                coordinates,
                coordinates,
                coordinates.map(() => 2)
            );
            second.series.replace({
                x: next.column("y"),
                category: next.column("category"),
                uniqueId: ids,
            });
            next.release();
            renderer.render();
            picks.push(await renderer.pick(56, 66));
        }

        const validation = (await renderer.device.popErrorScope())?.message;
        renderer.destroy();
        return { picks, writes, initialWrites, retired, failed, validation };
    });

    expect(result).toEqual({
        picks: [null, 102, 102, 103, 202, 202, 303, 401],
        writes: 3,
        initialWrites: 1,
        retired: true,
        failed: true,
        validation: undefined,
    });
});

test("replays an immutable writer on a new renderer after device loss", async ({
    page,
}) => {
    await ensureWebGPU(page);
    const result = await page.evaluate(async () => {
        const [{ createRenderer }, { pointMark }, { identityScale }] =
            await Promise.all([
                import("/src/index.js"),
                import("/src/marks/point.js"),
                import("/src/scales/identity.js"),
            ]);
        const makeRenderer = async () => {
            const canvas = document.createElement("canvas");
            canvas.width = canvas.height = 64;
            document.body.appendChild(canvas);
            const renderer = await createRenderer(canvas);
            renderer.updateGlobals({ width: 64, height: 64, dpr: 1 });
            return renderer;
        };
        const renderer = await makeRenderer();
        let writes = 0;
        const inputs = {
            x: {
                count: 1,
                /** @param {Float32Array} target */
                writeTo(target) {
                    writes++;
                    target[0] = 32;
                    return undefined;
                },
            },
        };
        const group = renderer.createSharedSeries(inputs);
        const old = group.column("x");
        /** @param {import("../src/index.js").SharedSeriesColumn} data */
        const config = (data) => ({
            shape: /** @type {const} */ ("circle"),
            channels: {
                x: {
                    data,
                    type: /** @type {const} */ ("f32"),
                    scale: identityScale(),
                },
                y: { value: 32, scale: identityScale() },
                size: { value: 64 },
                uniqueId: { value: 19, type: /** @type {const} */ ("u32") },
            },
        });
        renderer.createMark(pointMark, config(old));
        renderer.render();
        const original = await renderer.pick(32, 32);
        const lost = renderer.device.lost;
        renderer.device.destroy();
        await lost;
        let stale = false;
        try {
            group.column("x");
        } catch (error) {
            stale = /device was lost/i.test(String(error));
        }

        const fresh = await makeRenderer();
        let foreign = false;
        try {
            fresh.createMark(pointMark, config(old));
        } catch (error) {
            foreign = /different renderer/i.test(String(error));
        }
        renderer.destroy();
        const replay = fresh.createSharedSeries(inputs);
        fresh.createMark(pointMark, config(replay.column("x")));
        fresh.render();
        const restored = await fresh.pick(32, 32);
        fresh.destroy();
        return { original, restored, writes, stale, foreign };
    });

    expect(result).toEqual({
        original: 19,
        restored: 19,
        writes: 2,
        stale: true,
        foreign: true,
    });
});

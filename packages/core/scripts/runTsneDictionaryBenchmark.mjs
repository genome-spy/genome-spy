import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { tableFromIPC } from "@uwdata/flechette";
import { chromium } from "playwright";

const { values } = parseArgs({
    options: {
        arrow: { type: "string" },
        spec: {
            type: "string",
            default: "private/website-examples/tSNE/tsne.json",
        },
        server: { type: "string", default: "http://127.0.0.1:8080" },
        arms: { type: "string", default: "baseline" },
        renderers: { type: "string", default: "webgpu,webgl" },
        runs: { type: "string", default: "5" },
        output: { type: "string" },
        profile: { type: "boolean" },
        memory: { type: "boolean" },
        headless: { type: "boolean" },
    },
});
assert(values.arrow && values.output, "Specify --arrow and --output.");
const arms = values.arms.split(",");
const renderers = values.renderers.split(",");
const runs = Number(values.runs);
assert(Number.isInteger(runs) && runs > 0, "--runs must be positive.");
assert(
    !(values.profile && values.memory),
    "Collect profiles and memory separately."
);

const ipc = await readFile(values.arrow);
const table = tableFromIPC(Uint8Array.from(ipc));
const [x, y, sample] = ["x", "y", "sample"].map((name) =>
    table.getChild(name).toArray()
);
const labels = Array.from(new Set(sample)).sort();
const ranges = [0.75, 3, 9].map((size) => ({
    x: [-size, size],
    y: [-size, size],
}));
const expected = ranges.map(({ x: [x0, x1], y: [y0, y1] }) => {
    const counts = new Map();
    for (let i = 0; i < table.numRows; i++) {
        if (x0 <= x[i] && x[i] <= x1 && y0 <= y[i] && y[i] <= y1) {
            counts.set(sample[i], (counts.get(sample[i]) ?? 0) + 1);
        }
    }
    return Object.fromEntries(counts);
});

const original = JSON.parse(await readFile(values.spec, "utf8"));
const spec = {
    data: {
        url: "/tsne-dictionary-benchmark.arrow",
        format: { type: "arrow" },
    },
    params: [{ name: "brush" }],
    resolve: { scale: { x: "independent", y: "independent" } },
    vconcat: [
        {
            name: "points",
            width: 800,
            height: 430,
            params: [
                {
                    name: "brush",
                    select: {
                        type: "interval",
                        encodings: ["x", "y"],
                        extent: "view",
                    },
                    push: "outer",
                },
            ],
            mark: original.layer[0].mark,
            encoding: { ...original.encoding, ...original.layer[0].encoding },
        },
        {
            name: "sampleCounts",
            width: 800,
            height: 160,
            transform: [
                {
                    type: "filter",
                    param: "brush",
                    fields: { x: "x", y: "y" },
                    empty: false,
                },
                { type: "aggregate", groupby: ["sample"] },
            ],
            mark: "rect",
            encoding: {
                x: {
                    field: "sample",
                    type: "nominal",
                    scale: { type: "band", domain: labels },
                },
                y: { field: "count", type: "quantitative" },
            },
        },
    ],
};

async function run(browser, arm, renderer, round) {
    const page = await browser.newPage({
        viewport: { width: 1200, height: 800 },
    });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const origin = new URL(values.server).origin;
    const script = await page.context().newCDPSession(page);
    let memoryPoll;
    let polling = true;
    const memory = { usedSize: 0, backingStorageSize: 0, combined: 0 };
    try {
        await page.route(origin + "/tsne-dictionary-benchmark", (route) =>
            route.fulfill({
                contentType: "text/html",
                body: '<!doctype html><div id="plot"></div>',
            })
        );
        await page.route(origin + "/tsne-dictionary-benchmark.arrow", (route) =>
            route.fulfill({
                contentType: "application/octet-stream",
                body: ipc,
            })
        );
        await installControls(page, arm);
        await page.goto(origin + "/tsne-dictionary-benchmark");
        await page.evaluate(
            async ({ renderer, spec }) => {
                const [
                    { embed },
                    { Graph },
                    { default: Readout },
                    { startPerformanceProfiler },
                ] = await Promise.all([
                    import("/index.js"),
                    import("/data/columnar/graph.js"),
                    import("/data/columnarReadout.js"),
                    import("/debug/performanceProfiler.js"),
                ]);
                const profiler = startPerformanceProfiler();
                const time = (name, call) => {
                    const start = performance.now();
                    try {
                        return call();
                    } finally {
                        profiler.addPhase(name, performance.now() - start);
                    }
                };
                const transform = Graph.prototype.transform;
                Graph.prototype.transform = function (
                    input,
                    operator,
                    bindings
                ) {
                    if (
                        operator.name === "aggregate" ||
                        /filter/i.test(operator.name)
                    ) {
                        const original = operator.run;
                        operator.run = (...args) =>
                            time(operator.name, () => original(...args));
                    }
                    return transform.call(this, input, operator, bindings);
                };
                const getDomain = Readout.prototype.getDomain;
                Readout.prototype.getDomain = function (...args) {
                    return time("domain." + args[1], () =>
                        getDomain.apply(this, args)
                    );
                };
                let queue;
                if (renderer === "webgpu") {
                    const submit = GPUQueue.prototype.submit;
                    GPUQueue.prototype.submit = function (...args) {
                        queue = this;
                        return submit.apply(this, args);
                    };
                }
                const frame = () =>
                    new Promise((next) => requestAnimationFrame(next));
                const finish = async () => {
                    // A callback in the following frame runs after the render request.
                    await frame();
                    if (renderer === "webgpu") {
                        if (!queue)
                            throw new Error(
                                "WebGPU has not submitted a frame."
                            );
                        await queue.onSubmittedWorkDone();
                    } else {
                        document
                            .querySelector("canvas")
                            .getContext("webgl2")
                            .finish();
                    }
                };
                const errors = [];
                let api, points, counts;
                window.startTsne = async () => {
                    profiler.reset();
                    const start = performance.now();
                    api = await embed("#plot", spec, {
                        renderer,
                        onError: (error) => errors.push(String(error)),
                    });
                    await api.awaitVisibleLazyData(AbortSignal.timeout(10000));
                    const root = api.debug.getViewRoot();
                    points = root.findDescendantByName("points");
                    counts = root
                        .findDescendantByName("sampleCounts")
                        .getDataReadout();
                    await finish();
                    return {
                        duration: performance.now() - start,
                        phases: profiler.snapshot().phaseTotals,
                        rows: points.getDataReadout().getItemCount(),
                        domain: points.getScaleResolution("color").getDomain(),
                        clearRows: counts.getItemCount(),
                        errors: [
                            ...errors,
                            ...api.dataLoading
                                .getSnapshot()
                                .filter((entry) => entry.status === "error"),
                        ],
                    };
                };
                window.brushTsne = async (intervals) => {
                    const previous = counts.dataRevision;
                    profiler.reset();
                    const start = performance.now();
                    points.paramRuntime.setValue("brush", {
                        type: "interval",
                        intervals,
                    });
                    await finish();
                    if (counts.dataRevision === previous)
                        throw new Error("Brush did not publish a new summary.");
                    return {
                        duration: performance.now() - start,
                        phases: profiler.snapshot().phaseTotals,
                        counts: Object.fromEntries(
                            Array.from(counts.getData(), (row) => [
                                row.sample,
                                row.count,
                            ])
                        ),
                    };
                };
            },
            { renderer, spec }
        );

        if (values.profile)
            await script
                .send("Profiler.enable")
                .then(() => script.send("Profiler.start"));
        if (values.memory) {
            memoryPoll = (async () => {
                while (polling) {
                    const usage = await script.send("Runtime.getHeapUsage");
                    memory.usedSize = Math.max(memory.usedSize, usage.usedSize);
                    memory.backingStorageSize = Math.max(
                        memory.backingStorageSize,
                        usage.backingStorageSize ?? 0
                    );
                    memory.combined = Math.max(
                        memory.combined,
                        usage.usedSize + (usage.backingStorageSize ?? 0)
                    );
                    await new Promise((next) => setTimeout(next, 10));
                }
            })();
        }
        const startup = await page.evaluate(() => window.startTsne());
        if (values.profile) {
            const { profile } = await script.send("Profiler.stop");
            await writeFile(
                values.output + `.${renderer}.${arm}.startup.cpuprofile`,
                JSON.stringify(profile)
            );
            await script.send("Profiler.start");
        }
        assert.equal(startup.rows, table.numRows);
        assert.equal(startup.clearRows, 0);
        assert.deepEqual(startup.errors, []);
        const brush = [];
        for (let i = 0; i < 5; i++) {
            for (const [j, rectangle] of ranges.entries()) {
                const measured = await page.evaluate(
                    (rect) => window.brushTsne(rect),
                    rectangle
                );
                assert.deepEqual(measured.counts, expected[j]);
                if (i > 0) brush.push({ rectangle: j, ...measured });
            }
        }
        const cleared = await page.evaluate(() =>
            window.brushTsne({ x: null, y: null })
        );
        assert.deepEqual(cleared.counts, {});
        assert.deepEqual(errors, []);
        if (values.profile) {
            const { profile } = await script.send("Profiler.stop");
            await writeFile(
                values.output + `.${renderer}.${arm}.brush.cpuprofile`,
                JSON.stringify(profile)
            );
        }
        return {
            arm,
            renderer,
            round,
            startup,
            brush,
            memory: values.memory ? memory : undefined,
        };
    } finally {
        polling = false;
        await memoryPoll;
        await page.close();
    }
}

async function installControls(_page, arm) {
    assert.equal(arm, "baseline");
}

const browser = await chromium.launch({
    channel: "chrome",
    headless: values.headless ?? false,
    args: [
        "--enable-unsafe-webgpu",
        "--ignore-gpu-blocklist",
        ...(process.platform === "darwin" ? ["--use-angle=metal"] : []),
    ],
});
const results = [];
try {
    for (const renderer of renderers) {
        for (
            let round = values.profile || values.memory ? 0 : -1;
            round < runs;
            round++
        ) {
            for (const arm of round % 2 === 0 ? arms : arms.toReversed()) {
                const row = await run(browser, arm, renderer, round);
                console.log(
                    JSON.stringify({
                        renderer,
                        arm,
                        round,
                        startup: row.startup.duration,
                    })
                );
                if (round >= 0) results.push(row);
            }
        }
    }
} finally {
    await writeFile(
        values.output,
        JSON.stringify(
            {
                browser: browser.version(),
                rows: table.numRows,
                ranges,
                results,
            },
            null,
            2
        )
    );
    await browser.close();
}

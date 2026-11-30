/* global AbortSignal, console, document, GPUAdapter, GPUQueue, performance, process, requestAnimationFrame, setTimeout, URL, window */

import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { dirname, relative } from "node:path";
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
        arms: {
            type: "string",
            default: "baseline,decoded-batches,preserved,count",
        },
        renderers: { type: "string", default: "webgpu,webgl" },
        runs: { type: "string", default: "5" },
        output: { type: "string" },
        profile: { type: "boolean" },
        memory: { type: "boolean" },
        headless: { type: "boolean" },
        example: { type: "string" },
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
const domain = Array.from(new Set(sample));
const labels = domain.toSorted();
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
    resolve: { scale: { x: "independent", y: "independent", color: "shared" } },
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
                y: {
                    field: "count",
                    type: "quantitative",
                    scale: { clamp: true },
                },
                color: {
                    field: "sample",
                    type: "nominal",
                    domainInert: true,
                    legend: null,
                },
            },
        },
    ],
};

if (values.example) {
    await writeFile(
        values.example,
        JSON.stringify(
            {
                ...spec,
                data: {
                    ...spec.data,
                    url: relative(dirname(values.example), values.arrow),
                },
            },
            null,
            2
        ) + "\n"
    );
}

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
    const emptyPeak = () => ({
        usedSize: 0,
        backingStorageSize: 0,
        combined: 0,
    });
    const memory = { startup: emptyPeak(), brush: emptyPeak() };
    let memoryPhase = "startup";
    const sampleMemory = async () => {
        const peak = memory[memoryPhase];
        const usage = await script.send("Runtime.getHeapUsage");
        const backingStorageSize = usage.backingStorageSize ?? 0;
        peak.usedSize = Math.max(peak.usedSize, usage.usedSize);
        peak.backingStorageSize = Math.max(
            peak.backingStorageSize,
            backingStorageSize
        );
        peak.combined = Math.max(
            peak.combined,
            usage.usedSize + backingStorageSize
        );
    };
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
                const [{ embed }, { startPerformanceProfiler }] =
                    await Promise.all([
                        import("/index.js"),
                        import("/debug/performanceProfiler.js"),
                    ]);
                const profiler = startPerformanceProfiler();
                let queue, adapter;
                if (renderer === "webgpu") {
                    const requestDevice = GPUAdapter.prototype.requestDevice;
                    GPUAdapter.prototype.requestDevice = function (...args) {
                        const { vendor, architecture } = this.info;
                        adapter = { vendor, architecture };
                        return requestDevice.apply(this, args);
                    };
                    const submit = GPUQueue.prototype.submit;
                    GPUQueue.prototype.submit = function (...args) {
                        queue = this;
                        return submit.apply(this, args);
                    };
                }
                const frame = () =>
                    new Promise((next) => requestAnimationFrame(next));
                const fence = async () => {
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
                const finish = async () => {
                    await frame();
                    await fence();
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
                    const bars = root.findDescendantByName("sampleCounts");
                    counts = bars.getDataReadout();
                    await finish();
                    const duration = performance.now() - start;
                    if (
                        bars.getScaleResolution("color") !==
                        points.getScaleResolution("color")
                    ) {
                        throw new Error(
                            "The scatterplot and bars must share the sample color scale."
                        );
                    }
                    if (!bars.getScaleResolution("y").getScale().clamp()) {
                        throw new Error(
                            "The sample count scale must clamp values."
                        );
                    }
                    if (renderer === "webgl") {
                        const gl = document
                            .querySelector("canvas")
                            .getContext("webgl2");
                        const info = gl.getExtension(
                            "WEBGL_debug_renderer_info"
                        );
                        if (info)
                            adapter = gl.getParameter(
                                info.UNMASKED_RENDERER_WEBGL
                            );
                    }
                    const pointReadout = points.getDataReadout();
                    const { __uniqueId } = pointReadout.snapshot.readRow(0);
                    return {
                        duration,
                        phases: profiler.snapshot().phaseTotals,
                        rows: pointReadout.getItemCount(),
                        domain: points.getScaleResolution("color").getDomain(),
                        firstPoint:
                            pointReadout.findDatumByUniqueId(__uniqueId),
                        adapter,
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
                    const deadline = start + 10000;
                    while (
                        !profiler
                            .snapshot()
                            .frames.some((entry) => entry.kind === "render")
                    ) {
                        if (performance.now() > deadline)
                            throw new Error(
                                "Brush did not render a new frame."
                            );
                        await frame();
                    }
                    await fence();
                    if (counts.dataRevision === previous)
                        throw new Error("Brush did not publish a new summary.");
                    return {
                        duration: performance.now() - start,
                        phases: profiler.snapshot().phaseTotals,
                        buffers:
                            globalThis[
                                Symbol.for("genome-spy.tsne-brush-buffers")
                            ],
                        counts: Object.fromEntries(
                            Array.from(counts.getData(), (row) => [
                                row.sample,
                                row.count,
                            ])
                        ),
                    };
                };
                window.smokeTsne = async () => {
                    await finish();
                    const { left, top } = document
                        .querySelector("canvas")
                        .getBoundingClientRect();
                    const { x, y, width, height } = points.coords;
                    return { left: left + x, top: top + y, width, height };
                };
                window.smokeTsneCounts = async () => {
                    await finish();
                    return counts.getItemCount();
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
                    await sampleMemory();
                    await new Promise((next) => setTimeout(next, 10));
                }
            })();
        }
        const startup = await page.evaluate(() => window.startTsne());
        if (values.memory) {
            await sampleMemory();
            memoryPhase = "brush";
        }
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
        assert.deepEqual(startup.domain, domain);
        assert.equal(startup.firstPoint.sample, sample[0]);
        assert.equal(startup.firstPoint.x, x[0]);
        assert.equal(startup.firstPoint.y, y[0]);
        assert(
            Number.isFinite(startup.phases["domain.nominal"]),
            "Missing nominal domain timing."
        );
        assert(
            Number.isFinite(
                startup.phases[
                    renderer === "webgpu"
                        ? "seriesExtraction.fill"
                        : "pointGeometry"
                ]
            ),
            "Missing point preparation timing."
        );
        assert.deepEqual(startup.errors, []);
        const brush = [];
        for (let i = 0; i < 5; i++) {
            for (const [j, rectangle] of ranges.entries()) {
                const measured = await page.evaluate(
                    (rect) => window.brushTsne(rect),
                    rectangle
                );
                assert.deepEqual(measured.counts, expected[j]);
                if (values.memory) {
                    assert.equal(
                        measured.buffers?.selectedRows,
                        Object.values(expected[j]).reduce((a, b) => a + b, 0)
                    );
                }
                assert(
                    Number.isFinite(measured.phases.filter) &&
                        Number.isFinite(measured.phases.aggregate),
                    "Missing brush transform timings."
                );
                if (i > 0) brush.push({ rectangle: j, ...measured });
            }
        }
        const cleared = await page.evaluate(() =>
            window.brushTsne({ x: null, y: null })
        );
        assert.deepEqual(cleared.counts, {});
        if (round < 0 && (arm === "count" || arms.length === 1)) {
            const { left, top, width, height } = await page.evaluate(() =>
                window.smokeTsne()
            );
            await page.keyboard.down("Shift");
            await page.mouse.move(left + width * 0.35, top + height * 0.35);
            await page.mouse.down();
            await page.mouse.move(left + width * 0.65, top + height * 0.65, {
                steps: 3,
            });
            await page.mouse.up();
            await page.keyboard.up("Shift");
            assert(
                (await page.evaluate(() => window.smokeTsneCounts())) > 0,
                "Pointer brush should draw sample bars."
            );
        }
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

function measureBrushBuffers(input, output) {
    const sourceBuffers = new Set();
    let sourceViewBytes = 0;
    let sourceArrayEntries = 0;
    for (const { blocks } of input) {
        for (const { columns } of blocks) {
            for (const column of Object.values(columns)) {
                const lanes =
                    column.kind === "dictionary"
                        ? [column.codes, column.validity]
                        : [column];
                for (const lane of lanes) {
                    if (ArrayBuffer.isView(lane)) {
                        sourceBuffers.add(lane.buffer);
                        sourceViewBytes += lane.byteLength;
                    } else if (Array.isArray(lane)) {
                        sourceArrayEntries += lane.length;
                    }
                }
            }
        }
    }

    const selectionBuffers = new Set();
    let selectedRows = 0;
    let selectionViewBytes = 0;
    for (const { blocks } of output) {
        for (const { length, selection } of blocks) {
            selectedRows += selection?.length ?? length;
            if (selection) {
                selectionBuffers.add(selection.buffer);
                selectionViewBytes += selection.byteLength;
            }
        }
    }

    const backingBytes = (buffers) =>
        Array.from(buffers).reduce(
            (size, buffer) => size + buffer.byteLength,
            0
        );
    return {
        selectedRows,
        sourceViewBytes,
        sourceBackingBytes: backingBytes(sourceBuffers),
        sourceArrayEntries,
        selectionViewBytes,
        selectionBackingBytes: backingBytes(selectionBuffers),
    };
}

async function installControls(page, arm) {
    assert(
        ["baseline", "decoded-batches", "preserved", "count"].includes(arm),
        arm
    );
    const override = async (suffix, replace) => {
        await page.route(
            (url) => url.pathname.endsWith(suffix),
            async (route) => {
                const response = await route.fetch();
                const before = await response.text();
                const body = replace(before);
                assert.notEqual(body, before, `Failed to instrument ${suffix}`);
                await route.fulfill({ response, body });
            }
        );
    };
    // Instrument the modules loaded by the engine so Vite module aliases
    // cannot leave a separately imported class detached from the probe.
    const phase = (name) =>
        `globalThis[Symbol.for("genome-spy.performance-profiler")]?.addPhase(${name}, performance.now() - start);`;
    await override(
        "/data/columnar/graph.js",
        (source) =>
            source +
            `
        ${values.memory ? measureBrushBuffers.toString() : ""}
        const originalTransform = Graph.prototype.transform;
        Graph.prototype.transform = function(input, operator, bindings) {
            if (operator.name === "filter" || operator.name === "aggregate") {
                const run = operator.run;
                operator = { ...operator, run(...args) {
                    const start = performance.now();
                    let output;
                    try { output = run(...args); } finally { ${phase("operator.name")} }
                    ${
                        values.memory
                            ? `if (operator.name === "filter" && args[0].some(({ blocks }) =>
                            blocks.some(({ columns }) => columns.x && columns.y && columns.sample)
                        )) {
                            globalThis[Symbol.for("genome-spy.tsne-brush-buffers")] = measureBrushBuffers(args[0], output);
                        }`
                            : ""
                    }
                    return output;
                }};
            }
            return originalTransform.call(this, input, operator, bindings);
        };`
    );
    await override(
        "/data/columnarReadout.js",
        (source) =>
            source +
            `
        const originalGetDomain = ColumnarReadout.prototype.getDomain;
        ColumnarReadout.prototype.getDomain = function(...args) {
            const start = performance.now();
            try { return originalGetDomain.apply(this, args); }
            finally { ${phase('"domain." + args[1]')} }
        };`
    );
    await override(
        "/rendering/webgl/gl/dataToVertices.js",
        (source) =>
            source +
            `
        const originalAddReadout = GeometryBuilder.prototype.addReadout;
        GeometryBuilder.prototype.addReadout = function(readout, ...args) {
            if (readout.getItemCount() <= 1000000) return originalAddReadout.call(this, readout, ...args);
            const start = performance.now();
            try { return originalAddReadout.call(this, readout, ...args); }
            finally { ${phase('"pointGeometry"')} }
        };`
    );
    await override("/data/formats/arrowRead.js", (source) => {
        if (arm === "baseline") {
            const anchor = "return readDictionaryBatches(table);";
            assert(source.includes(anchor), "Missing Arrow baseline control.");
            source = source.replace(
                anchor,
                "/* Decode one table as in the baseline. */"
            );
        } else if (arm === "decoded-batches") {
            const anchor = "if (isStringDictionary(column.type))";
            assert(source.includes(anchor), "Missing Arrow batch control.");
            source = source.replace(anchor, "if (false)");
        }
        const fn = "export function readArrowColumns(";
        assert(source.includes(fn), "Missing Arrow timing hook.");
        return (
            source.replace(fn, "function readArrowColumnsImpl(") +
            `\nexport function readArrowColumns(buffer) {
            const start = performance.now();
            try { return readArrowColumnsImpl(buffer); }
            finally { globalThis[Symbol.for("genome-spy.performance-profiler")].addPhase("arrow", performance.now() - start); }
        }`
        );
    });
    if (arm === "preserved") {
        await override("/data/columnar/transforms/aggregate.js", (source) =>
            source.replace(
                "const dictionaryCount =",
                "const dictionaryCount = false &&"
            )
        );
    }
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
                platform: process.platform,
                arch: process.arch,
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

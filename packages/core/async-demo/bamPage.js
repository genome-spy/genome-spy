/* global document, Worker, URL, location, performance */
import { GenomeSpy, icon, favIcon } from "../src/index.js";
import { recipe, controls, projections } from "./bamPileupSpec.js";
import { createScheduler } from "./bamWindow.js";
import {
    bamSpec,
    bindOutputs,
    detail,
    extent,
    watchDemand,
} from "./bamView.js";
import { buffers } from "./bamGraph.js";
import pileup from "../../../examples/core/lazy-data/na12878-ont-pileup.json" with { type: "json" };

/** @typedef {import("./bamReader.js").WindowResult} WindowResult */
/** @param {string} id */
const el = (id) => document.getElementById(id);
const mode = /** @type {HTMLSelectElement} */ (el("mode"));
const source = /** @type {HTMLSelectElement} */ (el("source"));
const quality = /** @type {HTMLInputElement} */ (el("quality"));
const local = new URL(
    "/private/long-reads/na12878-ont-hla-32450001-32750000.bam",
    location.href
);

el("icon").setAttribute("src", icon);
document.querySelector('link[rel="icon"]').setAttribute("href", favIcon);

class BamDemo extends GenomeSpy {
    /** @type {(ms:number)=>void} */
    submitted;

    refreshHover = false;

    /** @param {number} [timestamp] */
    renderAll(timestamp) {
        const start = performance.now();
        super.renderAll(timestamp);
        const done = this.submitted;
        this.submitted = undefined;
        done?.(performance.now() - start);
        if (this.refreshHover) {
            this.refreshHover = false;
            // Re-pick a stationary pointer against the newly drawn reads.
            this.viewRoot.context.suspendHoverTracking();
            this.viewRoot.context.resumeHoverTracking();
        }
    }
}

/** @param {unknown} reason */
function report(reason) {
    el("error").textContent = String(reason);
    el("status").textContent = "Failed";
    el("status").removeAttribute("data-busy");
    return true;
}

/** @param {string} id @param {number} ms */
function timing(id, ms) {
    el(id).textContent = ms.toFixed(1) + " ms";
}

const urlParams = new URL(location.href).searchParams;
const full = urlParams.has("pileup");
const toggle = new URL(location.href);

if (full) toggle.searchParams.delete("pileup");
else toggle.searchParams.set("pileup", "");
el("switch").setAttribute("href", toggle.href);
if (full) {
    el("switch").textContent = "Simple viewport →";
    document.querySelector("h1").textContent = document.title =
        "Long-read pileup";
    el("settings").hidden = false;
    el("overview").hidden = false;
    el("legend").textContent =
        "Depth counts aligned bases. Zoom in to inspect mismatches and clipped bases. Reads may extend beyond the displayed window. Depth is incomplete outside it.";
}
if (urlParams.has("webgpu"))
    await import("../src/rendering/webgpu/register.js");
const demo = new BamDemo(el("plot"), full ? recipe.host : bamSpec(), {
    onError: report,
    inputBindingContainer: el("bindings"),
    renderer: urlParams.has("webgpu") ? "webgpu" : "webgl",
});

/** @param {import("../src/view/view.js").default} root
 * @param {import("../src/scales/scaleResolution.js").default} scale
 */
function start(root, scale) {
    const names = full ? Array.from(projections.keys()) : ["depth", "reads"];
    const outputs = bindOutputs(root, names);
    const runtime = full
        ? root.getDescendants().find((v) => v.name === "read-alignments")
              .paramRuntime
        : root.paramRuntime;

    const inputs = full ? [...controls, "windowSize", "debounce"] : [];
    const unwatch = watchDemand(
        runtime,
        scale,
        [...inputs, "minMapq"],
        refresh
    );
    const genome = root.context.genomeStore.getGenome("hg38");
    const chromosomes = full
        ? genome.chromosomes.map(({ name, size }) => ({ name, size }))
        : undefined;
    const controller = new globalThis.AbortController();
    const { signal } = controller;
    const isLocal = source.value === "local";
    const url = isLocal ? local.href : pileup.data.lazy.url;
    const limits = isLocal
        ? [32450000, 32750000].map((pos) => genome.toContinuous("chr6", pos))
        : [0, genome.totalSize];
    const placement = mode.selectedOptions[0].text;
    const dataset = source.selectedOptions[0].text;
    const worker =
        mode.value === "worker"
            ? new Worker(new URL("./bamWorker.js", import.meta.url), {
                  type: "module",
              })
            : undefined;
    /** @type {ReturnType<typeof import("./bamReader.js").createReader>} */
    let compute;
    let jobs = 0;
    let started = 0;
    let delivery = 0;
    let cleared = false;
    const delay = /** @type {HTMLInputElement} */ (el("delay"));

    function stop() {
        controller.abort();
        unwatch();
        worker?.terminate();
        demo.submitted = undefined;
    }
    /** @param {unknown} error */
    function fail(error) {
        if (signal.aborted) return;
        stop();
        outputs.fail(error);
        resetDisplay();
        report(error);
    }
    if (worker) {
        worker.onerror = (e) => {
            e.preventDefault();
            fail(new Error(e.message));
        };
        worker.onmessageerror = () =>
            fail(new Error("Cannot read the BAM result."));
    }

    /** @param {import("./bamWindow.js").Request} request */
    async function run(request) {
        started = performance.now();
        jobs++;
        el("jobs").textContent = String(jobs);
        const { start, end } = request.region;
        const intervals = genome
            .toDiscreteChromosomeIntervals(
                genome.toChromosomalInterval([start, end])
            )
            .map(({ chrom, startPos, endPos }) => ({
                chrom,
                start: startPos,
                end: endPos,
            }));
        const query = { ...request, intervals };
        /** @type {WindowResult} */
        let result;
        if (worker) {
            result = await new Promise((resolve, reject) => {
                worker.onmessage = ({ data }) => {
                    if (data.error) reject(data.error);
                    else {
                        // The two time origins have sub-millisecond rounding.
                        delivery = Math.max(
                            0,
                            performance.timeOrigin +
                                performance.now() -
                                data.sent
                        );
                        resolve(data.result);
                    }
                };
                worker.postMessage({
                    url,
                    query,
                    chromosomes: jobs === 1 ? chromosomes : undefined,
                });
            });
        } else {
            if (!compute) {
                const { createReader } = await import("./bamReader.js");
                signal.throwIfAborted();
                compute = createReader(url, signal, chromosomes);
            }
            result = await compute(query);
        }
        if (delay.valueAsNumber)
            await new Promise((resolve) =>
                globalThis.setTimeout(resolve, delay.valueAsNumber)
            );
        return result;
    }

    /** @param {import("./bamWindow.js").Request} request @param {WindowResult} result @param {boolean} current @returns {Promise<void>} */
    function install({ region, params }, result, current) {
        const before = performance.now();
        cleared = false;
        outputs.publish(result.tables, current);
        demo.refreshHover = true;
        const installed = performance.now();
        el("shown").textContent =
            "MAPQ ≥ " +
            result.minMapq +
            (full
                ? ` · Base Q ≥ ${params.minBaseQuality} · Indels ≥ ${params.minIndelLength} bp`
                : "");
        el("interval").textContent = genome.formatInterval([
            region.start,
            region.end,
        ]);
        let rows = 0;
        for (const table of Object.values(result.tables)) rows += table.length;
        el("counts").textContent =
            `${placement} · ${dataset} · ${result.source.records} records · ${names.length} tables · ${rows.toLocaleString()} rows`;

        return new Promise((resolve) => {
            demo.submitted = (drawMs) => {
                if (cleared) return resolve(undefined);
                const end = performance.now();
                timing("load", result.source.loadMs);
                timing("pack", result.source.packMs);
                timing("compute", result.computeMs);
                timing("export", result.exportMs);
                if (worker) timing("deliver", delivery);
                else el("deliver").textContent = "—";
                timing("install", installed - before);
                timing("draw", drawMs);
                timing("total", end - started);
                el("bytes").textContent =
                    (
                        buffers(result).reduce(
                            (sum, b) => sum + b.byteLength,
                            0
                        ) / 1024
                    ).toFixed(0) + " KiB";
                resolve(undefined);
            };
        });
    }

    function resetDisplay() {
        cleared = true;
        demo.refreshHover = true;
        el("shown").textContent = "";
        el("interval").textContent = "—";
        el("counts").textContent = "No window displayed";
        for (const dd of Array.from(document.querySelectorAll("dd")))
            dd.textContent = "—";
        el("bytes").textContent = "—";
    }

    const update = createScheduler({
        run,
        install,
        signal,
        fail,
        clear() {
            const empty = { length: 0, columns: {} };
            outputs.publish(
                Object.fromEntries(names.map((name) => [name, empty]))
            );
            resetDisplay();
        },
        status(busy) {
            outputs.setPending(busy);
            const [left, right] = scale.getDomain();
            const partial = isLocal && (left < limits[0] || right > limits[1]);
            const status = el("status");
            const label = busy
                ? "Updating…"
                : partial
                  ? "Partial local coverage"
                  : "Current";
            if (status.textContent !== label) status.textContent = label;
            status.toggleAttribute("data-busy", busy || partial);
        },
    });
    function refresh() {
        const domain = scale.getDomain();
        const size = full ? runtime.findValue("windowSize") : 10000;
        const params = full
            ? Object.fromEntries(
                  controls.map((name) => [name, runtime.findValue(name)])
              )
            : {};
        const minMapq = runtime.findValue("minMapq");
        if (quality.valueAsNumber !== minMapq) quality.valueAsNumber = minMapq;
        if (el("requested").textContent !== quality.value)
            el("requested").textContent = quality.value;
        update(
            domain,
            size,
            limits,
            minMapq,
            params,
            full ? runtime.findValue("debounce") : 0
        );
        const wide = domain[1] - domain[0] > size;
        if (wide || domain[0] >= limits[1] || domain[1] <= limits[0]) {
            el("status").textContent = wide
                ? "Zoom to " + size / 1000 + " kb or closer"
                : "Outside local slice";
            el("status").removeAttribute("data-busy");
        }
    }
    quality.oninput = () => {
        root.paramRuntime.setValue("minMapq", quality.valueAsNumber);
    };
    el("error").textContent = "";
    refresh();
    return stop;
}

if (await demo.launch()) {
    const root = demo.viewRoot;
    const scale = root
        .getDescendants()
        .find((v) => v.name === "depth")
        .getScaleResolution("x");
    el("full").onclick = () => scale.zoomTo(extent);
    el("detail").onclick = () => scale.zoomTo(detail);
    /** @param {number} step */
    function pan(step) {
        const [start, end] = scale.getDomain();
        return scale.zoomTo([start + step, end + step - 1]);
    }
    el("previous").onclick = () => pan(-10000);
    el("next").onclick = () => pan(10000);
    el("overview").onclick = () =>
        scale.zoomTo(
            [32560000, 32609999].map((pos) => ({ chrom: "chr6", pos }))
        );
    el("wide").onclick = () =>
        scale.zoomTo(
            [32500000, 32649999].map((x) =>
                root.context.genomeStore
                    .getGenome("hg38")
                    .toContinuous("chr6", x)
            )
        );
    source.value = urlParams.has("local") ? "local" : "public";
    let dispose = start(root, scale);
    function restart() {
        dispose();
        dispose = start(root, scale);
    }
    el("reload").onclick = mode.onchange = source.onchange = restart;
    root.registerDisposer(() => dispose());
}

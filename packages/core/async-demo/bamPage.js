/* global document, Worker, URL, location, performance */
import { GenomeSpy, icon, favIcon } from "../src/index.js";
import { formatRange } from "../src/genome/locusFormat.js";
import { bamSpec, bindOutputs, detail, extent } from "./bamView.js";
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
el("interval").textContent = formatRange(extent[0], extent[1]);
el("icon").setAttribute("src", icon);
document.querySelector('link[rel="icon"]').setAttribute("href", favIcon);

class BamDemo extends GenomeSpy {
    /** @type {(ms:number)=>void} */
    submitted;

    /** @param {number} [timestamp] */
    renderAll(timestamp) {
        const start = performance.now();
        super.renderAll(timestamp);
        const done = this.submitted;
        this.submitted = undefined;
        done?.(performance.now() - start);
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

const demo = new BamDemo(el("plot"), bamSpec(), { onError: report });

/** Each session owns the source, execution location and all outstanding work.
 * @param {ReturnType<typeof bindOutputs>} publish
 */
function start(publish) {
    const controller = new globalThis.AbortController();
    const { signal } = controller;
    const url = source.value === "local" ? local.href : pileup.data.lazy.url;
    const placement = mode.selectedOptions[0].text;
    const dataset = source.selectedOptions[0].text;
    const worker =
        mode.value === "worker"
            ? new Worker(new URL("./bamWorker.js", import.meta.url), {
                  type: "module",
              })
            : undefined;
    /** @type {Awaited<ReturnType<typeof import("./bamReader.js").openWindow>>} */
    let compute;
    let active = false;
    let jobs = 0;
    let started = 0;

    function stop() {
        controller.abort();
        worker?.terminate();
        demo.submitted = undefined;
    }
    /** @param {unknown} error */
    function fail(error) {
        if (signal.aborted) return;
        stop();
        report(error);
    }

    /** @param {WindowResult} result @param {number} [sent] */
    function install(result, sent) {
        if (signal.aborted) return;
        const before = performance.now();
        publish(result.tables);
        const installed = performance.now();
        demo.submitted = (drawMs) => {
            const end = performance.now();
            el("shown").textContent = "MAPQ ≥ " + result.minMapq;
            el("counts").textContent =
                `${placement} · ${dataset} · ${result.source.records}` +
                " records · " +
                result.tables.reads.length.toLocaleString() +
                " aligned blocks · " +
                result.tables.depth.length.toLocaleString() +
                " depth intervals";
            el("jobs").textContent = String(jobs);
            timing("load", result.source.loadMs);
            timing("pack", result.source.packMs);
            timing("compute", result.computeMs);
            timing("export", result.exportMs);
            if (worker)
                timing("deliver", performance.timeOrigin + before - sent);
            else el("deliver").textContent = "—";
            timing("install", installed - before);
            timing("draw", drawMs);
            timing("total", end - started);
            el("bytes").textContent =
                (
                    buffers(result).reduce((sum, b) => sum + b.byteLength, 0) /
                    1024
                ).toFixed(0) + " KiB";
            active = false;
            if (quality.valueAsNumber !== result.minMapq) request();
            else {
                el("status").textContent = "Current";
                el("status").removeAttribute("data-busy");
            }
        };
    }

    if (worker) {
        worker.onmessage = ({ data }) => {
            if (data.error) return fail(data.error);
            try {
                install(data.result, data.sent);
            } catch (error) {
                fail(error);
            }
        };
        worker.onerror = (e) => {
            e.preventDefault();
            fail(new Error(e.message));
        };
        worker.onmessageerror = () =>
            fail(new Error("Cannot read the BAM result."));
    }

    /** @param {number} minMapq */
    async function run(minMapq) {
        if (worker) {
            worker.postMessage({ url: jobs === 1 ? url : undefined, minMapq });
        } else {
            if (!compute) {
                const { openWindow } = await import("./bamReader.js");
                if (signal.aborted) return;
                compute = await openWindow(url, signal);
            }
            if (!signal.aborted) install(compute(minMapq));
        }
    }

    function request() {
        if (active || signal.aborted) return;
        active = true;
        started = performance.now();
        el("status").textContent = jobs ? "Filtering…" : "Loading BAM…";
        el("status").toggleAttribute("data-busy", true);
        jobs++;
        void run(quality.valueAsNumber).catch(fail);
    }

    quality.oninput = () => {
        el("requested").textContent = quality.value;
        request();
    };
    el("error").textContent = "";
    request();
    return stop;
}

if (await demo.launch()) {
    const root = demo.viewRoot;
    const publish = bindOutputs(root);
    const scale = root
        .getDescendants()
        .find((v) => v.name === "depth")
        .getScaleResolution("x");
    el("full").onclick = () => scale.zoomTo(extent);
    el("detail").onclick = () => scale.zoomTo(detail);
    source.value = new URL(location.href).searchParams.has("local")
        ? "local"
        : "public";
    let dispose = start(publish);
    function restart() {
        dispose();
        dispose = start(publish);
    }
    el("reload").onclick = mode.onchange = source.onchange = restart;
    root.registerDisposer(() => dispose());
}

/* global document, Worker, URL, location, performance */
import { GenomeSpy, icon, favIcon } from "../src/index.js";
import { createScheduler } from "./bamWindow.js";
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

/** @param {import("../src/view/view.js").default} root
 * @param {import("../src/scales/scaleResolution.js").default} scale
 */
function start(root, scale) {
    const publish = bindOutputs(root);
    const genome = root.context.genomeStore.getGenome("hg38");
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
        worker?.terminate();
        scale.removeEventListener("domain", refresh);
        demo.submitted = undefined;
    }
    /** @param {unknown} error */
    function fail(error) {
        if (signal.aborted) return;
        stop();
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
                        delivery =
                            performance.timeOrigin +
                            performance.now() -
                            data.sent;
                        resolve(data.result);
                    }
                };
                worker.postMessage({ url, query });
            });
        } else {
            if (!compute) {
                const { createReader } = await import("./bamReader.js");
                signal.throwIfAborted();
                compute = createReader(url, signal);
            }
            result = await compute(query);
        }
        if (delay.valueAsNumber)
            await new Promise((resolve) =>
                globalThis.setTimeout(resolve, delay.valueAsNumber)
            );
        return result;
    }

    /** @param {import("./bamWindow.js").Request} request @param {WindowResult} result @returns {Promise<void>} */
    function install({ region }, result) {
        const before = performance.now();
        cleared = false;
        publish(result.tables);
        const installed = performance.now();
        return new Promise((resolve) => {
            demo.submitted = (drawMs) => {
                if (cleared) return resolve(undefined);
                const end = performance.now();
                el("shown").textContent = "MAPQ ≥ " + result.minMapq;
                el("interval").textContent = genome.formatInterval([
                    region.start,
                    region.end,
                ]);
                el("counts").textContent =
                    `${placement} · ${dataset} · ${result.source.records} records · ${result.tables.reads.length.toLocaleString()} blocks · ${result.tables.depth.length.toLocaleString()} depth intervals`;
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

    const update = createScheduler({
        run,
        install,
        signal,
        fail,
        clear() {
            cleared = true;
            const empty = { length: 0, columns: {} };
            publish({ depth: empty, reads: empty });
            el("shown").textContent = "";
            el("interval").textContent = "—";
            el("counts").textContent = "No window displayed";
            for (const dd of Array.from(document.querySelectorAll("dd")))
                dd.textContent = "—";
            el("bytes").textContent = "—";
        },
        status(busy) {
            el("status").textContent = busy ? "Updating…" : "Current";
            el("status").toggleAttribute("data-busy", busy);
        },
    });
    function refresh() {
        const domain = scale.getDomain();
        const size = 10000;
        update(domain, size, limits, quality.valueAsNumber);
        const wide = domain[1] - domain[0] > size;
        if (wide || domain[0] >= limits[1] || domain[1] <= limits[0]) {
            el("status").textContent = wide
                ? "Zoom to 10 kb or closer"
                : "Outside local slice";
            el("status").removeAttribute("data-busy");
        }
    }
    quality.oninput = () => {
        el("requested").textContent = quality.value;
        refresh();
    };
    el("error").textContent = "";
    scale.addEventListener("domain", refresh);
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
    el("wide").onclick = () =>
        scale.zoomTo(
            [32500000, 32649999].map((x) =>
                root.context.genomeStore
                    .getGenome("hg38")
                    .toContinuous("chr6", x)
            )
        );
    source.value = new URL(location.href).searchParams.has("local")
        ? "local"
        : "public";
    let dispose = start(root, scale);
    function restart() {
        dispose();
        dispose = start(root, scale);
    }
    el("reload").onclick = mode.onchange = source.onchange = restart;
    root.registerDisposer(() => dispose());
}

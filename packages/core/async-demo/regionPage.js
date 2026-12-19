/* global document, location, URL, setTimeout, structuredClone */
import { GenomeSpy, icon, favIcon } from "../src/index.js";
import { isSubtreeLazyReady } from "../src/view/dataReadiness.js";
import { registerWorkerBam } from "./workerBamSource.js";
import { preparePileupPreview } from "./bamPileupSpec.js";
import { placeRegion } from "./regionClient.js";
import { cigarRegion, delayRegion } from "./region.js";
import pileup from "../../../examples/core/lazy-data/na12878-ont-pileup.json" with { type: "json" };

/** @param {string} id */
const el = (id) => document.getElementById(id);
const mode = /** @type {HTMLSelectElement} */ (el("mode"));
const source = /** @type {HTMLSelectElement} */ (el("source"));
const delay = /** @type {HTMLInputElement} */ (el("delay"));
const url = new URL(location.href);
const local = url.searchParams.has("local");
el("icon").setAttribute("src", icon);
document.querySelector('link[rel="icon"]').setAttribute("href", favIcon);
source.value = local ? "local" : "public";
const modes = ["sync", "delayed", "resident", "full", "reader"];
mode.value = modes.find((key) => url.searchParams.has(key)) ?? "worker";
const resident = mode.value === "resident";
const full = resident || mode.value === "full";
delay.disabled = mode.value === "sync";
delay.oninput = () => {
    el("ms").textContent = delay.value + " ms";
};
source.onchange = mode.onchange = () => {
    if (source.value === "local") url.searchParams.set("local", "");
    else url.searchParams.delete("local");
    for (const key of modes) url.searchParams.delete(key);
    if (mode.value !== "worker") url.searchParams.set(mode.value, "");
    location.href = url.href;
};

/** @param {unknown} reason */
function report(reason) {
    el("error").textContent = String(reason);
    el("status").textContent = "Failed";
    return true;
}

class RegionDemo extends GenomeSpy {
    /** @param {import("../src/genomeSpy.js").BroadcastEventType} type @param {unknown} payload */
    broadcast(type, payload) {
        if (type === "dataFlowBuilt") {
            const binding = this.viewRoot.context.columnarBinding;
            if (full || mode.value === "worker" || mode.value === "reader") {
                placeRegion(
                    binding,
                    () => delay.valueAsNumber,
                    report,
                    (sentTable, postMs, computeMs) => {
                        const input = sentTable
                            ? resident
                                ? "Window reference"
                                : "Input columns"
                            : "Parameters only";
                        el("timings").textContent =
                            `${input} · Host send ${postMs.toFixed(2)} ms · Worker compute ${computeMs.toFixed(1)} ms`;
                    },
                    resident ? "resident" : full ? "full" : "summary"
                );
            } else if (mode.value === "delayed")
                delayRegion(
                    binding,
                    cigarRegion(binding),
                    () =>
                        new Promise((resolve) =>
                            setTimeout(resolve, delay.valueAsNumber)
                        ),
                    report
                );
        }
        super.broadcast(type, payload);
    }
}

const spec = structuredClone(pileup);
if (full) {
    preparePileupPreview(
        /** @type {import("./bamPileupSpec.js").Track} */ (
            /** @type {unknown} */ (spec)
        )
    );
    el("intro").textContent = resident
        ? "One worker loads BAM and runs the pileup. The previous result stays visible while the next one is computed."
        : "The entire pileup updates together. Pan or change mapping quality to see the last complete result while the worker runs.";
}
if (local) {
    spec.data.lazy.url = new URL(
        "/private/long-reads/na12878-ont-hla-32450001-32750000.bam",
        location.href
    ).href;
    el("lab").setAttribute("href", "./bam.html?local&pileup");
}
const webgpu = url.searchParams.has("webgpu");
if (webgpu) await import("../src/rendering/webgpu/register.js");
const demo = new RegionDemo(
    el("plot"),
    /** @type {import("../src/spec/root.js").RootSpec} */ (
        /** @type {unknown} */ (spec)
    ),
    {
        onError: report,
        renderer: webgpu ? "webgpu" : "webgl",
        inputBindingContainer: el("bindings"),
    }
);
const unregister = (full || mode.value === "reader") && registerWorkerBam();
const launched = await demo.launch().finally(() => {
    if (unregister) unregister();
});
if (launched) {
    const root = demo.viewRoot;
    const tracks = ["depth", "insertion-summary", "read-backbone"].map((name) =>
        root.getDescendants().find((v) => v.name === name)
    );
    const scale = tracks[0].getScaleResolution("x");
    const initial = scale.getComplexDomain();
    const [start, end] = scale.getDomain();
    const center = Math.floor((start + end) / 2);
    el("zoom").onclick = () =>
        scale.zoomTo(scale.toComplexDomain([center - 1100, center + 1100]));
    /** @param {number} offset */
    const step = (offset) =>
        scale.zoomTo(
            scale.toComplexDomain(scale.getDomain().map((x) => x + offset))
        );
    el("previous").onclick = () => step(-10000);
    el("next").onclick = () => step(10000);
    el("reset").onclick = () => scale.zoomTo(initial);
    el("all").onclick = () => root.paramRuntime.setValue("minMapq", 0);
    el("high").onclick = () => root.paramRuntime.setValue("minMapq", 55);

    const registry = root.context.dataFlow.loadingStatusRegistry;
    const binding = root.context.columnarBinding;
    const [bam] = binding.sourceDependencies(tracks[0]);
    const readouts = tracks.map((track) => binding.readout(track));
    const status = el("status");
    function refresh() {
        const [left, right] = scale.getDomain();
        const load = registry.getSource(bam);
        const failure = readouts.find((r) => r.failure)?.failure;
        const ready = isSubtreeLazyReady(tracks[0], undefined);
        status.toggleAttribute("data-busy", !ready);
        if (load?.status === "error") return report(load.message);
        if (failure) return report(failure.error);
        el("error").textContent = "";
        if (right - left > root.paramRuntime.findValue("windowSize"))
            status.textContent = "Zoom in to load";
        else if (ready) status.textContent = "Current";
        else if (full && bam.isDataReady())
            status.textContent = "Computing pileup…";
        else if (bam.isDataReady() && isSubtreeLazyReady(tracks[2], undefined))
            status.textContent = "Computing summaries…";
        else status.textContent = "Loading BAM…";
    }
    for (const [index, readout] of readouts.entries()) {
        const count = el(tracks[index].name);
        function updateCount() {
            count.toggleAttribute(
                "data-behind",
                readout.completed && !readout.isPublicationReady()
            );
            count.textContent = readout.completed
                ? readout.getItemCount().toLocaleString()
                : "—";
            refresh();
        }
        root.registerDisposer(readout.observeOutcome(updateCount));
        updateCount();
    }
    root.registerDisposer(registry.subscribe(refresh, { outcomesOnly: true }));
    root.registerDisposer(scale.getDomainRef().subscribe(refresh));
}

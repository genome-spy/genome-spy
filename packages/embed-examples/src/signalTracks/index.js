/** @import { LayerSpec, MultiscaleSpec } from "@genome-spy/core/spec/view.js" */
/** @import { ExprRef } from "@genome-spy/core/spec/parameter.js" */

import { embed } from "@genome-spy/core";
import { formatCoordinates } from "@genome-spy/core/coordinates";
import {
    bedIntervals,
    genes,
    gridTracksTheme,
    sequence,
    signal,
    tracksTheme,
    translation,
} from "@genome-spy/tracks";
import { html, render } from "lit";
import { live } from "lit/directives/live.js";
import hubPicker from "./hubPicker.js";
import cytobands from "../../../../examples/docs/examples/genomic-data/cytobands.json" with { type: "json" };
import scaleBar from "../../../../examples/docs/grammar/scale/scale-bar.json" with { type: "json" };
import geneExample, {
    gencode,
} from "../../../../examples/docs/tracks/genes.js";
import { ccres } from "../../../../examples/docs/tracks/bedIntervals.js";
import peakExample, {
    ctcfPeaks,
    ctcfSignal,
} from "../../../../examples/docs/tracks/peaks.js";
import referenceExample from "../../../../examples/docs/tracks/sequence.js";
import signalExample, {
    signals,
} from "../../../../examples/docs/tracks/signal.js";

/**
 * @typedef {{kind:"signal", url:string, title:string, color:string, negativeColor?:string,
 * height:number, domain?:[number,number], visible:boolean}} SignalSettings
 * @typedef {(({kind:"genes"} & import("@genome-spy/tracks").GenesOptions)
 * | ({kind:"bedIntervals"} & import("@genome-spy/tracks").BedIntervalsOptions)) & {visible:boolean}} AnnotationSettings
 * @typedef {{kind:"view", title:string, visible:boolean,
 * view:LayerSpec | MultiscaleSpec}} ViewSettings
 * @typedef {SignalSettings | AnnotationSettings | ViewSettings} Settings
 * @typedef {{settings:Settings, scope:string,
 * handle:import("@genome-spy/core/types/embedApi.js").ViewHandle}} Track
 */

const editor = document.querySelector("fieldset");
const message = document.querySelector('[role="alert"]');
const details = document.querySelector("details");
const copy = document.getElementById("copy");
const locus = document.querySelector("output");
const empty = document.getElementById("empty");
document.getElementById("theme").onchange = (event) => {
    document.documentElement.dataset.appearance = input(event).checked
        ? "dark"
        : "light";
};

// Later insertions also inherit the root styles for labels and gene models.
const styles = {
    ...peakExample.config.style,
    ...geneExample.config.style,
};
const initialColors = {
    model: styles["gene-feature"].color,
    utr: styles["gene-utr"].color,
};

/**
 * Use expressions in the editor and concrete values in the exported spec.
 * @param {number | ExprRef} size
 * @param {string | ExprRef} model
 * @param {string | ExprRef} utr
 */
function trackConfig(size, model, utr) {
    return {
        // Leave room for score ticks while a new viewport is loading.
        axisY: { minExtent: 52 },
        style: {
            ...styles,
            "track-label": { size },
            "gene-feature": { color: model },
            "gene-utr": { color: utr },
        },
    };
}

// The two reference views inherit one FASTA reader. The remaining views
// supply their own data. Keep the coordinate system even with an empty stack.
const browser = {
    assembly: signalExample.assembly,
    scales: signalExample.scales,
    resolve: signalExample.resolve,
};
// Themes are applied at embed time. Switching reloads the example.
const theme = document.querySelector("select");
theme.value =
    new URLSearchParams(location.search).get("theme") === "tracks"
        ? "tracks"
        : "grid";
theme.onchange = () => {
    location.search = "?theme=" + theme.value;
};
const themes =
    theme.value === "tracks"
        ? { tracks: tracksTheme }
        : { tracks: tracksTheme, grid: gridTracksTheme };
const api = await embed(
    document.getElementById("chart"),
    {
        ...browser,
        name: "tracks",
        theme: Object.keys(themes),
        data: referenceExample.data,
        params: [
            { name: "geneColors", value: initialColors },
            { name: "labelSize", value: tracksTheme.style["track-label"].size },
        ],
        config: trackConfig(
            { expr: "labelSize" },
            { expr: "geneColors.model" },
            { expr: "geneColors.utr" }
        ),
        vconcat: [],
    },
    { themes }
);
const stack = api.views.get({ scope: [], view: "tracks" });
const genome = api.getScaleResolutionByName("genome");
/** @type {import("@genome-spy/core/types/embedApi.js").ParamApi<typeof initialColors>} */
const geneColors = api.params.get("geneColors");
/** @type {import("@genome-spy/core/types/embedApi.js").ParamApi<number>} */
const labelSize = api.params.get("labelSize");
/** @type {Track[]} */
const tracks = [];
let nextId = 0;

/** @param {Pick<SignalSettings, "url"|"title"> & Partial<Pick<SignalSettings,"color"|"negativeColor"|"domain">>} preset
 * @returns {SignalSettings} */
function defaults(preset) {
    return {
        kind: "signal",
        visible: true,
        color: signalExample.config.style["track-signal"].color,
        height: tracksTheme.style["signal-track"].height,
        ...preset,
    };
}

// Keep the standalone examples' marks and data. The stack owns the assembly,
// locus scale and axis, so the distance label follows the same zoom as the tracks.
const bar = /** @type {LayerSpec} */ ({
    height: 28,
    data: scaleBar.data,
    params: scaleBar.params,
    layer: scaleBar.layer,
});
const { height, data, transform, encoding, resolve, layer } = cytobands;
const bands = /** @type {LayerSpec} */ ({
    height,
    data,
    transform,
    encoding,
    resolve,
    layer,
});

/**
 * @param {string} title
 * @param {ViewSettings["view"]} view
 * @returns {ViewSettings}
 */
function titledView(title, view) {
    return {
        kind: "view",
        title,
        visible: true,
        view: { ...view, title: { text: title, style: "track-title" } },
    };
}

/** @type {Settings[]} */
const presets = [
    { kind: "view", title: "Scale bar", view: bar, visible: true },
    titledView("Cytobands", bands),
    titledView("Reference", sequence()),
    titledView("Six frames", translation()),
    { ...gencode, kind: "genes", layout: "pack", visible: true },
    { ...ccres, kind: "bedIntervals", label: "encodeLabel", visible: true },
    defaults({ ...ctcfSignal, color: "#23877e" }),
    { ...ctcfPeaks, kind: "bedIntervals", layout: "dense", visible: true },
    ...signals.map(defaults),
];
let saved = {
    tracks: presets,
    geneColors: initialColors,
    labelSize: labelSize.getValue(),
};

/** @param {Settings} settings @param {boolean} [editable] */
function trackSpec(settings, editable = false) {
    switch (settings.kind) {
        case "view":
            return settings.view;
        case "genes":
            return genes(settings);
        case "bedIntervals":
            return bedIntervals(settings);
        case "signal":
            return editable ? editableSignal(settings) : signal(settings);
        default:
            throw new Error("Unknown track type.");
    }
}

/**
 * Bind editable values to local parameters. Each insertion has its own scope,
 * so copies of the same view can use the same parameter names.
 * @param {Settings} settings
 * @param {number} [index]
 * @param {string} [scope]
 */
async function insert(
    settings,
    index = tracks.length,
    scope = "track" + ++nextId
) {
    const view = trackSpec(settings, true);
    const handle = await api.views.insert(
        stack,
        { ...view, visible: settings.visible },
        { scope, index }
    );
    tracks.splice(index, 0, { handle, settings, scope });
}

/** @param {SignalSettings} settings
 * @returns {import("@genome-spy/core/spec/view.js").UnitSpec} */
function editableSignal(settings) {
    const { color, negativeColor, height } = settings;
    return {
        ...signal({
            ...settings,
            color: { expr: "barColor" },
            negativeColor: negativeColor && { expr: "belowColor" },
            height: { expr: "plotHeight" },
        }),
        params: [
            { name: "barColor", value: color },
            { name: "plotHeight", value: height },
            ...(negativeColor
                ? [{ name: "belowColor", value: negativeColor }]
                : []),
        ],
    };
}

/** @param {number} index */
async function remove(index) {
    await api.views.remove(tracks[index].handle);
    tracks.splice(index, 1);
}

/** @param {number} from @param {number} to */
async function move(from, to) {
    await api.views.move(tracks[from].handle, { index: to });
    const [item] = tracks.splice(from, 1);
    tracks.splice(to, 0, item);
}

/** @param {Track} track */
async function toggle({ handle, settings }) {
    await handle.visibility.setOverride(!settings.visible);
    settings.visible = handle.visibility.locallyVisible;
}

/**
 * A signal domain or annotation layout changes the spec structure.
 * Replace the child in place, keeping the other tracks and locus.
 * @param {number} index
 * @param {Settings} updated
 */
async function replace(index, updated) {
    const { scope } = tracks[index];
    trackSpec(updated); // Validate before removal.
    await api.views.transaction(async () => {
        await remove(index);
        await insert(updated, index, scope);
    });
}

async function restore() {
    await api.views.transaction(async () => {
        while (tracks.length) await remove(tracks.length - 1);
        geneColors.setValue(saved.geneColors);
        labelSize.setValue(saved.labelSize);
        for (const settings of structuredClone(saved.tracks)) {
            await insert(settings);
        }
    });
}

/** @param {() => Promise<void>} action */
async function edit(action) {
    editor.disabled = true;
    message.textContent = "";
    try {
        await action();
    } catch (error) {
        message.textContent = String(error);
    } finally {
        editor.disabled = false;
        update();
    }
}

/** @param {Event} event */
function input(event) {
    return /** @type {HTMLInputElement} */ (event.currentTarget);
}

/**
 * @param {SignalSettings} settings
 * @param {Track["handle"]} handle
 * @param {"color" | "negativeColor"} key
 */
function colorInput(settings, handle, key) {
    const negative = key === "negativeColor";
    /** @param {Event} event */
    function change(event) {
        const color = input(event).value;
        settings[key] = color;
        handle.params.get(negative ? "belowColor" : "barColor").setValue(color);
        showSpec();
    }
    return html`<label>
        ${negative ? "Below 0" : "Color"}
        <input type="color" .value=${live(settings[key])} @input=${change} />
    </label>`;
}

/** @param {SignalSettings} s @param {Track["handle"]} handle @param {number} index */
function signalControls(s, handle, index) {
    /** @type {[number, number]} */
    const limits = s.domain ?? (s.negativeColor ? [-5, 5] : [0, 100]);

    /** @param {Event} event */
    function changeMode(event) {
        const mode = /** @type {HTMLSelectElement} */ (event.currentTarget)
            .value;
        return edit(() =>
            replace(index, {
                ...s,
                domain: mode === "auto" ? undefined : limits,
            })
        );
    }

    /** @param {Event} event @param {number} i */
    function changeLimit(event, i) {
        const next = input(event).valueAsNumber;
        // Keep the accepted value visible if the new limits are invalid.
        input(event).value = limits[i].toString();
        const domain = structuredClone(limits);
        domain[i] = next;
        return edit(() => replace(index, { ...s, domain }));
    }

    return html`
        <div class="colors">
            ${colorInput(s, handle, "color")}
            ${s.negativeColor ? colorInput(s, handle, "negativeColor") : null}
        </div>
        <label
            >Height<input
                type="range"
                min="40"
                max="200"
                step="4"
                .value=${live(String(s.height))}
                @input=${(/** @type {Event} */ event) => {
                    s.height = input(event).valueAsNumber;
                    handle.params.get("plotHeight").setValue(s.height);
                    showSpec();
                }}
        /></label>
        <div class="limits">
            <label
                >Scale<select @change=${changeMode}>
                    <option value="auto" .selected=${!s.domain}>Auto</option>
                    <option value="fixed" .selected=${!!s.domain}>Fixed</option>
                </select></label
            >
            ${s.domain?.map(
                (value, i) =>
                    html`<label
                        >${i ? "Max" : "Min"}<input
                            type="number"
                            step="any"
                            .value=${String(value)}
                            @change=${(/** @type {Event} */ event) => changeLimit(event, i)}
                    /></label>`
            )}
        </div>
    `;
}

/** @param {AnnotationSettings} settings @param {number} index */
function annotationControls(settings, index) {
    /** @param {Event} event */
    function changeLayout(event) {
        const { value } = /** @type {HTMLSelectElement} */ (
            event.currentTarget
        );
        const updated = { ...settings };
        if (value === "pack" || value === "squish") {
            updated.layout = value;
        } else if (value === "dense" && updated.kind === "bedIntervals") {
            updated.layout = value;
        } else {
            throw new Error("Unknown annotation layout.");
        }
        return edit(() => replace(index, updated));
    }
    return html`<div class="colors">
        <label
            >Layout<select @change=${changeLayout}>
                <option value="pack" .selected=${settings.layout === "pack"}>
                    Pack
                </option>
                <option
                    value="squish"
                    .selected=${settings.layout === "squish"}
                >
                    Squish
                </option>
                ${
                    settings.kind === "bedIntervals"
                        ? html`<option
                              value="dense"
                              .selected=${settings.layout === "dense"}
                          >
                              Dense
                          </option>`
                        : null
                }
            </select></label
        >
    </div>`;
}

/** @param {Track} track @param {number} index */
function row(track, index) {
    const { settings: s, handle } = track;
    const controls =
        s.kind === "signal"
            ? signalControls(s, handle, index)
            : s.kind === "view"
              ? null
              : annotationControls(s, index);

    return html`<div class="track">
        <button @click=${() => edit(() => toggle(track))}>
            ${s.visible ? "Hide" : "Show"}
        </button>
        <strong class=${s.visible ? "" : "muted"}>${s.title}</strong>
        ${controls}
        <div class="actions">
            <button
                aria-label="Move up"
                ?disabled=${!index}
                @click=${() => edit(() => move(index, index - 1))}
            >
                ↑
            </button>
            <button
                aria-label="Move down"
                ?disabled=${index === tracks.length - 1}
                @click=${() => edit(() => move(index, index + 1))}
            >
                ↓
            </button>
            <button @click=${() => edit(() => remove(index))}>Remove</button>
        </div>
    </div>`;
}

/** @param {SubmitEvent} event */
function addCustom(event) {
    event.preventDefault();
    const form = /** @type {HTMLFormElement} */ (event.currentTarget);
    const data = new FormData(form);
    const url = String(data.get("url"));
    const title = String(data.get("title")).trim() || "Custom BigWig";
    void edit(async () => {
        await insert(
            defaults({ url, title, color: "#287da1", negativeColor: "#d76b36" })
        );
        form.reset();
    });
}

/** @param {keyof typeof initialColors} part */
function geneColorInput(part) {
    /** @param {Event} event */
    function change(event) {
        geneColors.setValue({
            ...geneColors.getValue(),
            [part]: input(event).value,
        });
        showSpec();
    }
    return html`<label>
        ${part === "utr" ? "UTRs" : "Gene model"}
        <input
            type="color"
            .value=${live(geneColors.getValue()[part])}
            @input=${change}
        />
    </label>`;
}

// Explicitly choosing a hub track makes it visible even if UCSC hides it by default.
const picker = hubPicker(browser.assembly, (preset) =>
    edit(async () => {
        await insert(
            preset.kind === "signal"
                ? defaults(preset)
                : { ...preset, visible: true }
        );
        message.textContent =
            "Added " + preset.title + " to the bottom of the stack.";
    })
);

function update() {
    empty.hidden = tracks.some((t) => t.settings.visible);
    render(
        html`
            <div class="toolbar">
                <h2>Tracks</h2>
                <label>
                    Label size
                    <input
                        type="range"
                        aria-label="Label size"
                        min="9"
                        max="16"
                        .value=${live(String(labelSize.getValue()))}
                        @input=${(/** @type {Event} */ event) => {
                            labelSize.setValue(input(event).valueAsNumber);
                            update();
                        }}
                    />
                    <span class="label-size">${labelSize.getValue()} px</span>
                </label>
                ${geneColorInput("model")} ${geneColorInput("utr")}
                <button
                    @click=${() => {
                        saved = structuredClone({
                            tracks: tracks.map((t) => t.settings),
                            geneColors: geneColors.getValue(),
                            labelSize: labelSize.getValue(),
                        });
                        message.textContent = "Saved for this session.";
                    }}
                >
                    Save stack
                </button>
                <button @click=${() => edit(restore)}>Restore stack</button>
            </div>
            ${picker} ${tracks.map(row)}
            <div class="add">
                ${presets.map((preset) => html`<button @click=${() => edit(() => insert(structuredClone(preset)))}>+ ${preset.title}</button>`)}
                <details>
                    <summary>Custom BigWig</summary>
                    <form @submit=${addCustom}>
                        <input
                            type="url"
                            aria-label="BigWig URL"
                            name="url"
                            placeholder="https://…/signal.bw"
                            required
                        />
                        <input
                            aria-label="Track title"
                            name="title"
                            placeholder="Title (optional)"
                        />
                        <button>Add track</button>
                    </form>
                </details>
            </div>
        `,
        editor
    );
    updateLocus();
}

function showSpec() {
    if (!details.open) return;
    copy.textContent = "Copy JSON";
    const { model, utr } = geneColors.getValue();
    // Only the plain views without their own data inherit the reference.
    const needsReference = tracks.some(
        ({ settings }) => settings.kind === "view" && !settings.view.data
    );
    const spec = {
        ...browser,
        // Inline the selected themes so the exported spec also works in Playground.
        theme: Object.values(themes),
        ...(needsReference && { data: referenceExample.data }),
        config: trackConfig(labelSize.getValue(), model, utr),
        scales: {
            x: { ...browser.scales.x, domain: genome.getComplexDomain() },
        },
        vconcat: tracks.map(({ settings }) => ({
            ...trackSpec(settings),
            ...(!settings.visible && { visible: false }),
        })),
    };
    details.querySelector("pre").textContent = JSON.stringify(spec, null, 2);
}

function updateLocus() {
    // The locus domain includes the last base. The formatter takes a half-open interval.
    const [begin, end] =
        /** @type {import("@genome-spy/core/types/coordinates.js").CoordinateLocus[]} */ (
            genome.getComplexDomain()
        );
    locus.value = formatCoordinates([
        begin,
        { chrom: end.chrom, pos: end.pos + 1 },
    ]);
    showSpec();
}

copy.onclick = async () => {
    try {
        await navigator.clipboard.writeText(
            details.querySelector("pre").textContent
        );
        copy.textContent = "Copied";
    } catch {
        copy.textContent = "Select the JSON below to copy it manually";
    }
};
details.ontoggle = showSpec;
genome.addEventListener("domain", updateLocus);

// The shared scale moves all tracks without rebuilding the stack.
const bookmarks = {
    "Chr 11": [{ chrom: "chr11" }, { chrom: "chr11" }],
    "β-globin": browser.scales.x.domain,
    "CTCF peaks": peakExample.scales.x.domain,
    "HBB bases": [
        { chrom: "chr11", pos: 5226978 },
        { chrom: "chr11", pos: 5227025 },
    ],
};
render(
    Object.entries(bookmarks).map(
        ([name, domain]) =>
            html`<button @click=${() => genome.zoomTo(domain)}>${name}</button>`
    ),
    document.getElementById("bookmarks")
);
await edit(restore);

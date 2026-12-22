import { embed } from "@genome-spy/core";
import { signal } from "@genome-spy/tracks";
import { html, render } from "lit";
import example, { signals } from "../../../../examples/docs/tracks/signal.js";

/**
 * @typedef {{url:string, title:string, color:string, negativeColor?:string,
 * height:number, domain?:[number,number], visible:boolean}} Settings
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

// Keep the coordinate system alive even when the last signal is removed.
const api = await embed(document.getElementById("chart"), {
    ...example,
    name: "tracks",
    vconcat: [],
});
const stack = api.views.get({ scope: [], view: "tracks" });
const genome = api.getScaleResolutionByName("genome");
/** @type {Track[]} */
const tracks = [];
let nextId = 0;

/** @param {typeof signals[number]} preset
 * @returns {Settings} */
function defaults(preset) {
    return { visible: true, color: "#287da1", height: 76, ...preset };
}

let saved = signals.map(defaults);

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
    scope = "signal" + ++nextId
) {
    const { color, negativeColor, height, visible } = settings;
    const view = signal({
        ...settings,
        color: { expr: "barColor" },
        negativeColor: negativeColor && { expr: "belowColor" },
        height: { expr: "plotHeight" },
    });
    const handle = await api.views.insert(
        stack,
        {
            ...view,
            visible,
            params: [
                { name: "barColor", value: color },
                { name: "plotHeight", value: height },
                ...(negativeColor
                    ? [{ name: "belowColor", value: negativeColor }]
                    : []),
            ],
        },
        { scope, index }
    );
    tracks.splice(index, 0, { handle, settings, scope });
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
 * The scale definition is structural. Replace this child at the same
 * position while retaining the other tracks and the current locus.
 * @param {number} index
 * @param {[number, number]} [domain]
 */
async function setDomain(index, domain) {
    const { scope, settings } = tracks[index];
    const updated = { ...settings, domain };
    signal(updated); // Validate limits before removing a working track.
    await api.views.transaction(async () => {
        await remove(index);
        await insert(updated, index, scope);
    });
}

async function restore() {
    await api.views.transaction(async () => {
        while (tracks.length) await remove(tracks.length - 1);
        for (const settings of structuredClone(saved)) await insert(settings);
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
 * @param {Track} track
 * @param {"color" | "negativeColor"} key
 */
function colorInput({ settings, handle }, key) {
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
        <input type="color" .value=${settings[key]} @input=${change} />
    </label>`;
}

/** @param {Track} track @param {number} index */
function row(track, index) {
    const { settings: s, handle } = track;
    /** @type {[number, number]} */
    const limits = s.domain ?? (s.negativeColor ? [-5, 5] : [0, 100]);

    /** @param {Event} event */
    function changeMode(event) {
        const mode = /** @type {HTMLSelectElement} */ (event.currentTarget)
            .value;
        return edit(() =>
            setDomain(index, mode === "auto" ? undefined : limits)
        );
    }

    /** @param {Event} event @param {number} i */
    function changeLimit(event, i) {
        const next = input(event).valueAsNumber;
        // Keep the accepted value visible if the new limits are invalid.
        input(event).value = limits[i].toString();
        const domain = structuredClone(limits);
        domain[i] = next;
        return edit(() => setDomain(index, domain));
    }

    return html`<div class="track">
        <button @click=${() => edit(() => toggle(track))}>
            ${s.visible ? "Hide" : "Show"}
        </button>
        <strong class=${s.visible ? "" : "muted"}>${s.title}</strong>
        <div class="colors">
            ${colorInput(track, "color")}
            ${s.negativeColor ? colorInput(track, "negativeColor") : null}
        </div>
        <label
            >Height<input
                type="range"
                min="40"
                max="200"
                step="4"
                .value=${String(s.height)}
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

function update() {
    empty.hidden = tracks.some((t) => t.settings.visible);
    render(
        html`
            <div class="toolbar">
                <h2>Tracks</h2>
                <button
                    @click=${() => {
                        saved = structuredClone(tracks.map((t) => t.settings));
                        message.textContent = "Saved for this session.";
                    }}
                >
                    Save stack
                </button>
                <button @click=${() => edit(restore)}>Restore stack</button>
            </div>
            ${tracks.map(row)}
            <div class="add">
                ${signals.map((preset) => html`<button @click=${() => edit(() => insert(defaults(preset)))}>+ ${preset.title}</button>`)}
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
    const spec = {
        ...example,
        scales: {
            x: { ...example.scales.x, domain: genome.getComplexDomain() },
        },
        vconcat: tracks.map(({ settings }) => ({
            ...signal(settings),
            ...(!settings.visible && { visible: false }),
        })),
    };
    details.querySelector("pre").textContent = JSON.stringify(spec, null, 2);
}

function updateLocus() {
    locus.value = genome
        .getComplexDomain()
        .map((point) =>
            typeof point === "number"
                ? point
                : point.chrom + ":" + point.pos.toLocaleString("en-US")
        )
        .join(" – ");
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
document.getElementById("reset").onclick = () =>
    genome.zoomTo(example.scales.x.domain);
await edit(restore);

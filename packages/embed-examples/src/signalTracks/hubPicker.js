import { inspectBigBed } from "@genome-spy/tracks";
import { html, render } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { live } from "lit/directives/live.js";

import {
    encodeIntegrative,
    methBase,
    refTss,
    vision,
} from "@genome-spy/tracks/hubs";

/** @typedef {import("@genome-spy/tracks/hubs").HubDescriptor} HubDescriptor */

/** @typedef {Awaited<ReturnType<typeof import("@genome-spy/tracks/ucsc").loadHub>>} Catalogue */
/** @typedef {Catalogue["tracks"][number]} HubTrack */
/** @typedef {ReturnType<typeof import("@genome-spy/tracks/ucsc").labelTracks>[number]} Entry */

// Build searchable text once, including raw UCSC codes and file accessions.
// Different composites may use different codes for the same display label.
/** @param {Entry} entry */
function indexTrack(entry) {
    const { track, trackInfo } = entry;
    const groups = track.groups.map((group) => group.title);
    const facets = new Map([["Format", track.type.split(/\s+/)[0]]]);
    if (groups.length) facets.set("Collection", groups[0]);
    const text = [
        trackInfo.compactTitle,
        trackInfo.fullTitle,
        trackInfo.subtitle,
        track.title,
        track.id,
        track.description,
        track.type,
        "url" in track ? track.url : "",
        ...groups,
    ];
    for (const [key, { title, value, label }] of Object.entries(
        track.subgroups
    )) {
        text.push(key + "=" + value, title, label);
        facets.set("subgroup:" + title, label);
    }
    return { ...entry, facets, text: text.join(" ").toLowerCase() };
}

/** @param {string} field */
function heading(field) {
    return field.replace(/^subgroup:/, "");
}

/**
 * Fetch metadata only on request. The editor owns insertion, visibility and
 * the live stack, so loading a different catalogue leaves existing tracks alone.
 * @param {string} assembly
 * @param {(preset: import("@genome-spy/tracks/ucsc").HubPreset) => Promise<void>} add
 * @param {HubDescriptor[]} [hubs]
 */
export default function hubPicker(
    assembly,
    add,
    hubs = [refTss, vision, methBase, encodeIntegrative]
) {
    const panel = document.createElement("details");
    panel.className = "hub";
    /** @type {Catalogue} */
    let hub;
    /** @type {ReturnType<typeof indexTrack>[]} */
    let entries;
    let status = "";
    let filter = "";
    let limit = 50;
    let loading = false;
    /** @type {Map<string, string>} */
    const selected = new Map();
    /** @type {Map<string, number>} */
    const limits = new Map();

    // Only selected files have inspection state. Reuse a resolved preset
    // when adding a second copy from the same catalogue.
    /** @type {WeakMap<HubTrack, {summary:string, pending?:boolean, result?:ReturnType<typeof import("@genome-spy/tracks/ucsc").resolveBigBed>}>} */
    const inspections = new WeakMap();
    let controller = new AbortController();

    /** @param {Entry} entry */
    async function select({ track, trackInfo }) {
        if ("reason" in track) return;
        let result = inspections.get(track)?.result;
        if ("bed" in track && !result) {
            const signal = AbortSignal.any([
                controller.signal,
                AbortSignal.timeout(30000),
            ]);
            inspections.set(track, {
                summary: "Checking BigBed header…",
                pending: true,
            });
            update();
            try {
                const { resolveBigBed } =
                    await import("@genome-spy/tracks/ucsc");
                const schema = await inspectBigBed(track.url, { signal });
                signal.throwIfAborted();
                result = resolveBigBed(track, schema);
                const { definedFieldCount, fieldCount, fields } = schema;
                const summary =
                    `BED${definedFieldCount} · ${fieldCount} fields` +
                    (fields ? "" : " · No AutoSQL");
                inspections.set(track, { summary, result });
            } catch (error) {
                inspections.set(track, { summary: String(error) });
                update();
                return;
            }
            update();
        }
        const resolved = result ?? track;
        if ("preset" in resolved) await add({ ...resolved.preset, trackInfo });
    }

    /** @param {string} url @param {HubDescriptor} [selectedHub] */
    async function load(url, selectedHub) {
        controller.abort();
        controller = new AbortController();
        loading = true;
        status = "Loading hub…";
        hub = undefined;
        entries = [];
        selected.clear();
        filter = "";
        refresh();
        try {
            const { loadHub, labelTracks } =
                await import("@genome-spy/tracks/ucsc");
            const catalogue = await loadHub(
                url,
                assembly,
                AbortSignal.timeout(60000)
            );
            // A button can select a particular formatter even for a shared URL.
            const descriptor =
                selectedHub ??
                hubs.find((h) => h.url === url) ??
                hubs.find((h) => h.url === catalogue.url);
            entries = labelTracks(catalogue, descriptor?.format).map(
                indexTrack
            );
            hub = catalogue;
            status = "";
        } catch (error) {
            status =
                String(error) +
                ". Check the hub URL, assembly and cross-origin access.";
        } finally {
            loading = false;
            update();
        }
    }

    /** @param {SubmitEvent} event */
    function submit(event) {
        event.preventDefault();
        const form = /** @type {HTMLFormElement} */ (event.currentTarget);
        void load(String(new FormData(form).get("url")));
    }

    function refresh() {
        limit = 50;
        limits.clear();
        update();
        for (const column of panel.querySelectorAll(".hub-browser > *")) {
            column.scrollTop = 0;
        }
    }

    /** @param {Event} event */
    function search(event) {
        filter = /** @type {HTMLInputElement} */ (event.target).value;
        refresh();
    }

    /** @param {string} field @param {Map<string, number>} counts */
    function facet(field, counts) {
        const size = limits.get(field) ?? 5;
        const values = Array.from(counts).sort((a, b) => b[1] - a[1]);
        return html`<div class="facet">
            <h3>${heading(field)}</h3>
            ${values.slice(0, size).map(
                ([value, count]) => html`
                    <button
                        @click=${() => {
                            selected.set(field, value);
                            refresh();
                        }}
                    >
                        <span>${value}</span
                        ><small>${count.toLocaleString()}</small>
                    </button>
                `
            )}
            ${
                values.length > size
                    ? html`<button
                          class="more"
                          @click=${() => {
                              limits.set(field, size + 50);
                              update();
                          }}
                      >
                          Show more (${(values.length - size).toLocaleString()})
                      </button>`
                    : null
            }
        </div>`;
    }

    /** @param {Entry} entry */
    function row(entry) {
        const { track, trackInfo, shared } = entry;
        const inspection = inspections.get(track);
        const resolved = inspection?.result ?? track;
        const isBed = "bed" in track;
        const action =
            "preset" in resolved && resolved.unfiltered
                ? "Add unfiltered"
                : "Add";
        const url = "url" in track ? track.url : undefined;
        const file = url && new URL(url).pathname.split("/").at(-1);
        const path = track.groups.map((group) => group.title);
        if (path.at(-1) === track.title) path.pop();
        let code = `import { loadHub, getTrack${isBed ? ", resolveBigBed" : ""} } from "@genome-spy/tracks/ucsc";

const hub = await loadHub(${JSON.stringify(hub.url)}, ${JSON.stringify(assembly)});
const track = getTrack(hub, ${JSON.stringify(track.id)});`;
        if (isBed) {
            code =
                'import { inspectBigBed } from "@genome-spy/tracks";\n' +
                code +
                `
if (!("bed" in track)) throw new Error("Expected a BigBed track");
const schema = await inspectBigBed(track.url);
const result = resolveBigBed(track, schema);`;
        }
        if ("preset" in resolved) {
            const source = isBed ? "result" : "track";
            code += `
if (!("preset" in ${source})) throw new Error(${source}.reason);
const preset = { ...${source}.preset, trackInfo: ${JSON.stringify(trackInfo)} };`;
        }
        /** @param {Event} event */
        async function copy(event) {
            const button = /** @type {HTMLButtonElement} */ (
                event.currentTarget
            );
            try {
                await navigator.clipboard.writeText(code);
                button.textContent = "Copied";
            } catch {
                button.textContent = "Select the code to copy it manually";
            }
        }
        return html`<li>
            <div class="hub-item">
                <div>
                    <strong>${trackInfo.compactTitle}</strong>
                    <span class="format">${track.type}</span>
                    <small class="filename">${file}</small>
                    <small>${trackInfo.subtitle}</small>
                    ${shared ? html`<div>Other tracks in this hub use the same file URL.</div>` : null}
                    <small>${path.join(" › ")}</small>
                    ${track.description && track.description !== trackInfo.compactTitle ? html`<div>${track.description}</div>` : null}
                    <small
                        >${Object.values(track.subgroups)
                            .map(({ title, label }) => title + " · " + label)
                            .join("  /  ")}</small
                    >
                    <small
                        >${"reason" in resolved ? resolved.reason : resolved.warnings.join(" · ")}</small
                    >
                    <small role="status">${inspection?.summary}</small>
                </div>
                <button
                    ?disabled=${"reason" in resolved || inspection?.pending}
                    aria-label=${action + " " + trackInfo.compactTitle}
                    @click=${() => select(entry)}
                >
                    ${action}
                </button>
            </div>
            <details>
                <summary>Source &amp; JavaScript</summary>
                <small>${track.title} · ${url || track.source}</small>
                <pre>${code}</pre>
                <button @click=${copy}>Copy JavaScript</button>
            </details>
        </li>`;
    }

    function results() {
        const words = filter.toLowerCase().match(/\S+/g) ?? [];
        const filters = Array.from(selected);
        const matches = entries.filter(
            ({ text, facets }) =>
                filters.every(([key, value]) => facets.get(key) === value) &&
                words.every((word) => text.includes(word))
        );
        // Count only the remaining choices, so another click always narrows the list.
        /** @type {Map<string, Map<string, number>>} */
        const counts = new Map();
        for (const { facets } of matches) {
            for (const [field, value] of facets) {
                if (selected.has(field)) continue;
                if (!counts.has(field)) counts.set(field, new Map());
                const options = counts.get(field);
                options.set(value, (options.get(value) ?? 0) + 1);
            }
        }
        const choices = Array.from(counts).filter(([, values]) =>
            values.values().some((count) => count < matches.length)
        );
        return html`
            <div class="toolbar">
                <strong>${hub.title}</strong>
                <input
                    type="search"
                    aria-label="Filter hub tracks"
                    placeholder="Search tracks, groups or accessions"
                    .value=${live(filter)}
                    @input=${search}
                />
                <span role="status"
                    >${matches.length.toLocaleString()} of
                    ${entries.length.toLocaleString()} tracks</span
                >
                ${
                    filter || selected.size
                        ? html`<button
                              @click=${() => {
                                  filter = "";
                                  selected.clear();
                                  refresh();
                              }}
                          >
                              Clear all
                          </button>`
                        : null
                }
            </div>
            ${
                filters.length
                    ? html`<div class="toolbar filters">
                          ${filters.map(
                              ([field, value]) => html`
                                  <button
                                      @click=${() => {
                                          selected.delete(field);
                                          refresh();
                                      }}
                                  >
                                      ${heading(field)} · ${value} ×
                                  </button>
                              `
                          )}
                      </div>`
                    : null
            }
            <div class="hub-browser">
                ${choices.length ? html`<aside aria-label="Filter choices">${choices.map(([field, values]) => facet(field, values))}</aside>` : null}
                <ul class="hub-results">
                    ${repeat(
                        matches.slice(0, limit),
                        ({ track }) => track.id,
                        row
                    )}
                    ${
                        matches.length > limit
                            ? html`<li>
                                  <button
                                      @click=${() => {
                                          limit += 50;
                                          update();
                                      }}
                                  >
                                      Show more tracks
                                  </button>
                              </li>`
                            : null
                    }
                    ${matches.length ? null : html`<li>No matches. Try fewer words or clear the filters.</li>`}
                </ul>
            </div>
        `;
    }

    function update() {
        render(
            html`
                <summary>UCSC track hub</summary>
                <form @submit=${submit}>
                    <input
                        type="url"
                        aria-label="Hub URL"
                        required
                        name="url"
                        value=${hubs[0]?.url ?? ""}
                        ?disabled=${loading}
                    />
                    <button ?disabled=${loading}>
                        Load ${assembly} tracks
                    </button>
                </form>
                <div class="hub-examples">
                    ${hubs.length ? "Try" : null}
                    ${hubs.map(
                        (entry) => html`
                            <button
                                ?disabled=${loading}
                                @click=${() => {
                                    panel.querySelector("input").value =
                                        entry.url;
                                    void load(entry.url, entry);
                                }}
                            >
                                ${entry.name}
                            </button>
                        `
                    )}
                </div>
                ${hub ? results() : html`<span role="status">${status}</span>`}
            `,
            panel
        );
    }
    update();
    return panel;
}

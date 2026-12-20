/* global IntersectionObserver, HTMLElement, console, customElements, document, fetch, setTimeout */

import { embed as embedCore } from "@genome-spy/core";
import DataflowWorker from "@genome-spy/core/worker?worker";
import { html, css, LitElement, nothing } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import { ref, createRef } from "lit/directives/ref.js";

/**
 *
 * @param {string} url
 */
// eslint-disable-next-line no-unused-vars
async function fetchConf(url) {
    const conf = await fetch(url, { credentials: "same-origin" }).then(
        (res) => {
            if (res.ok) {
                return res.json();
            }
            throw new Error(
                `Could not load configuration: ${conf} \nReason: ${res.status} ${res.statusText}`
            );
        }
    );

    if (!conf.baseUrl) {
        const m = url.match(/^.*\//);
        conf.baseUrl = (m && m[0]) || "./";
    }

    return conf;
}

function getBaseUrl() {
    const baseUrl = document
        .querySelector("meta[name='base_url']")
        .getAttribute("content");
    if (!baseUrl) {
        console.error(`No <meta name="base_url" ...> found!`);
    }
    return baseUrl;
}

/**
 * @param {string} sitePath
 */
function resolveSitePath(sitePath) {
    if (/^(?:[a-z]+:|\/)/i.test(sitePath)) {
        return sitePath;
    }

    return getBaseUrl() + "/" + sitePath;
}

/**
 * @param {HTMLElement} container
 * @param {object | string} conf configuration object or url to json configuration
 * @param {string | undefined} baseUrl
 * @param {string} runtime
 * @param {(styles: string) => Promise<void>} prepareAppStyles
 * @returns {Promise<import("@genome-spy/core/types/embedApi.js").EmbedResult | undefined>}
 */
async function embedToDoc(container, conf, baseUrl, runtime, prepareAppStyles) {
    const examplesBaseUrl = resolveSitePath("example-specs/");
    // Core displays reported errors before rejecting; wrapper errors need fallback UI.
    /** @type {Set<unknown>} */
    const reportedErrors = new Set();
    /** @param {unknown} error */
    const onError = (error) => {
        reportedErrors.add(error);
    };
    const options = {
        onError,
        dataflowWorkerFactory: () => new DataflowWorker(),
    };

    try {
        conf.baseUrl =
            conf.baseUrl ||
            (baseUrl ? resolveSitePath(baseUrl) : examplesBaseUrl);

        if (runtime === "core") {
            return await embedCore(container, conf, options);
        } else if (runtime === "app") {
            const { appStyles, embed } = await import("./appEmbedRuntime.js");
            await prepareAppStyles(appStyles);
            return await embed(container, conf, {
                embedMode: "embedded",
                ...options,
            });
        } else {
            throw new Error(`Unknown GenomeSpy embed runtime: ${runtime}`);
        }
    } catch (e) {
        if (reportedErrors.has(e)) {
            return;
        }
        const pre = document.createElement("pre");
        pre.textContent = String(e);
        container.appendChild(pre);
    }
}

const APP_STYLE_ID = "genome-spy-app-embed-styles";

/**
 * @param {string} styles
 */
function installAppStyles(styles) {
    if (!document.getElementById(APP_STYLE_ID)) {
        const style = document.createElement("style");
        style.id = APP_STYLE_ID;
        style.textContent = styles;
        document.head.appendChild(style);
    }
}

export class GenomeSpyDocEmbed extends LitElement {
    static get styles() {
        return css`
            .embed-links {
                margin: 0.3em 0 0.6em;
                text-align: center;
                font-size: 80%;

                a {
                    color: var(--md-typeset-a-color);
                    text-decoration: none;
                }

                a:hover {
                    color: var(--md-accent-fg-color);
                }
            }

            .genome-spy-app {
                box-shadow: 0px 5px 20px rgba(0, 0, 0, 0.1);
                border-radius: 3px;
                overflow: hidden;
            }
        `;
    }

    static get properties() {
        return {
            height: { type: String },
            specHidden: { type: Boolean },
            baseUrl: { type: String, attribute: "base-url" },
            playgroundUrl: { type: String, attribute: "playground-url" },
            pythonUrl: { type: String, attribute: "python-url" },
            runtime: { type: String },
        };
    }

    constructor() {
        super();
        /** @type {number | string} */
        this.height = 300;
        this.specHidden = false;
        this.baseUrl = undefined;
        this.playgroundUrl = undefined;
        this.pythonUrl = undefined;
        this.runtime = "core";
        this.embedRef = createRef();
        this.appStyles = "";

        /** @type {import("@genome-spy/core/types/embedApi.js").EmbedResult | undefined} */
        this.embedResult = undefined;
        /** @type {IntersectionObserver | undefined} */
        this.observer = undefined;
        this.disconnected = false;
        this.#specToggleEnabled = false;
    }

    render() {
        const shouldShowSpecToggle = this.specHidden || this.#specToggleEnabled;
        const shouldShowLinks =
            this.playgroundUrl || this.pythonUrl || shouldShowSpecToggle;
        const specToggleLabel = this.specHidden
            ? "Show JSON specification"
            : "Hide JSON specification";

        return html`
            ${
                this.appStyles
                    ? html`<style>
                          ${this.appStyles}
                      </style>`
                    : nothing
            }
            <div
                class="embed-container"
                style=${styleMap({
                    // Let the canvas size the wrapper when the spec determines the height.
                    height:
                        this.height === "auto" ? "auto" : this.height + "px",
                })}
                ${ref(this.embedRef)}
            ></div>
            ${
                shouldShowLinks
                    ? html`
                          <div class="embed-links">
                              ${
                                  shouldShowSpecToggle
                                      ? html`
                                            <a
                                                href="#"
                                                @click=${(event) => {
                                                    this.#specToggleEnabled = true;
                                                    this.specHidden =
                                                        !this.specHidden;
                                                    event.preventDefault();
                                                }}
                                                >${specToggleLabel}</a
                                            >
                                        `
                                      : nothing
                              }
                              ${
                                  this.playgroundUrl && shouldShowSpecToggle
                                      ? html` - `
                                      : nothing
                              }
                              ${
                                  this.playgroundUrl
                                      ? html`
                                            <a href=${this.playgroundUrl}
                                                >Edit this example in
                                                Playground</a
                                            >
                                        `
                                      : nothing
                              }
                              ${
                                  this.pythonUrl &&
                                  (shouldShowSpecToggle || this.playgroundUrl)
                                      ? html` - `
                                      : nothing
                              }
                              ${
                                  this.pythonUrl
                                      ? html`
                                            <a href=${this.pythonUrl}
                                                >View Python example</a
                                            >
                                        `
                                      : nothing
                              }
                          </div>
                      `
                    : nothing
            }

            <div
                class="embed-spec"
                style=${styleMap({
                    display: this.specHidden ? "none" : "block",
                })}
            >
                <slot></slot>
            </div>
        `;
    }

    /** @type {boolean} */
    #specToggleEnabled;

    firstUpdated() {
        const spec = this.shadowRoot
            .querySelector("slot")
            .assignedNodes()
            .filter((el) => el instanceof HTMLElement)[0]?.textContent;

        if (spec) {
            this.observer = new IntersectionObserver((entries) => {
                entries.forEach((entry) => {
                    if (entry.isIntersecting) {
                        const container = entry.target;

                        this.embedToDoc(container, JSON.parse(spec));

                        this.observer.unobserve(container);
                    }
                });
            });

            // Slight delay to reduce layout flickering.
            setTimeout(() => {
                if (!this.disconnected) {
                    this.observer.observe(this.embedRef.value);
                }
            }, 80);
        }
    }

    /**
     * @param {HTMLElement} container
     */
    async embedToDoc(container, spec) {
        const result = await embedToDoc(
            container,
            spec,
            this.baseUrl,
            this.runtime,
            (styles) => this.#prepareAppStyles(styles)
        );
        if (!result) {
            return;
        }

        if (this.disconnected) {
            result.finalize();
        } else {
            this.embedResult = result;
        }
    }

    /**
     * Installs App styles in this shadow root before the App inserts its UI.
     *
     * @param {string} styles
     */
    async #prepareAppStyles(styles) {
        installAppStyles(styles);
        this.appStyles = styles;
        this.requestUpdate();
        await this.updateComplete;
    }

    disconnectedCallback() {
        this.disconnected = true;
        this.observer?.disconnect();
        this.embedResult?.finalize();
        this.embedResult = undefined;
        super.disconnectedCallback();
    }
}

customElements.define("genome-spy-doc-embed", GenomeSpyDocEmbed);

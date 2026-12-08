import { html, nothing, render } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import { iterateViewDataDependencies } from "../data/dataReadiness.js";
import UnitView from "../view/unitView.js";
import { formatSpecLocation } from "../utils/errorPresentation.js";
import SPINNER from "../img/90-ring-with-bg.svg";

/** @typedef {import("../view/view.js").default} View */
/** @typedef {import("./loadingStatusRegistry.js").LoadingStatus} LoadingStatus */
/** @typedef {import("../types/embedApi.js").DataLoadingEntry} DataLoadingEntry */

const fullCanvas = { left: "0px", top: "0px", width: "100%", height: "100%" };
/** @type {LoadingStatus} */
const startupProcessing = {
    status: "loading",
    activity: { phase: "processing" },
};

/**
 * @param {Iterable<DataLoadingEntry>} entries
 * @returns {LoadingStatus | undefined}
 */
function summarize(entries) {
    let active = 0;
    let processing = 0;
    /** @type {DataLoadingEntry["activity"]} */
    let activity;
    let complete = false;

    for (const entry of entries) {
        if (entry.status === "error") {
            return {
                status: "error",
                detail: [entry.message, formatSpecLocation(entry.errorLocation)]
                    .filter(Boolean)
                    .join("\n"),
            };
        }
        if (entry.status === "loading") {
            active++;
            activity = entry.activity;
            if (activity?.phase === "processing") processing++;
        } else {
            complete = true;
        }
    }

    if (!active) return complete ? { status: "complete" } : undefined;

    if (active > 1) {
        activity = processing === active ? { phase: "processing" } : undefined;
    }
    return { status: "loading", activity };
}

/** @param {LoadingStatus["activity"]} activity */
function loadingLabel(activity) {
    if (activity?.phase === "processing") return "Processing...";
    if (!activity?.bytes) return "Loading...";

    const { received, total } = activity.bytes;
    return `Loading (${Math.floor((received / total) * 100)}%)`;
}

export default class LoadingIndicatorManager {
    /** @type {HTMLElement} */
    #element;

    /** @type {import("./loadingStatusRegistry.js").default} */
    #registry;

    /** @type {() => import("../view/view.js").default | undefined} */
    #getRoot;

    /** @type {() => void} */
    #unsubscribe;

    /** @type {ReturnType<typeof setTimeout> | undefined} */
    #hideTimeout;

    /** @type {Set<View>} */
    #processing = new Set();

    /** @type {Promise<void> | undefined} */
    #processingPaint;

    /** @type {(() => void) | undefined} */
    #finishProcessingPaint;

    /**
     * @param {HTMLElement} element
     * @param {import("./loadingStatusRegistry.js").default} registry
     * @param {() => import("../view/view.js").default | undefined} getRoot
     */
    constructor(element, registry, getRoot) {
        this.#element = element;
        this.#registry = registry;
        this.#getRoot = getRoot;
        this.#unsubscribe = registry.observe(() => this.updateLayout());
        this.updateLayout();
    }

    destroy() {
        this.#unsubscribe();
        clearTimeout(this.#hideTimeout);
        this.#finishProcessingPaint?.();
    }

    /** Derive placement from live consumers, never the source's original owner. */
    #getStatuses() {
        const root = this.#getRoot();
        const startup = root && this.#registry.get(root);
        const launching = startup?.status === "loading";
        const statuses = launching ? [] : Array.from(this.#registry.entries());
        /** @type {Set<DataLoadingEntry>} */
        const startupSources = new Set();

        root?.visit((view) => {
            if (!(view instanceof UnitView) || !view.isVisible()) return;
            const entries = iterateViewDataDependencies(view)
                .map((source) => this.#registry.getSource(source))
                .filter((entry) => entry !== undefined);
            if (launching) {
                for (const entry of entries) startupSources.add(entry);
            } else {
                const status = summarize(entries);
                if (status) statuses.push([view, status]);
            }
        });

        if (launching) {
            const summary = summarize(startupSources);
            // The final source can complete just before the startup graph settles.
            const fallback = this.#processing.has(root)
                ? startupProcessing
                : startup;
            statuses.push([
                root,
                summary && summary.status !== "complete" ? summary : fallback,
            ]);
        }
        return { statuses, launching };
    }

    updateLayout() {
        const { statuses, launching } = this.#getStatuses();
        /** @type {import("lit").TemplateResult[]} */
        const indicators = [];
        /** @type {Set<View>} */
        const processing = new Set();
        /** @type {[View, LoadingStatus] | undefined} */
        let fallback;
        let hasVisibleWithCoords = false;

        for (const [view, status] of statuses) {
            const visible = status.status !== "complete";
            if (!launching && view.coords) {
                hasVisibleWithCoords ||= visible;
                if (status.activity?.phase === "processing")
                    processing.add(view);
                indicators.push(
                    this.#indicator(status, {
                        left: `${view.coords.x}px`,
                        top: `${view.coords.y}px`,
                        width: `${view.coords.width}px`,
                        height: `${view.coords.height}px`,
                    })
                );
            } else if (visible && (!fallback || status.status === "error")) {
                fallback = [view, status];
            }
        }
        if (fallback && !hasVisibleWithCoords) {
            const [view, status] = fallback;
            if (status.activity?.phase === "processing") processing.add(view);
            indicators.push(this.#indicator(status, fullCanvas));
        }

        clearTimeout(this.#hideTimeout);
        if (statuses.some(([, status]) => status.status !== "complete")) {
            this.#element.style.display = "block";
        } else {
            // Stop invisible spinner animations after their fade-out transition.
            this.#hideTimeout = setTimeout(() => {
                this.#element.style.display = "none";
            }, 3000);
        }
        render(indicators, this.#element);

        if (processing.values().some((view) => !this.#processing.has(view))) {
            this.#scheduleProcessingPaint();
        }
        this.#processing = processing;
    }

    #scheduleProcessingPaint() {
        const document = this.#element.ownerDocument;
        const window = document.defaultView;
        if (
            this.#processingPaint ||
            document.visibilityState !== "visible" ||
            !this.#element.isConnected ||
            !window
        )
            return;

        this.#processingPaint = new Promise((resolve) => {
            const finish = () => {
                window.cancelAnimationFrame(frame);
                clearTimeout(deadline);
                document.removeEventListener(
                    "visibilitychange",
                    onVisibilityChange
                );
                this.#processingPaint = undefined;
                this.#finishProcessingPaint = undefined;
                resolve();
            };
            let frame = window.requestAnimationFrame(() => {
                // Frame callbacks run before paint. Leave one frame for the label.
                frame = window.requestAnimationFrame(finish);
            });
            const deadline = setTimeout(finish, 75);
            const onVisibilityChange = () => {
                if (document.hidden) finish();
            };
            document.addEventListener("visibilitychange", onVisibilityChange);
            this.#finishProcessingPaint = finish;
        });
    }

    /** @param {AbortSignal} [signal] */
    waitForProcessingPaint(signal) {
        if (!this.#processing.size || signal?.aborted || !this.#processingPaint)
            return;
        if (!signal) return this.#processingPaint;

        return new Promise((resolve) => {
            const finish = () => {
                signal.removeEventListener("abort", finish);
                resolve();
            };
            signal.addEventListener("abort", finish, { once: true });
            this.#processingPaint.then(finish);
        });
    }

    /**
     * @param {import("./loadingStatusRegistry.js").LoadingStatus} status
     * @param {Record<string, string>} style
     */
    #indicator(status, style) {
        return html`<div style=${styleMap(style)}>
            <div class=${status.status}>
                ${
                    status.status === "error"
                        ? html`<span
                              >Loading
                              failed${status.detail ? html`: ${status.detail}` : nothing}</span
                          >`
                        : html`<img src=${SPINNER} alt="" /><span
                                  >${loadingLabel(status.activity)}</span
                              >`
                }
            </div>
        </div>`;
    }
}

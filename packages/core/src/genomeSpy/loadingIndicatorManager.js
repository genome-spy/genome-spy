import { html, nothing, render } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import { iterateViewDataDependencies } from "../data/dataReadiness.js";
import UnitView from "../view/unitView.js";
import { formatSpecLocation } from "../utils/errorPresentation.js";
import SPINNER from "../img/90-ring-with-bg.svg";

/** @typedef {import("../view/view.js").default} View */
/** @typedef {import("../types/embedApi.js").DataLoadingEntry} DataLoadingEntry */
/** @typedef {Pick<DataLoadingEntry, "status" | "activity"> & {detail?: string}} LoadingStatus */

const fullCanvas = { left: "0px", top: "0px", width: "100%", height: "100%" };

/**
 * @param {Iterable<DataLoadingEntry>} entries
 * @returns {LoadingStatus | undefined}
 */
function summarize(entries) {
    let active = 0;
    /** @type {NonNullable<DataLoadingEntry["activity"]>["phase"] | undefined} */
    let sharedPhase;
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
            activity = entry.activity;
            if (!active) sharedPhase = activity?.phase;
            else if (sharedPhase !== activity?.phase) sharedPhase = undefined;
            active++;
        } else {
            complete = true;
        }
    }

    if (!active) return complete ? { status: "complete" } : undefined;

    if (active > 1) {
        activity =
            sharedPhase === "index" || sharedPhase === "processing"
                ? { phase: sharedPhase }
                : undefined;
    }
    return { status: "loading", activity };
}

/** @param {LoadingStatus} status */
function indicatorLabel({ status, activity, detail }) {
    if (status === "error") {
        return "Loading\nfailed" + (detail ? ": " + detail : "");
    }
    if (activity?.phase === "index") return "Loading index...";
    if (activity?.phase === "processing") return "Processing...";
    if (!activity?.bytes) return "Loading...";

    const { received, total } = activity.bytes;
    return Math.floor((received / total) * 100);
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

    /** @type {{ promise: Promise<void>, restart: () => void, finish: () => void } | undefined} */
    #processingPaint;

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
        this.#processingPaint?.finish();
    }

    updateLayout() {
        const root = this.#getRoot();
        /** @type {Set<DataLoadingEntry>} */
        const unplaced = new Set();
        /** @type {Map<string, import("lit").TemplateResult>} */
        const indicators = new Map();
        /** @type {Set<View>} */
        const processing = new Set();
        let visible = false;

        /** @param {View} view @param {LoadingStatus} status @param {Record<string, string>} style */
        const place = (view, status, style) => {
            visible ||= status.status !== "complete";
            if (status.activity?.phase === "processing") processing.add(view);

            const label = indicatorLabel(status);
            const key = JSON.stringify([style, status.status, label]);
            if (indicators.has(key)) return;
            indicators.set(key, this.#indicator(status.status, label, style));
        };

        // Use the live consumers to place an indicator for shared sources.
        root?.visit((view) => {
            if (!(view instanceof UnitView) || !view.isVisible()) return;
            const entries = iterateViewDataDependencies(view)
                .map((source) => this.#registry.getSource(source))
                .filter((entry) => entry !== undefined);
            const coords = view.coords;
            if (!coords) {
                for (const entry of entries) unplaced.add(entry);
                return;
            }

            const status = summarize(entries);
            if (!status) return;
            place(view, status, {
                left: `${coords.x}px`,
                top: `${coords.y}px`,
                width: `${coords.width}px`,
                height: `${coords.height}px`,
            });
        });

        if (root && !visible) {
            const fallback = summarize(unplaced);
            if (fallback && fallback.status !== "complete") {
                place(root, fallback, fullCanvas);
            }
        }

        clearTimeout(this.#hideTimeout);
        if (visible) {
            this.#element.style.display = "block";
        } else {
            // Stop invisible spinner animations after their fade-out transition.
            this.#hideTimeout = setTimeout(() => {
                this.#element.style.display = "none";
            }, 3000);
        }
        render(indicators.values(), this.#element);

        if (processing.values().some((view) => !this.#processing.has(view))) {
            this.#scheduleProcessingPaint();
        }
        this.#processing = processing;
    }

    #scheduleProcessingPaint() {
        const document = this.#element.ownerDocument;
        const window = document.defaultView;
        if (!window || document.hidden || !this.#element.isConnected) return;
        if (this.#processingPaint) {
            this.#processingPaint.restart();
            return;
        }

        /** @type {PromiseWithResolvers<void>} */
        const { promise, resolve } = Promise.withResolvers();
        let frame = 0;
        const onVisibilityChange = () => {
            if (document.hidden) finish();
        };
        const finish = () => {
            window.cancelAnimationFrame(frame);
            clearTimeout(deadline);
            document.removeEventListener(
                "visibilitychange",
                onVisibilityChange
            );
            this.#processingPaint = undefined;
            resolve();
        };
        const restart = () => {
            window.cancelAnimationFrame(frame);
            // Each newly visible label needs a frame, including overlapping transitions.
            frame = window.requestAnimationFrame(() => {
                frame = window.requestAnimationFrame(finish);
            });
        };
        const deadline = setTimeout(finish, 75);
        this.#processingPaint = { promise, restart, finish };
        document.addEventListener("visibilitychange", onVisibilityChange);
        restart();
    }

    /** @param {AbortSignal} [signal] */
    waitForProcessingPaint(signal) {
        const paint = this.#processingPaint?.promise;
        if (!this.#processing.size || signal?.aborted || !paint) return;
        if (!signal) return paint;

        return new Promise((resolve) => {
            const finish = () => {
                signal.removeEventListener("abort", finish);
                resolve();
            };
            signal.addEventListener("abort", finish, { once: true });
            paint.then(finish);
        });
    }

    /**
     * @param {LoadingStatus["status"]} status
     * @param {string | number} label Text label or download percentage
     * @param {Record<string, string>} style
     */
    #indicator(status, label, style) {
        const text =
            typeof label === "number"
                ? html`Loading (<span class="percentage">${label}</span>%)`
                : label;

        return html`<div style=${styleMap(style)}>
            <div class=${status}>
                ${status === "error" ? nothing : html`<img src=${SPINNER} alt="" />`}
                <span>${text}</span>
            </div>
        </div>`;
    }
}

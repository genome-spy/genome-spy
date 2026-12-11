import { getViewIdentityRegistry } from "../view/viewIdentityRegistry.js";

/**
 * @typedef {import("../view/view.js").default} View
 * @typedef {import("../data/sources/dataSource.js").default} DataSource
 * @typedef {import("../types/viewContext.js").DataLoadingStatus} DataLoadingStatus
 * @typedef {import("../types/embedApi.js").DataLoadingEntry} DataLoadingEntry
 * @typedef {import("../types/embedApi.js").DataLoadingChange} DataLoadingChange
 */

/** Source outcomes for loading observers and indicators. */
export default class LoadingStatusRegistry {
    /** @type {Map<DataSource, DataLoadingEntry>} */
    #sources = new Map();

    /** @type {Map<(change: DataLoadingChange) => void, boolean>} */
    #listeners = new Map();

    /** @type {Set<() => void>} */
    #observers = new Set();

    #nextId = 0;

    /**
     * @param {DataSource} source
     * @param {DataLoadingStatus} status
     * @param {string} [message]
     * @param {DataLoadingEntry["errorPhase"]} [errorPhase]
     * @param {import("../types/embedApi.js").SpecLocation} [errorLocation]
     */
    setSource(source, status, message, errorPhase, errorLocation) {
        if (source.disposed) return;

        let entry = this.#sources.get(source);
        if (!entry) {
            const view = source.view;
            const root = view.getLayoutAncestors().at(-1);
            entry = {
                sourceId: "source-" + this.#nextId++,
                viewId: getViewIdentityRegistry(root).getId(view),
                viewPath: view.getPathString(),
                ...(source.origin === undefined
                    ? {}
                    : { origin: source.origin }),
                status,
            };
            const sourceId = entry.sourceId;
            source.registerDisposer(() => {
                this.#sources.delete(source);
                this.#publish({ type: "remove", sourceId });
            });
        }

        entry = { ...entry, status };
        delete entry.message;
        delete entry.errorPhase;
        delete entry.errorLocation;
        delete entry.activity;
        if (status === "error")
            Object.assign(entry, { message, errorPhase, errorLocation });
        this.#sources.set(source, entry);
        this.#publish({ type: "update", entry });
    }

    /**
     * @param {DataSource} source
     * @param {NonNullable<DataLoadingEntry["activity"]>} activity
     */
    setSourceActivity(source, activity) {
        const current = this.#sources.get(source);
        if (current?.status !== "loading") return;

        const entry = { ...current, activity };
        this.#sources.set(source, entry);
        this.#publish({ type: "update", entry }, true);
    }

    /** @param {DataLoadingChange} change @param {boolean} [activityOnly] */
    #publish(change, activityOnly = false) {
        for (const [listener, outcomesOnly] of this.#listeners) {
            if (activityOnly && outcomesOnly) continue;
            try {
                listener(structuredClone(change));
            } catch (error) {
                // Host callbacks must not turn a successful load into a failed one.
                queueMicrotask(() => {
                    if (typeof globalThis.reportError === "function") {
                        globalThis.reportError(error);
                    } else {
                        throw error;
                    }
                });
            }
        }
        this.invalidateIndicators();
    }

    invalidateIndicators() {
        for (const observer of this.#observers) observer();
    }

    /** @returns {DataLoadingEntry[]} */
    getSnapshot() {
        return Array.from(this.#sources.values(), (entry) =>
            structuredClone(entry)
        );
    }

    /** @param {DataSource} source */
    getSource(source) {
        return this.#sources.get(source);
    }

    /**
     * @param {(change: DataLoadingChange) => void} listener
     * @param {{outcomesOnly?: boolean}} [options]
     */
    subscribe(listener, { outcomesOnly = false } = {}) {
        this.#listeners.set(listener, outcomesOnly);
        return () => {
            this.#listeners.delete(listener);
        };
    }

    /** @param {() => void} observer */
    observe(observer) {
        this.#observers.add(observer);
        return () => {
            this.#observers.delete(observer);
        };
    }

    clear() {
        this.#listeners.clear();
        this.#observers.clear();
        this.#sources.clear();
    }
}

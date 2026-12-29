import { fitsWindow, resolveWindow } from "../../columnar/domainCoverage.js";
import { getSpecErrorLocation } from "../../../utils/specError.js";
import { logError } from "../../../utils/errorPresentation.js";
import {
    activateExprRefProps,
    withoutExprRef,
} from "../../../paramRuntime/exprRef.js";
import { debounce } from "../../../utils/debounce.js";
import {
    getUrlDescriptorExpressions,
    loadUrlDescriptorOrSkip,
    normalizeUrlDescriptors,
    UrlLimitExceededError,
    urlDescriptorKey,
} from "../urlDescriptor.js";
import {
    createDownloadProgress,
    loadingProgressDelay,
} from "../downloadProgress.js";
import { initialMetadata } from "../sourceMetadata.js";
import SingleAxisLazySource from "./singleAxisLazySource.js";

/** @typedef {Uint32Array | Float64Array} CoordinateColumn */
/** @typedef {import("../downloadProgress.js").Activity} Activity */
/** @template D @typedef {{interval: number[], data: D, windowSize?: number, select?:(interval:number[])=>D}} LoadedWindow */

/**
 * @typedef {object} WindowProgress
 * @prop {ReturnType<typeof createDownloadProgress>["update"]} onProgress
 * @prop {() => Promise<void>} beginProcessing
 */

/**
 * @template T
 * @typedef {(discreteInterval: import("../../../genome/genome.js").DiscreteChromosomeInterval, signal: AbortSignal, progress?: WindowProgress) => Promise<T>} DiscreteIntervalLoader
 */

/**
 * @template T
 * @typedef {object} DiscreteIntervalLoaders
 * @prop {DiscreteIntervalLoader<T>} load
 * @prop {(discreteIntervals: import("../../../genome/genome.js").DiscreteChromosomeInterval[], signal: AbortSignal) => Promise<T[]>} [loadBatch]
 */

/**
 * Windowed lazy source with descriptor-keyed handle reuse and one abort signal
 * covering descriptor resolution, interval loading, and publication.
 *
 * @template H
 * @template D
 * @abstract
 */
export default class IntervalUrlSource extends SingleAxisLazySource {
    get isRemoteLazy() {
        return true;
    }

    get coverageGenomeSize() {
        const scale = this.scaleResolution.getScale();
        return "genome" in scale ? scale.genome().totalSize : undefined;
    }

    #abortController = new AbortController();

    /** @type {Map<string, Promise<H>>} */
    #handleCache = new Map();

    /** @type {Promise<void>} */
    #disposalPromise = Promise.resolve();

    /** @type {number | undefined} */
    #lastWindowSize;

    /** Physical coverage may outlive several narrower publications.
     * @type {{interval:number[], windowSize?:number, select:(interval:number[])=>D, handles:H[]} | undefined} */
    #cached;

    /** @type {number[] | undefined} */
    #lastDomain;

    /** @type {((domain: number[]) => boolean) | undefined} */
    #pendingCovers;

    /** A foreground publication is waiting for its worker region to settle. */
    #processingWindow = false;

    /** Whether the loading status is waiting for a replacement read to start. */
    #pendingReload = false;

    /** @type {(interval: number[], windowSize?: number) => any} */
    #debouncedRequest = (interval, windowSize) =>
        this.requestWindow(interval, windowSize);

    /** @type {any} */
    params;

    /** @type {{ loadModules: () => Promise<any>, createHandle: (descriptor: import("../urlDescriptor.js").UrlDescriptor, modules: any) => Promise<H>, disposeHandle?: (handle: H) => void | Promise<void>, cacheKey?: (descriptor: import("../urlDescriptor.js").UrlDescriptor) => string, singleUrl?: boolean, loadsIndex?: boolean }} */
    #options;

    /**
     * @param {import("../../../view/view.js").default} view
     * @param {import("../../../spec/channel.js").PrimaryPositionalChannel} channel
     */
    constructor(view, channel) {
        super(view, channel);
        this.registerDisposer(() => {
            this.#cached = undefined;
            this.#abortController.abort();
            this.#disposalPromise = this.#disposeHandles();
            // Synchronous finalization may have no caller awaiting cleanup.
            void this.#disposalPromise.catch(/** @returns {void} */ () => {});
        });
    }

    /**
     * Keep all fields for diagnostics if a requested root is unknown.
     * @param {ReadonlySet<string>} fields
     */
    requestKnownFields(fields) {
        const available = this.declaredFieldNames;
        if (available && fields.isSubsetOf(new Set(available)))
            this.requestedFields = [...fields];
    }

    /**
     * @protected
     * @param {string} name
     */
    shouldLoadField(name) {
        return this.requestedFields?.includes(name) ?? true;
    }

    /**
     * Waits for pending handle acquisitions and retained handles to close.
     *
     * @returns {Promise<void>}
     */
    whenDisposed() {
        return this.#disposalPromise;
    }

    async #disposeHandles() {
        const handles = Array.from(this.#handleCache.values());
        this.#handleCache.clear();

        const results = await Promise.allSettled(
            handles.map(async (promise) => {
                /** @type {H} */
                let handle;
                try {
                    handle = await promise;
                } catch {
                    // Failed acquisitions must release their partial resources.
                    return;
                }
                await this.#options.disposeHandle?.(handle);
            })
        );
        const failure = results.find((result) => result.status === "rejected");
        if (failure) throw failure.reason;
    }

    /**
     * Descriptor changes replace the backing data. Window changes can reuse
     * the existing handles and request coverage again.
     *
     * @template {{ url: unknown, windowSize?: unknown }} P
     * @param {P} params
     * @param {{ descriptorKeys?: (keyof P)[], windowKeys?: (keyof P)[], invalidateWindow?: boolean }} [options]
     * @protected
     */
    activateUrlParams(params, options = {}) {
        const { descriptorKeys, windowKeys, invalidateWindow } = options;
        return activateExprRefProps(
            this.paramRuntime,
            params,
            (props) => {
                if (
                    props.has("url") ||
                    descriptorKeys?.some((key) => props.has(key))
                ) {
                    this.reloadUrlDescriptors();
                } else if (
                    windowKeys
                        ? windowKeys.some((key) => props.has(key))
                        : props.has("windowSize")
                ) {
                    if (invalidateWindow) this.invalidateData();
                    this.reloadLastDomain();
                }
            },
            (disposer) => this.registerDisposer(disposer),
            getUrlDescriptorExpressions(params.url)
        );
    }

    /**
     * @template M
     * @param {{
     *     loadModules: () => Promise<M>,
     *     createHandle: (descriptor: import("../urlDescriptor.js").UrlDescriptor, modules: M) => Promise<H>,
     *     disposeHandle?: (handle: H) => void | Promise<void>,
     *     cacheKey?: (descriptor: import("../urlDescriptor.js").UrlDescriptor) => string,
     *     singleUrl?: boolean,
     *     loadsIndex?: boolean,
     * }} options
     * @protected
     */
    setupUrlLoading(options) {
        this.#options = options;

        let handleDomain = this.onDomainChanged.bind(this);
        let cancel;
        const wait = () => withoutExprRef(this.params.debounce);
        const mode = this.params.debounceMode;
        if (mode == "domain") {
            const debounced = debounce(handleDomain, wait, false);
            handleDomain = debounced;
            cancel = debounced.cancel;
        } else if (mode == "window") {
            const request = debounce(this.#debouncedRequest, wait, false);
            this.#debouncedRequest = request;
            cancel = request.cancel;
        } else {
            throw new Error("Invalid debounceMode: " + mode);
        }

        this.registerDisposer(cancel);
        this.onDomainChanged = (/** @type {number[]} */ domain) => {
            this.#lastDomain = domain;
            if (this.#cached && this.#selectCached(domain, cancel)) return;
            if (this.#pendingCovers && !this.#pendingCovers(domain)) {
                // The worker can still be processing the last accepted window.
                this.#abortRead();
                if (!this.#processingWindow) this.setLoadingStatus("complete");
            }
            handleDomain(domain);
        };
    }

    /**
     * Publish before the domain debounce so detail transforms never see the
     * full overview on a covered zoom. Only network reads need to wait.
     * @param {number[]} domain
     * @param {()=>void} cancel
     */
    #selectCached(domain, cancel) {
        const size = this.#getWindowSizeForDomain(domain);
        if (size === undefined || !Number.isInteger(size)) return false;
        const cached = this.#cached;
        // Keep the usual two-bin retention while viewing the original
        // resolution. A finer resolution must converge to its exact bounds.
        const last = this._lastLoadedDomain;
        const interval = resolveWindow(
            domain,
            size,
            this.genome.totalSize,
            size === cached.windowSize ? last : undefined,
            this.#lastWindowSize
        );
        if (!this.covers(interval, cached.interval)) return false;

        cancel();
        if (this.#pendingCovers) {
            this.#abortRead();
            this.#pendingReload = true;
        }
        this.#completeSkippedReload();
        this.#lastWindowSize = size;
        if (last && last[0] === interval[0] && last[1] === interval[1])
            return true;

        this.publishWindow(cached.select(interval), interval, cached.handles);
        return true;
    }

    /** @protected */
    reloadUrlDescriptors() {
        this.#abortRead();
        this.#processingWindow = false;
        this.invalidateData();
        this.#pendingReload = true;
        this.setLoadingStatus("loading");
        this.onDomainChanged(this.scaleResolution.getDomain());
    }

    /**
     * @param {number[]} [domain] Defaults to the latest known domain.
     * @protected
     */
    reloadLastDomain(domain) {
        this.#pendingReload ||= !!this.#pendingCovers || this.#processingWindow;
        this.#abortRead();
        this.#processingWindow = false;
        // The domain listener can already have selected this size in the
        // same parameter transaction. Avoid publishing that selection twice.
        if (!this.#cached || this.#lastWindowSize !== this.params.windowSize)
            this._lastLoadedDomain = undefined;
        this.onDomainChanged(
            domain ?? this.#lastDomain ?? this.scaleResolution.getDomain()
        );
    }

    invalidateData() {
        this.#cached = undefined;
        super.invalidateData();
        // Panning retains the published data. Only a change to the backing
        // data invalidates its coverage, even if a replacement read fails.
        const name = this.params.metadataParam;
        if (name === undefined) return;
        const previous = this.paramRuntime.getValue(name);
        if (previous.loadedDomain !== null) {
            this.view.setSourceMetadata(
                Object.freeze({ ...previous, loadedDomain: null })
            );
        }
    }

    /** @param {number[]} domain */
    requestDataForDomain(domain) {
        this.reloadLastDomain(domain);
    }

    /** @param {number[]} domain Linearized domain */
    onDomainChanged(domain) {
        const windowSize = this.#getWindowSizeForDomain(domain);
        if (windowSize !== undefined && !this.#pendingCovers) {
            const interval = this.getChangedWindow(domain, windowSize);
            if (interval) {
                this.#debouncedRequest(interval, windowSize);
                return;
            }
        }
        this.#completeSkippedReload();
    }

    /**
     * @param {number[]} domain
     * @returns {number | undefined}
     */
    #getWindowSizeForDomain(domain) {
        const windowSize = withoutExprRef(this.params.windowSize);
        return fitsWindow(domain, windowSize) ? windowSize : undefined;
    }

    #abortRead() {
        this.#pendingCovers = undefined;
        this.#abortController.abort();
    }

    beginWindowProcessing() {
        // A background prefetch must not start a loading indicator.
        if (this.#pendingCovers) this.#processingWindow = true;
    }

    /** @param {unknown} [error] */
    finishWindowProcessing(error) {
        if (!this.#processingWindow) return;
        this.#processingWindow = false;
        if (error !== undefined) {
            this.#abortRead();
            this.#cached = undefined;
            this._lastLoadedDomain = undefined;
            this.setLoadingStatus(
                "error",
                error instanceof Error ? error.message : String(error),
                "processing"
            );
        } else if (!this.#pendingCovers) {
            this.setLoadingStatus("complete");
        }
    }

    #completeSkippedReload() {
        if (this.#pendingReload) {
            this.#pendingReload = false;
            this.setLoadingStatus("complete");
        }
    }

    /** @param {number[]} interval */
    #coversCurrentDomain(interval) {
        const domain = this.#lastDomain;
        if (!domain) return true;
        if (this.#getWindowSizeForDomain(domain) === undefined) return false;

        return this.covers(domain, interval);
    }

    /**
     * @param {number[]} domain
     * @protected
     */
    queueDomain(domain) {
        if (!this.#pendingCovers) this.#debouncedRequest(domain);
    }

    /**
     * Once the header is available, a pending read can survive viewport changes
     * that still need the same data. Cancel obsolete reads before debounce.
     * @protected
     * @param {number[]} interval
     * @param {(domain: number[]) => boolean} matchesResolution
     */
    trackWindow(interval, matchesResolution) {
        this.#pendingCovers = (domain) =>
            this.covers(domain, interval) && matchesResolution(domain);
    }

    /**
     * @param {number[]} domain
     * @param {number} [windowSize]
     */
    async requestWindow(domain, windowSize) {
        if (this.disposed) return;
        if (windowSize !== undefined && !this.#coversCurrentDomain(domain)) {
            this.#completeSkippedReload();
            return;
        }

        this.#pendingReload = false;
        // A cache hit can still depend on the previous worker result.
        this.#abortController.abort();
        this.#pendingCovers =
            windowSize === undefined
                ? (next) => next[0] === domain[0] && next[1] === domain[1]
                : () => this.#coversCurrentDomain(domain);
        this.#abortController = new AbortController();
        const signal = this.#abortController.signal;

        const { loadingStatusRegistry } = this.view.context.dataFlow;
        /** @param {Activity} activity */
        const report = (activity) =>
            loadingStatusRegistry.setSourceActivity(this, activity);
        const meter = createDownloadProgress(performance.now(), signal, report);
        /** @type {WindowProgress} */
        const progress = {
            onProgress: meter.update,
            beginProcessing: async () => {
                if (!meter.finish() || signal.aborted) return;
                report({ phase: "processing" });
                await this.view.context.waitForDataProcessingPaint?.(signal);
                signal.throwIfAborted();
            },
        };

        /** @type {import("../../../types/embedApi.js").DataLoadingEntry["errorPhase"]} */
        let errorPhase;
        try {
            const reused = this.canReuseWindow(domain);
            if (!reused) {
                this.setLoadingStatus("loading");
                const handles = await this.#getHandles(signal, report);
                signal.throwIfAborted();

                const loaded = handles.length
                    ? await this.loadWindow(domain, handles, signal, progress)
                    : { interval: domain };
                signal.throwIfAborted();
                if (loaded) {
                    errorPhase = "processing";
                    this.#publishLoaded(loaded, handles, windowSize);
                }
            }

            if (signal.aborted) return;
            if (this.#processingWindow) {
                const activity =
                    loadingStatusRegistry.getSource(this)?.activity;
                if (activity?.phase !== "processing")
                    report({ phase: "processing" });
            } else if (
                !reused ||
                loadingStatusRegistry.getSource(this)?.status === "loading"
            ) {
                this.setLoadingStatus("complete");
            }
            this.onWindowReady(domain, signal);
        } catch (e) {
            if (signal.aborted) return;
            this.#processingWindow = false;
            this.#cached = undefined;
            this._lastLoadedDomain = undefined;
            logError(e);
            this.setLoadingStatus(
                "error",
                e.message,
                errorPhase,
                getSpecErrorLocation(e)
            );
        } finally {
            meter.finish();
            if (signal === this.#abortController.signal) {
                this.#pendingCovers = undefined;
            }
        }
    }

    /**
     * Checks coverage before announcing a new load for a domain.
     * @param {number[]} _domain
     * @protected
     */
    canReuseWindow(_domain) {
        return false;
    }

    /**
     * Lets sources schedule optional work after publishing or reusing a window.
     * The signal is aborted on the next request, invalidation, or disposal.
     * @param {number[]} _domain
     * @param {AbortSignal} _signal
     * @protected
     */
    onWindowReady(_domain, _signal) {}

    /**
     * @param {number[]} interval
     * @param {H[]} handles
     * @param {AbortSignal} signal
     * @param {WindowProgress} progress
     * @returns {Promise<LoadedWindow<D> | undefined>}
     * @protected
     * @abstract
     */
    async loadWindow(interval, handles, signal, progress) {
        return undefined;
    }

    /**
     * @param {D} data
     * @param {number[]} interval
     * @param {H[]} handles
     * @protected
     */
    publishWindow(data, interval, handles) {
        this.publishData(
            /** @type {import("./singleAxisLazySource.js").WindowData} */ (
                data
            ),
            interval
        );
    }

    /**
     * @template R
     * @param {number[]} interval
     * @param {DiscreteIntervalLoader<R> | DiscreteIntervalLoaders<R>} loader
     * @param {AbortSignal} signal
     * @param {WindowProgress} [progress]
     * @returns {Promise<R[]>}
     * @protected
     */
    async discretizeAndLoad(interval, loader, signal, progress) {
        const discreteIntervals =
            this.genome.continuousToDiscreteChromosomeIntervals(interval);
        const loaders = typeof loader == "function" ? { load: loader } : loader;
        // Independent reads do not share a byte total.
        const singleRead =
            discreteIntervals.length === 1 ? progress : undefined;
        const result = loaders.loadBatch
            ? await loaders.loadBatch(discreteIntervals, signal)
            : await Promise.all(
                  discreteIntervals.map((d) =>
                      loaders.load(d, signal, singleRead)
                  )
              );
        if (result.length !== discreteIntervals.length) {
            throw new Error(
                "Batched lazy loader must return one chunk per interval."
            );
        }
        return result;
    }

    /**
     * @param {number[]} interval
     * @param {number} windowSize
     * @returns {number[] | undefined}
     * @protected
     */
    getChangedWindow(interval, windowSize) {
        // A failed read clears coverage even if the previous rows remain visible.
        const last = this._lastLoadedDomain;
        const next = resolveWindow(
            interval,
            windowSize,
            this.genome.totalSize,
            last,
            this.#lastWindowSize
        );
        return next === last ? undefined : next;
    }

    /**
     * @param {number[]} interval
     * @param {number} windowSize
     * @protected
     */
    quantizeWindow(interval, windowSize) {
        return resolveWindow(interval, windowSize, this.genome.totalSize);
    }

    /** @param {AbortSignal} signal @param {(activity: Activity) => void} report */
    async #getHandles(signal, report) {
        const descriptors = await this.#normalize();
        signal.throwIfAborted();
        if (!descriptors.length) return [];

        const modules = await this.#options.loadModules();
        signal.throwIfAborted();
        let showedIndex = false;
        const timer = this.#options.loadsIndex
            ? setTimeout(() => {
                  if (signal.aborted) return;
                  showedIndex = true;
                  report({ phase: "index" });
              }, loadingProgressDelay)
            : undefined;
        try {
            const handles = await Promise.all(
                descriptors.map((descriptor) =>
                    loadUrlDescriptorOrSkip(descriptor, () =>
                        this.#getHandle(descriptor, modules)
                    )
                )
            );
            signal.throwIfAborted();
            if (showedIndex) report({ phase: "download" });
            return handles.filter((handle) => handle !== undefined);
        } finally {
            clearTimeout(timer);
        }
    }

    /**
     * @param {import("../urlDescriptor.js").UrlDescriptor} descriptor
     * @param {any} modules
     */
    #getHandle(descriptor, modules) {
        const key =
            this.#options.cacheKey?.(descriptor) ??
            urlDescriptorKey(descriptor);
        let promise = this.#handleCache.get(key);
        if (!promise) {
            promise = this.#options
                .createHandle(descriptor, modules)
                .catch((error) => {
                    this.#handleCache.delete(key);
                    throw error;
                });
            this.#handleCache.set(key, promise);
        }
        return promise;
    }

    async #normalize() {
        const options = {
            url: this.params.url,
            indexUrl: this.params.indexUrl,
            baseUrl: this.view.getBaseUrl(),
            paramRuntime: this.paramRuntime,
        };
        try {
            const descriptors = await normalizeUrlDescriptors(options);
            if (this.#options.singleUrl && descriptors.length !== 1) {
                throw new Error(
                    `Data source "${this.label}" supports exactly one resolved URL.`
                );
            }
            return descriptors;
        } catch (e) {
            if (e instanceof UrlLimitExceededError) return [];
            throw e;
        }
    }

    /**
     * An empty descriptor list covers the requested interval without reader data.
     * @param {LoadedWindow<D> | {interval: number[]}} loaded
     * @param {H[]} handles
     * @param {number} [windowSize]
     */
    #publishLoaded(loaded, handles, windowSize) {
        this.#cached =
            "select" in loaded && loaded.select
                ? {
                      interval: loaded.interval,
                      windowSize,
                      select: loaded.select,
                      handles,
                  }
                : undefined;
        const loadedDomain = Array.from(loaded.interval);
        this.#processingWindow = false;
        this._lastLoadedDomain = loadedDomain;

        if ("data" in loaded) {
            this.#lastWindowSize = loaded.windowSize ?? windowSize;
            this.publishWindow(loaded.data, loaded.interval, handles);
        } else {
            const { type, metadataParam } = this.params;
            const metadata =
                metadataParam === undefined ? undefined : initialMetadata(type);
            this.#lastWindowSize = windowSize;
            this.reset();
            this.complete({ status: "ready", loadedDomain, metadata });
        }
    }
}

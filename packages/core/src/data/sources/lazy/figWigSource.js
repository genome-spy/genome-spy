import { withoutExprRef } from "../../../paramRuntime/exprRef.js";
import { createFigWigReader } from "./figWigWindow.js";
import { windowReaderHandles } from "./windowReader.js";
import IntervalUrlSource from "./intervalUrlSource.js";
import { registerBuiltInLazyDataSource } from "./lazyDataSourceRegistry.js";

/** @typedef {import("./figWigWindow.js").FigWigHandle} FigWigHandle */
/** @typedef {import("./singleAxisLazySource.js").WindowBlock} WindowBlock */
/** @typedef {import("./intervalUrlSource.js").WindowProgress} WindowProgress */
/** @typedef {{ binSize: number, source: import("./figWigWindow.js").WindowRequest["source"], blockSize: number }} FigWigResolution */
/** @typedef {{handle: FigWigHandle, resolution: FigWigResolution, cache: boolean, selection?: string[]}} FigWigWindow */
/** @typedef {{ block: WindowBlock, window: FigWigWindow, trackCount: number } | []} FigWigPublication */
/** @typedef {import("./figWigWindow.js").FigWigChromosomeRead} FigWigChromosomeRead */

const maxBinsPerBlock = 128;

/** @extends {IntervalUrlSource<FigWigHandle, FigWigPublication>} */
export default class FigWigSource extends IntervalUrlSource {
    /** @type {FigWigWindow | undefined} */
    #published;

    /** Replaced during worker placement, before the first handle opens. */
    windowReader = createFigWigReader();

    /**
     * @param {import("../../../spec/data.js").FigWigData} params
     * @param {import("../../../view/view.js").default} view
     */
    constructor(params, view) {
        const paramsWithDefaults = {
            pixelsPerBin: 2,
            maxSummaryPixels: 4,
            mode: /** @type {const} */ ("fast"),
            channel: /** @type {const} */ ("x"),
            debounce: 200,
            debounceMode: /** @type {const} */ ("window"),
            ...params,
        };
        super(view, paramsWithDefaults.channel);

        this.params = this.activateUrlParams(paramsWithDefaults, {
            descriptorKeys: ["indexUrl"],
            windowKeys: ["tracks", "pixelsPerBin", "maxSummaryPixels", "mode"],
            invalidateWindow: true,
        });

        if (!this.params.url) {
            throw new Error("No URL provided for FigWigSource");
        }

        this.setupUrlLoading({
            singleUrl: true,
            ...windowReaderHandles(this),
        });
    }

    get label() {
        return "figWigSource";
    }

    /** @param {number[]} domain */
    onDomainChanged(domain) {
        this.queueDomain(domain);
    }

    /** @param {number[]} domain */
    canReuseWindow(domain) {
        const published = this.#published;
        if (!published || !this.#covers(domain)) return false;

        const { binSize, source } = this.#getResolution(
            domain[1] - domain[0],
            published.handle
        );
        return (
            binSize === published.resolution.binSize &&
            source === published.resolution.source
        );
    }

    /** @param {number[]} domain @param {number[]} [coverage] */
    #covers(domain, coverage = this._lastLoadedDomain) {
        if (!coverage) return false;
        const start = Math.max(0, domain[0]);
        const end = Math.min(this.genome.totalSize, domain[1]);
        return start < end && start >= coverage[0] && end <= coverage[1];
    }

    /**
     * @param {number[]} domain
     * @param {FigWigHandle[]} handles
     * @param {AbortSignal} signal
     * @param {WindowProgress} progress
     */
    async loadWindow(domain, [handle], signal, progress) {
        const span = domain[1] - domain[0];
        const resolution = this.#getResolution(span, handle);
        const { binSize } = resolution;
        const selection = withoutExprRef(this.params.tracks);
        if (
            selection !== undefined &&
            (!Array.isArray(selection) ||
                selection.some((track) => typeof track !== "string"))
        ) {
            throw new Error("Figwig tracks must be an array of track names.");
        }

        // Keep a full grid step beyond each visible edge, even when it already
        // lands on a grid boundary. Rounding can add up to one more step.
        const paddingLimit = 2 ** Math.floor(Math.log2(Math.max(1, span / 16)));
        const padding = Math.min(binSize * 32, paddingLimit);
        const interval = this.quantizeWindow(
            [domain[0] - padding, domain[1] + padding],
            padding
        );
        if (selection?.length === 0) {
            return {
                interval,
                data: {
                    block: { length: 0, columns: {} },
                    window: { handle, resolution, cache: false },
                    trackCount: 0,
                },
            };
        }

        // When one bin already spans much of the viewport, snapping to a
        // whole cache block could turn a small raw read into a broad one.
        const window = {
            handle,
            resolution,
            selection,
            cache: binSize <= span / 8,
        };
        const request = this.#planWindow(interval, window);
        const result = await this.windowReader.read([handle.id], request, {
            signal,
            ...progress,
        });
        return { interval, data: { ...result, window } };
    }

    /**
     * @param {number} span
     * @param {FigWigHandle} handle
     * @returns {FigWigResolution}
     */
    #getResolution(span, { finest, summarySource }) {
        const pixelsPerBin = withoutExprRef(this.params.pixelsPerBin);
        if (!Number.isFinite(pixelsPerBin) || pixelsPerBin <= 0) {
            throw new Error("Figwig pixelsPerBin must be a positive number.");
        }
        const maxSummaryPixels = withoutExprRef(this.params.maxSummaryPixels);
        if (!Number.isFinite(maxSummaryPixels) || maxSummaryPixels < 0) {
            throw new Error(
                "Figwig maxSummaryPixels must be a nonnegative number."
            );
        }
        const mode = withoutExprRef(this.params.mode);
        if (mode !== "exact" && mode !== "fast") {
            throw new Error('Figwig mode must be "exact" or "fast".');
        }

        const length = this.scaleResolution.getAxisLength() || 700;
        const basesPerPixel = span / length;
        const desiredBinSize = Math.max(
            1,
            Math.ceil(basesPerPixel * pixelsPerBin)
        );
        const useSummaries =
            mode === "fast" &&
            (desiredBinSize >= finest ||
                finest / basesPerPixel <= maxSummaryPixels);
        const unit = useSummaries ? finest : 1;
        const binSize =
            unit *
            2 ** Math.ceil(Math.log2(Math.max(1, desiredBinSize / unit)));

        // Bound block size using the coarsest screen width a bin can have at
        // this level. A small zoom within the level keeps the block grid.
        const maxBinPixels = useSummaries
            ? Math.max(pixelsPerBin * 2, maxSummaryPixels)
            : pixelsPerBin * 2;
        const blockLimit = Math.min(
            maxBinsPerBlock,
            length / (8 * maxBinPixels)
        );
        const binsPerBlock =
            2 ** Math.floor(Math.log2(Math.max(1, blockLimit)));
        return {
            binSize,
            source: useSummaries ? summarySource : "values",
            blockSize: binSize * binsPerBlock,
        };
    }

    /**
     * @param {FigWigPublication} data
     * @param {number[]} interval
     */
    publishWindow(data, interval) {
        const loaded = Array.isArray(data) ? undefined : data;
        const resolution = loaded?.window.resolution;
        const metadata =
            this.params.metadataParam === undefined
                ? undefined
                : {
                      rowCount: loaded?.block.length ?? 0,
                      trackCount: loaded?.trackCount ?? 0,
                      binSize: resolution?.binSize ?? 0,
                      useSummaries: resolution
                          ? resolution.source !== "values"
                          : false,
                  };
        this.publishData(loaded?.block ?? [], interval, metadata);
        this.#published = loaded?.window;
    }

    /**
     * @param {number[]} domain
     * @param {AbortSignal} signal
     */
    onWindowReady(domain, signal) {
        const window = this.#published;
        if (!window?.cache || !this.view.isVisible()) return;

        const span = domain[1] - domain[0];
        if (this.#covers([domain[0] - span / 4, domain[1] + span / 4])) return;

        void this.#prefetch(domain, window, signal).catch(() => {
            // The visible data is ready. A demand read can report any error
            // if the user subsequently moves into this range.
        });
    }

    /**
     * @param {number[]} domain
     * @param {FigWigWindow} window
     * @param {AbortSignal} signal
     */
    async #prefetch(domain, window, signal) {
        const { handle, resolution } = window;
        const { blockSize } = resolution;
        const margin = (domain[1] - domain[0]) / 2;
        const interval = this.quantizeWindow(
            [domain[0] - margin, domain[1] + margin],
            blockSize
        );
        const isCurrent = () => {
            if (
                signal.aborted ||
                this.#published !== window ||
                !this.view.isVisible()
            ) {
                return false;
            }
            const viewport = this.scaleResolution.getDomain();
            return (
                this.#covers(viewport, interval) &&
                this.canReuseWindow(viewport)
            );
        };

        const request = this.#planWindow(interval, window);
        const regions = request.plan.flatMap(({ regions }) => regions);
        const midpoint = (domain[0] + domain[1]) / 2;
        const distances = regions.map(({ refName, start, end }) =>
            Math.abs(
                this.genome.toContinuous(refName, (start + end) / 2) - midpoint
            )
        );
        request.prefetchOrder = Array.from(regions.keys()).sort(
            (a, b) => distances[a] - distances[b]
        );
        const result = await this.windowReader.read([handle.id], request, {
            signal,
            isCurrent,
        });
        // A foreground request or layout change can win while the reader packs the margin.
        if (result && isCurrent())
            this.publishWindow({ ...result, window }, interval);
    }

    /**
     * @param {number[]} interval
     * @param {FigWigWindow} window
     * @returns {import("./figWigWindow.js").WindowRequest}
     */
    #planWindow(interval, { handle, resolution, selection, cache }) {
        const { binSize, source, blockSize } = resolution;
        const alignment = cache ? blockSize : source === "values" ? 1 : binSize;
        const intervals =
            this.genome.continuousToDiscreteChromosomeIntervals(interval);
        /** @type {FigWigChromosomeRead[]} */
        const plan = [];
        for (const { chrom, startPos: start, endPos } of intervals) {
            const length = handle.chromosomeLengths.get(chrom) ?? 0;
            const end = Math.min(endPos, length);
            if (start >= end) continue;

            const first = Math.floor(start / alignment) * alignment;
            const last = Math.min(
                Math.ceil(end / alignment) * alignment,
                length
            );
            const step = cache ? blockSize : last - first;
            const regions = [];
            for (let pos = first; pos < last; pos += step) {
                regions.push({
                    refName: chrom,
                    start: pos,
                    end: Math.min(pos + step, last),
                });
            }
            plan.push({ start, end, regions });
        }
        return {
            plan,
            binSize,
            source,
            selection,
            cache,
            fields: handle.fields,
        };
    }
}

registerBuiltInLazyDataSource("figwig", FigWigSource);

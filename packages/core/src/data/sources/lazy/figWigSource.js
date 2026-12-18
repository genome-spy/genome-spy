import { withoutExprRef } from "../../../paramRuntime/paramUtils.js";
import { allocateDictionaryColumn } from "../../columnar/dictionaryColumn.js";
import { markDenseColumn } from "../../columnar/fields.js";
import FigWigBinCache, { runFigWigBackgroundTask } from "./figWigBinCache.js";
import IntervalUrlSource, {
    checkDescriptorField,
} from "./intervalUrlSource.js";
import { registerBuiltInLazyDataSource } from "./lazyDataSourceRegistry.js";

/**
 * @typedef {object} FigWigHandle
 * @prop {import("@genome-spy/figwig").FigWig} reader
 * @prop {Map<string, number>} chromosomeLengths
 * @prop {number} tileSize
 * @prop {import("../urlDescriptor.js").UrlDescriptor["fields"]} fields
 */

/** @typedef {import("../../columnar/block.js").Block} Block */
/** @typedef {import("@genome-spy/figwig").Region} Region */
/** @typedef {import("@genome-spy/figwig").Track} Track */
/** @typedef {import("./figWigBinCache.js").FigWigBins} FigWigBins */
/** @typedef {import("./intervalUrlSource.js").WindowProgress} WindowProgress */
/** @typedef {{ tileSize: number, binSize: number, useSummaries: boolean, blockSize: number }} FigWigResolution */
/** @typedef {{handle: FigWigHandle, resolution: FigWigResolution, tracks?: readonly Track[]}} FigWigWindow */
/** @typedef {{ block: Block, window: FigWigWindow, trackCount: number } | []} FigWigPublication */
/** @typedef {{start: number, end: number, regions: Region[]}} FigWigChromosomeRead */

const maxBinsPerBlock = 128;

/** @extends {IntervalUrlSource<FigWigHandle, FigWigPublication>} */
export default class FigWigSource extends IntervalUrlSource {
    /** @type {FigWigWindow | undefined} */
    #published;

    #bins = new FigWigBinCache();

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
            windowKeys: ["tracks", "pixelsPerBin", "maxSummaryPixels", "mode"],
            invalidateWindow: true,
        });

        if (!this.params.url) {
            throw new Error("No URL provided for FigWigSource");
        }

        this.setupUrlLoading({
            singleUrl: true,
            loadModules: loadFigWigModules,
            createHandle: async (descriptor, { FigWig, RemoteFile }) => {
                const reader = new FigWig({
                    filehandle: new RemoteFile(descriptor.url),
                });
                try {
                    const header = await reader.getHeader();
                    return {
                        reader,
                        tileSize: header.tileSize,
                        chromosomeLengths: new Map(
                            header.chromosomes.map((c) => [c.name, c.length])
                        ),
                        fields: descriptor.fields,
                    };
                } catch (error) {
                    await reader.close();
                    throw error;
                }
            },
            disposeHandle: (handle) => handle.reader.close(),
        });
        this.registerDisposer(() => this.#bins.clear());
    }

    get label() {
        return "figWigSource";
    }

    /** @param {number[]} domain */
    onDomainChanged(domain) {
        this.queueDomain(domain);
    }

    reloadUrlDescriptors() {
        this.#bins.clear();
        super.reloadUrlDescriptors();
    }

    /** @param {number[]} domain */
    canReuseWindow(domain) {
        const published = this.#published?.resolution;
        if (!published || !this.#covers(domain)) return false;

        const { binSize, useSummaries } = this.#getResolution(
            domain[1] - domain[0],
            published.tileSize
        );
        return (
            binSize === published.binSize &&
            useSummaries === published.useSummaries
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
        const resolution = this.#getResolution(span, handle.tileSize);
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
                    window: { handle, resolution },
                    trackCount: 0,
                },
            };
        }

        // When one bin already spans much of the viewport, snapping to a
        // whole cache block could turn a small raw read into a broad one.
        const tracks =
            binSize <= span / 8
                ? await handle.reader.selectTracks(selection, { signal })
                : undefined;
        const window = { handle, resolution, tracks };
        const options = binOptions(resolution, signal, progress);
        const plan = this.#planWindow(interval, window);
        const regions = plan.flatMap((chromosome) => chromosome.regions);
        const batches = tracks
            ? await this.#bins.read(handle.reader, regions, tracks, options)
            : await handle.reader.getBinsMulti(regions, {
                  ...options,
                  tracks: selection,
              });
        await progress.beginProcessing();
        signal.throwIfAborted();
        const block = packBins(plan, batches, binSize, handle.fields);
        return {
            interval,
            data: { block, window, trackCount: batches[0]?.tracks.length ?? 0 },
        };
    }

    /**
     * @param {number} span
     * @param {number} tileSize
     * @returns {FigWigResolution}
     */
    #getResolution(span, tileSize) {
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
            (desiredBinSize >= tileSize ||
                tileSize / basesPerPixel <= maxSummaryPixels);
        const unit = useSummaries ? tileSize : 1;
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
            tileSize,
            binSize,
            useSummaries,
            blockSize: binSize * binsPerBlock,
        };
    }

    /**
     * @param {FigWigPublication} data
     * @param {number[]} interval
     */
    publishInterval(data, interval) {
        const loaded = Array.isArray(data) ? undefined : data;
        const resolution = loaded?.window.resolution;
        const metadata =
            this.params.metadataParam === undefined
                ? undefined
                : {
                      rowCount: loaded?.block.length ?? 0,
                      trackCount: loaded?.trackCount ?? 0,
                      binSize: resolution?.binSize ?? 0,
                      useSummaries: resolution?.useSummaries ?? false,
                      windowSpan: interval[1] - interval[0],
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
        if (!window?.tracks || !this.view.isVisible()) return;

        const span = domain[1] - domain[0];
        if (this.#covers([domain[0] - span / 4, domain[1] + span / 4])) return;

        void this.#prefetch(domain, window, window.tracks, signal).catch(() => {
            // The visible data is ready. A demand read can report any error
            // if the user subsequently moves into this range.
        });
    }

    /**
     * @param {number[]} domain
     * @param {FigWigWindow} window
     * @param {readonly Track[]} tracks
     * @param {AbortSignal} signal
     */
    async #prefetch(domain, window, tracks, signal) {
        const { handle, resolution } = window;
        const { blockSize, binSize } = resolution;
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

        const plan = this.#planWindow(interval, window);
        const options = binOptions(resolution, signal);
        const regions = plan.flatMap((chromosome) => chromosome.regions);
        if (
            !regions.length ||
            !this.#bins.canRetain(regions, tracks, options)
        ) {
            return;
        }

        const midpoint = (domain[0] + domain[1]) / 2;
        const distances = regions.map(({ chromosome, start, end }) =>
            Math.abs(
                this.genome.toContinuous(chromosome, (start + end) / 2) -
                    midpoint
            )
        );
        const nearestFirst = Array.from(regions.keys()).sort(
            (a, b) => distances[a] - distances[b]
        );
        /** @type {FigWigBins[]} */
        const batches = new Array(regions.length);
        for (const index of nearestFirst) {
            if (!isCurrent()) return;
            [batches[index]] = await this.#bins.read(
                handle.reader,
                [regions[index]],
                tracks,
                options,
                true
            );
        }

        await runFigWigBackgroundTask(() => {
            if (!isCurrent()) return;
            const block = packBins(plan, batches, binSize, handle.fields);
            this.publishInterval(
                { block, window, trackCount: tracks.length },
                interval
            );
        }, signal);
    }

    /**
     * @param {number[]} interval
     * @param {FigWigWindow} window
     * @returns {FigWigChromosomeRead[]}
     */
    #planWindow(interval, { handle, resolution, tracks }) {
        const { binSize, useSummaries, blockSize } = resolution;
        const alignment = tracks ? blockSize : useSummaries ? binSize : 1;
        const intervals =
            this.genome.continuousToDiscreteChromosomeIntervals(interval);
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
            const step = tracks ? blockSize : last - first;
            const regions = [];
            for (let pos = first; pos < last; pos += step) {
                regions.push({
                    chromosome: chrom,
                    start: pos,
                    end: Math.min(pos + step, last),
                });
            }
            plan.push({ start, end, regions });
        }
        return plan;
    }
}

/**
 * @param {FigWigResolution} resolution
 * @param {AbortSignal} signal
 * @param {WindowProgress} [progress]
 * @returns {import("@genome-spy/figwig").BinOptions & {signal: AbortSignal}}
 */
function binOptions({ binSize, useSummaries }, signal, progress) {
    return {
        binSize,
        aggregation: "mean",
        missing: useSummaries ? "zero" : "omit",
        requireSummaries: useSummaries,
        signal,
        onProgress: progress?.onProgress,
    };
}

/**
 * @param {FigWigChromosomeRead[]} plan
 * @param {FigWigBins[]} batches
 * @param {number} binSize
 * @param {FigWigHandle["fields"]} fields
 * @returns {Block}
 */
function packBins(plan, batches, binSize, fields) {
    let batchIndex = 0;
    const chromosomes = plan.map(({ start, end, regions }) =>
        regions.map(() => {
            const batch = batches[batchIndex++];
            const from = Math.max(start, batch.start);
            const to = Math.min(end, batch.end);
            return {
                batch,
                from,
                to,
                first: Math.floor((from - batch.start) / binSize),
                stop: Math.ceil((to - batch.start) / binSize),
            };
        })
    );
    let length = 0;
    for (const chunks of chromosomes) {
        for (const { batch, first, stop } of chunks) {
            for (const { values } of batch.tracks) {
                for (let i = first; i < stop; i++) {
                    if (Number.isFinite(values[i])) length++;
                }
            }
        }
    }
    if (!length) return { length, columns: {} };

    const chrom = allocateDictionaryColumn(
        length,
        chromosomes.map((chunks) => chunks[0].batch.chromosome)
    );
    const start = new Uint32Array(length);
    const end = new Uint32Array(length);
    const score = new Array(length);

    // All batches share the requested track order, including cached bins.
    const { tracks } = batches[0];
    const sampleId = allocateDictionaryColumn(
        length,
        tracks.map(({ track }) => track.name)
    );

    let offset = 0;
    for (const [chromIndex, chunks] of chromosomes.entries()) {
        const chromStart = offset;
        for (const trackIndex of tracks.keys()) {
            const trackStart = offset;
            for (const { batch, first, stop, from, to } of chunks) {
                const { values } = batch.tracks[trackIndex];
                for (let i = first; i < stop; i++) {
                    const value = values[i];
                    if (!Number.isFinite(value)) continue;

                    const pos = batch.start + i * binSize;
                    start[offset] = Math.max(pos, from);
                    end[offset] = Math.min(pos + binSize, to);
                    score[offset] = value;
                    offset++;
                }
            }
            if (trackIndex) sampleId.codes.fill(trackIndex, trackStart, offset);
        }
        if (chromIndex) chrom.codes.fill(chromIndex, chromStart, offset);
    }

    /** @type {Record<string, import("../../columnar/block.js").Column>} */
    const columns = { chrom, start, end, score, sampleId };
    for (const [key, value] of Object.entries(fields ?? {})) {
        if (key in columns) {
            checkDescriptorField(columns, key, value, 0, length);
        } else {
            columns[key] = new Array(length).fill(value);
        }
    }
    for (const column of Object.values(columns)) markDenseColumn(column);
    return { length, columns };
}

/**
 * @param {import("../../../spec/data.js").LazyDataParams} params
 * @returns {params is import("../../../spec/data.js").FigWigData}
 */
function isFigWigSource(params) {
    return params?.type === "figwig";
}

registerBuiltInLazyDataSource(isFigWigSource, FigWigSource);

async function loadFigWigModules() {
    const [{ FigWig }, { RemoteFile }] = await Promise.all([
        import("@genome-spy/figwig"),
        import("generic-filehandle2"),
    ]);
    return { FigWig, RemoteFile };
}

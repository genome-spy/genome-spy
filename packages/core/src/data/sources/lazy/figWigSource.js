import { withoutExprRef } from "../../../paramRuntime/paramUtils.js";
import { markDenseColumn } from "../../columnar/fields.js";
import IntervalUrlSource from "./intervalUrlSource.js";
import { registerBuiltInLazyDataSource } from "./lazyDataSourceRegistry.js";

/**
 * @typedef {object} FigWigHandle
 * @prop {import("@genome-spy/figwig").FigWig} reader
 * @prop {Map<string, number>} chromosomeLengths
 * @prop {number} tileSize
 * @prop {import("../urlDescriptor.js").UrlDescriptor["fields"]} fields
 */

/** @typedef {import("../../columnar/block.js").Block} Block */
/** @typedef {import("./singleAxisLazySource.js").WindowData} WindowData */

/** @extends {IntervalUrlSource<FigWigHandle, WindowData>} */
export default class FigWigSource extends IntervalUrlSource {
    #requestedBinSize = 0;

    #publishedBinSize = 0;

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
    }

    get label() {
        return "figWigSource";
    }

    /** @param {number[]} domain */
    onDomainChanged(domain) {
        this.queueDomain(domain);
    }

    /**
     * @param {number[]} domain
     * @param {FigWigHandle[]} handles
     * @param {AbortSignal} signal
     * @param {import("./intervalUrlSource.js").WindowProgress} progress
     */
    async loadWindow(domain, [handle], signal, progress) {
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
        const tracks = withoutExprRef(this.params.tracks);
        if (
            tracks !== undefined &&
            (!Array.isArray(tracks) ||
                tracks.some((track) => typeof track !== "string"))
        ) {
            throw new Error("Figwig tracks must be an array of track names.");
        }
        const mode = withoutExprRef(this.params.mode);
        if (mode !== "exact" && mode !== "fast") {
            throw new Error('Figwig mode must be "exact" or "fast".');
        }

        const length = this.scaleResolution.getAxisLength() || 700;
        const basesPerPixel = (domain[1] - domain[0]) / length;
        const desiredBinSize = Math.max(
            1,
            Math.ceil(basesPerPixel * pixelsPerBin)
        );
        const useSummaries =
            mode === "fast" &&
            (desiredBinSize >= handle.tileSize ||
                handle.tileSize / basesPerPixel <= maxSummaryPixels);
        const binSize = useSummaries
            ? handle.tileSize *
              2 **
                  Math.ceil(
                      Math.log2(Math.max(1, desiredBinSize / handle.tileSize))
                  )
            : desiredBinSize;
        // Keep small-pan coverage without decoding wide, potentially dense gaps.
        // Cap each side's quantization padding at one eighth of the viewport.
        const windowSize = Math.max(
            1,
            Math.min(binSize * 32, Math.floor((domain[1] - domain[0]) / 8))
        );
        this.#requestedBinSize = binSize;
        const interval = this.getChangedWindow(
            domain,
            windowSize,
            binSize !== this.#publishedBinSize
        );
        if (!interval) return;

        const intervals =
            this.genome.continuousToDiscreteChromosomeIntervals(interval);
        const data =
            tracks?.length === 0
                ? { length: 0, columns: {} }
                : await this.#loadBlock(
                      intervals,
                      handle,
                      tracks,
                      binSize,
                      useSummaries,
                      signal,
                      progress
                  );
        return { interval, windowSize, data };
    }

    /**
     * @param {WindowData} data
     * @param {number[]} interval
     * @param {FigWigHandle[]} handles
     */
    publishInterval(data, interval, handles) {
        // The base guards publication with the active request's abort signal.
        // Failed or obsolete resolution changes must not advance this key.
        const binSize = this.#requestedBinSize;
        super.publishInterval(data, interval, handles);
        this.#publishedBinSize = binSize;
    }

    /**
     * @param {import("../../../genome/genome.js").DiscreteChromosomeInterval[]} intervals
     * @param {FigWigHandle} handle
     * @param {string[] | undefined} tracks
     * @param {number} binSize
     * @param {boolean} useSummaries
     * @param {AbortSignal} signal
     * @param {import("./intervalUrlSource.js").WindowProgress} progress
     * @returns {Promise<Block>}
     */
    async #loadBlock(
        intervals,
        handle,
        tracks,
        binSize,
        useSummaries,
        signal,
        progress
    ) {
        const { reader, chromosomeLengths } = handle;
        const regions = intervals.map((d) => {
            const length = chromosomeLengths.get(d.chrom) ?? 0;
            const end = Math.min(d.endPos, length);
            // Alignment must not pull an entirely out-of-file request into data.
            const align = useSummaries && end > d.startPos;
            return {
                chromosome: d.chrom,
                start: align
                    ? Math.floor(d.startPos / binSize) * binSize
                    : d.startPos,
                end: align
                    ? Math.min(Math.ceil(end / binSize) * binSize, length)
                    : end,
            };
        });
        const requestedRegions = regions.filter((r) => r.end > r.start);

        const batches = await reader.getBinsMulti(requestedRegions, {
            tracks,
            binSize,
            aggregation: "mean",
            missing: useSummaries ? "zero" : "omit",
            requireSummaries: useSummaries,
            signal,
            onProgress: progress.onProgress,
        });

        await progress.beginProcessing();
        signal.throwIfAborted();

        let length = 0;
        for (const { tracks } of batches) {
            for (const { values } of tracks) {
                for (let i = 0; i < values.length; i++) {
                    if (Number.isFinite(values[i])) length++;
                }
            }
        }
        if (!length) return { length, columns: {} };

        const chrom = new Array(length);
        const start = new Uint32Array(length);
        const end = new Uint32Array(length);
        const score = new Array(length);
        const sampleId = new Array(length);

        let batchIndex = 0;
        let offset = 0;
        for (const [intervalIndex, region] of regions.entries()) {
            if (region.end <= region.start) continue;

            const interval = intervals[intervalIndex];
            const batch = batches[batchIndex++];
            for (const { track, values } of batch.tracks) {
                for (let i = 0; i < values.length; i++) {
                    const value = values[i];
                    if (!Number.isFinite(value)) continue;

                    chrom[offset] = region.chromosome;
                    // Aligned summary bins can extend beyond the loaded window.
                    start[offset] = Math.max(
                        batch.starts[i],
                        interval.startPos
                    );
                    end[offset] = Math.min(batch.ends[i], interval.endPos);
                    score[offset] = value;
                    sampleId[offset] = track.name;
                    offset++;
                }
            }
        }

        /** @type {Record<string, import("../../../spec/channel.js").Scalar[] | Uint32Array>} */
        const columns = { chrom, start, end, score, sampleId };
        for (const [key, value] of Object.entries(handle.fields ?? {})) {
            if (key in columns) {
                if (
                    !Object.hasOwn(columns, key) ||
                    columns[key].some((cell) => cell !== value)
                ) {
                    throw new Error(
                        'Descriptor field "' +
                            key +
                            '" conflicts with loaded datum.'
                    );
                }
            } else {
                columns[key] = new Array(length).fill(value);
            }
        }
        for (const column of Object.values(columns)) markDenseColumn(column);
        return { length, columns };
    }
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

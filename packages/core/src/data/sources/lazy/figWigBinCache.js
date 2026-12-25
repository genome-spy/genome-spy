/** @typedef {import("@genome-spy/figwig").FigWig} FigWig */
/** @typedef {import("@genome-spy/figwig").Region} Region */
/** @typedef {import("@genome-spy/figwig").Track} Track */
/** @typedef {import("@genome-spy/figwig").BinOptions} BinOptions */
/** @typedef {Region & { tracks: {track: Track, values: Float64Array}[] }} FigWigBins */

const cacheLimit = 32 * 1024 ** 2;

/**
 * Cached means for fixed chromosome-relative blocks. Retention is independent
 * of the visible window, so overlapping requests can share the expensive bins.
 */
export default class FigWigBinCache {
    /** @type {Map<string, Float64Array>} */
    #values = new Map();

    #bytes = 0;

    clear() {
        this.#values.clear();
        this.#bytes = 0;
    }

    /**
     * @param {Region[]} regions
     * @param {readonly Track[]} tracks
     * @param {BinOptions} options
     */
    canRetain(regions, tracks, options) {
        const trackBytes = tracks.reduce(
            (bytes, { index }) => bytes + 2 * String(index).length,
            0
        );
        let bytes = 0;
        for (const region of regions) {
            const scores =
                Math.ceil((region.end - region.start) / options.binSize) *
                Float64Array.BYTES_PER_ELEMENT;
            bytes +=
                tracks.length * entryBytes(blockKey(region, options), scores) +
                trackBytes;
            if (bytes > cacheLimit) return false;
        }
        return true;
    }

    /**
     * @param {FigWig} reader
     * @param {Region[]} regions
     * @param {readonly Track[]} tracks
     * @param {BinOptions & { signal: AbortSignal }} options
     * @param {boolean} [background]
     * @returns {Promise<FigWigBins[]>}
     */
    async read(reader, regions, tracks, options, background = false) {
        const { signal, onProgress } = options;
        const blocks = regions.map((region) => {
            const prefix = blockKey(region, options);
            const entries = tracks.map((track) => {
                const key = prefix + track.index;
                const values = this.#values.get(key);
                if (values) {
                    this.#values.delete(key);
                    this.#values.set(key, values);
                }
                return { key, track, values };
            });
            return { region, entries };
        });

        /** @type {Map<string, { region: Region, missing: (typeof blocks)[number]["entries"] }[]>} */
        const groups = new Map();
        for (const { region, entries } of blocks) {
            const missing = entries.filter((entry) => !entry.values);
            if (!missing.length) continue;
            const selection = missing.map(({ track }) => track.index).join(",");
            if (!groups.has(selection)) groups.set(selection, []);
            groups.get(selection).push({ region, missing });
        }

        for (const group of groups.values()) {
            const missingRegions = group.map(({ region }) => region);
            const load = () =>
                reader.getBinsMulti(missingRegions, {
                    ...options,
                    tracks: group[0].missing.map(({ track }) => track.index),
                    onProgress: groups.size === 1 ? onProgress : undefined,
                });
            signal.throwIfAborted();
            const results = await (background
                ? runFigWigBackgroundTask(load, signal)
                : load());
            signal.throwIfAborted();

            for (const [regionIndex, { tracks }] of results.entries()) {
                const missing = group[regionIndex].missing;
                for (const [i, { values }] of tracks.entries()) {
                    const entry = missing[i];
                    entry.values = values;
                    this.#retain(entry.key, values);
                }
            }
        }

        return blocks.map(({ region, entries }) => ({
            ...region,
            tracks: entries.map(({ track, values }) => {
                if (!values) throw new Error("Missing Figwig bin result.");
                return { track, values };
            }),
        }));
    }

    /** @param {string} key @param {Float64Array} values */
    #retain(key, values) {
        const bytes = entryBytes(key, values.byteLength);
        if (bytes > cacheLimit) return;

        this.#values.set(key, values);
        this.#bytes += bytes;
        while (this.#bytes > cacheLimit) {
            const [oldest, evicted] = this.#values.entries().next().value;
            this.#values.delete(oldest);
            this.#bytes -= entryBytes(oldest, evicted.byteLength);
        }
    }
}

/** @param {Region} region @param {BinOptions} options */
function blockKey(
    { refName, start, end },
    { binSize, requireSummaries, summarySource }
) {
    const source = summarySource ?? (requireSummaries ? "summary" : "values");
    return JSON.stringify([refName, start, end, binSize, source]);
}

/** @param {string} key @param {number} scoreBytes */
function entryBytes(key, scoreBytes) {
    // Include the cache key and estimate the overhead of an array and Map entry.
    return scoreBytes + key.length * 2 + 128;
}

/**
 * @template T
 * @param {() => T | Promise<T>} task
 * @param {AbortSignal} signal
 * @returns {Promise<T>}
 */
export async function runFigWigBackgroundTask(task, signal) {
    const { scheduler } =
        /** @type {{scheduler?: {postTask?: (callback: () => T | Promise<T>, options: {priority: "background", signal: AbortSignal}) => Promise<T>}}} */ (
            globalThis
        );
    if (scheduler?.postTask) {
        return scheduler.postTask(task, { priority: "background", signal });
    }

    await new Promise((resolve) => setTimeout(resolve, 0));
    signal.throwIfAborted();
    return task();
}

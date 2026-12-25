import { allocateDictionaryColumn } from "../../columnar/dictionaryColumn.js";
import { markDenseColumn } from "../../columnar/fields.js";
import { createWindowReader } from "./windowReader.js";
import { checkDescriptorField } from "./descriptorField.js";
import FigWigBinCache, { runFigWigBackgroundTask } from "./figWigBinCache.js";

/** @typedef {import("../../columnar/block.js").Block} Block */
/** @typedef {import("@genome-spy/figwig").Region} Region */
/** @typedef {import("./figWigBinCache.js").FigWigBins} FigWigBins */
/** @typedef {{start: number, end: number, regions: Region[]}} FigWigChromosomeRead */
/**
 * Only plain values cross the reader boundary. The reader and its source's
 * cache stay together. The plan is in output order even for nearest-first reads.
 * @typedef {object} WindowRequest
 * @prop {FigWigChromosomeRead[]} plan
 * @prop {number} binSize
 * @prop {import("@genome-spy/figwig").BinsResult["source"]} source
 * @prop {boolean} cache
 * @prop {string[]} [selection]
 * @prop {import("../urlDescriptor.js").UrlDescriptor["fields"]} [fields]
 * @prop {number[]} [prefetchOrder]
 */

/** @typedef {import("../urlDescriptor.js").UrlDescriptor} Descriptor */
/** @typedef {{finest:number, summarySource:"view"|"summary", chromosomeLengths:Map<string,number>, fields: Descriptor["fields"]}} FigWigHeader */
/** @typedef {FigWigHeader & {id:number}} FigWigHandle */
/** @typedef {import("./windowReader.js").WindowContext} WindowContext */
/** @typedef {{block:import("./singleAxisLazySource.js").WindowBlock, trackCount:number}} WindowResult */

/** @returns {import("./windowReader.js").WindowReader<FigWigHeader,WindowRequest,WindowResult|undefined>} */
export function createFigWigReader() {
    const bins = new FigWigBinCache();
    /** @type {import("@genome-spy/figwig").FigWig} */
    let active;
    return createWindowReader("figwig", {
        async open({ url, indexUrl, fields }) {
            const [{ FigWig }, { RemoteFile }] = await Promise.all([
                import("@genome-spy/figwig"),
                import("generic-filehandle2"),
            ]);
            const reader = new FigWig({
                filehandle: new RemoteFile(url),
                fwiUrl: indexUrl,
            });
            try {
                const header = await reader.getHeader();
                // Every multiple of the finest width is supported across all tracks.
                const levels = indexUrl ? await reader.getViewLevels() : [];
                return {
                    file: reader,
                    header: {
                        fields,
                        finest: levels[0]?.binSize ?? header.tileSize,
                        summarySource: levels.length ? "view" : "summary",
                        chromosomeLengths: new Map(
                            header.chromosomes.map((c) => [c.name, c.length])
                        ),
                    },
                };
            } catch (error) {
                await reader.close();
                throw error;
            }
        },
        read([reader], request, context) {
            // Cache keys are chromosome-relative. Share the budget across files.
            if (reader !== active) {
                bins.clear();
                active = reader;
            }
            return readFigWigWindow(reader, bins, request, context);
        },
        async close(reader) {
            if (reader === active) {
                bins.clear();
                active = undefined;
            }
            await reader.close();
        },
    });
}

/**
 * @param {import("@genome-spy/figwig").FigWig} reader
 * @param {FigWigBinCache} bins
 * @param {WindowRequest} request
 * @param {WindowContext} context
 */
async function readFigWigWindow(
    reader,
    bins,
    request,
    { signal, onProgress, beginProcessing, isCurrent }
) {
    const { plan, binSize, source, selection, fields, prefetchOrder } = request;
    const regions = plan.flatMap(({ regions }) => regions);
    /** @type {import("@genome-spy/figwig").BinOptions & {signal:AbortSignal}} */
    const options = {
        binSize,
        aggregation: "mean",
        missing: source === "summary" ? "zero" : "omit",
        summarySource: source === "view" ? "view" : undefined,
        requireSummaries: source !== "values",
        signal,
        onProgress,
    };
    const tracks = request.cache
        ? await reader.selectTracks(selection, { signal })
        : undefined;
    if (prefetchOrder) {
        if (!regions.length || !bins.canRetain(regions, tracks, options))
            return;
        /** @type {FigWigBins[]} */
        const batches = new Array(regions.length);
        for (const index of prefetchOrder) {
            if (isCurrent && !isCurrent()) return;
            [batches[index]] = await bins.read(
                reader,
                [regions[index]],
                tracks,
                options,
                true
            );
        }
        return runFigWigBackgroundTask(() => {
            if (isCurrent && !isCurrent()) return;
            return {
                block: packBins(plan, batches, binSize, fields),
                trackCount: tracks.length,
            };
        }, signal);
    }

    const batches = tracks
        ? await bins.read(reader, regions, tracks, options)
        : await reader.getBinsMulti(regions, { ...options, tracks: selection });
    await beginProcessing?.();
    signal.throwIfAborted();
    return {
        block: packBins(plan, batches, binSize, fields),
        trackCount: batches[0]?.tracks.length ?? 0,
    };
}

/**
 * @param {FigWigChromosomeRead[]} plan
 * @param {FigWigBins[]} batches
 * @param {number} binSize
 * @param {WindowRequest["fields"]} fields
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
        chromosomes.map((chunks) => chunks[0].batch.refName)
    );
    const start = new Uint32Array(length);
    const end = new Uint32Array(length);
    const score = new Float64Array(length);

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

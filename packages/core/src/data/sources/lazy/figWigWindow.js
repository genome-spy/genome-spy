import { allocateDictionaryColumn } from "../../columnar/dictionaryColumn.js";
import { markDenseColumn } from "../../columnar/fields.js";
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
 * @prop {boolean} useSummaries
 * @prop {boolean} cache
 * @prop {string[]} [selection]
 * @prop {import("../urlDescriptor.js").UrlDescriptor["fields"]} [fields]
 * @prop {number[]} [prefetchOrder]
 */

/** @typedef {import("../urlDescriptor.js").UrlDescriptor} Descriptor */
/** @typedef {{id:number, tileSize:number, chromosomeLengths:Map<string,number>, fields: Descriptor["fields"]}} FigWigHandle */
/** @typedef {{signal: AbortSignal, isCurrent?: () => boolean} & Partial<import("./intervalUrlSource.js").WindowProgress>} WindowContext */
/** @typedef {{block:Block, trackCount:number}} WindowResult */
/**
 * One source retains its open files independently of individual reads.
 * A dedicated worker releases its handles on termination.
 * @typedef {object} FigWigReader
 * @prop {(descriptor:Descriptor) => Promise<FigWigHandle>} open
 * @prop {(ids:number[], request:WindowRequest, context:WindowContext) => Promise<WindowResult | undefined>} read
 * @prop {(id:number) => Promise<void>} [close]
 */

/** @returns {FigWigReader} */
export function createFigWigReader() {
    /** @type {Map<number,import("@genome-spy/figwig").FigWig>} */
    const readers = new Map();
    const bins = new FigWigBinCache();
    let nextId = 0;
    let active = -1;
    return {
        async open({ url, fields }) {
            const [{ FigWig }, { RemoteFile }] = await Promise.all([
                import("@genome-spy/figwig"),
                import("generic-filehandle2"),
            ]);
            const reader = new FigWig({ filehandle: new RemoteFile(url) });
            try {
                const header = await reader.getHeader();
                const id = nextId++;
                readers.set(id, reader);
                return {
                    id,
                    fields,
                    tileSize: header.tileSize,
                    chromosomeLengths: new Map(
                        header.chromosomes.map((c) => [c.name, c.length])
                    ),
                };
            } catch (error) {
                await reader.close();
                throw error;
            }
        },
        read([id], request, context) {
            // Cache keys are chromosome-relative. Share the budget across files.
            if (id !== active) {
                bins.clear();
                active = id;
            }
            return readFigWigWindow(readers.get(id), bins, request, context);
        },
        async close(id) {
            const reader = readers.get(id);
            readers.delete(id);
            if (id === active) bins.clear();
            await reader.close();
        },
    };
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
    const { plan, binSize, useSummaries, selection, fields, prefetchOrder } =
        request;
    const regions = plan.flatMap(({ regions }) => regions);
    /** @type {import("@genome-spy/figwig").BinOptions & {signal:AbortSignal}} */
    const options = {
        binSize,
        aggregation: "mean",
        missing: useSummaries ? "zero" : "omit",
        requireSummaries: useSummaries,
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
        chromosomes.map((chunks) => chunks[0].batch.chromosome)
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

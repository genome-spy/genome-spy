import { withoutExprRef } from "../../../paramRuntime/paramUtils.js";
import { registerBuiltInLazyDataSource } from "./lazyDataSourceRegistry.js";
import IntervalUrlSource, {
    checkDescriptorField,
} from "./intervalUrlSource.js";
import {
    allocateDictionaryCodes,
    allocateDictionaryColumn,
    dictionaryColumn,
} from "../../columnar/dictionaryColumn.js";
import { markDenseColumn } from "../../columnar/fields.js";

/** @typedef {{block: import("../../columnar/block.js").Block, summaryFileCount: number} | []} BigWigPublication */
/** @typedef {import("../../../spec/channel.js").Scalar} Scalar */
/** @typedef {import("./intervalUrlSource.js").CoordinateColumn} CoordinateColumn */
/** @typedef {import("../../columnar/dictionaryColumn.js").DictionaryColumn} DictionaryColumn */
/** @typedef {import("@gmod/bbi").BigWigFeatureArraysMulti | import("@gmod/bbi").SummaryFeatureArraysMulti} BigWigArrays */

/** @extends {IntervalUrlSource<BigWigHandle, BigWigPublication>} */
export default class BigWigSource extends IntervalUrlSource {
    /**
     * @typedef {object} BigWigHandle
     * @prop {import("@gmod/bbi").BigWig} bbi
     * @prop {Map<string, Scalar>} fields
     * @prop {number[]} reductionLevels
     * @prop {string} url
     */

    /**
     * @param {import("../../../spec/data.js").BigWigData} params
     * @param {import("../../../view/view.js").default} view
     */
    constructor(params, view) {
        /** @type {import("../../../spec/data.js").BigWigData} */
        const paramsWithDefaults = {
            pixelsPerBin: 2,
            channel: "x",
            debounce: 200,
            debounceMode: "window",
            ...params,
        };

        const channel = withoutExprRef(paramsWithDefaults.channel);
        super(view, channel);

        this.params = this.activateUrlParams(paramsWithDefaults, {
            windowKeys: ["pixelsPerBin"],
        });

        if (!this.params.url) {
            throw new Error("No URL provided for BigWigSource");
        }

        this.setupUrlLoading({
            loadModules: loadBigWigModules,
            createHandle: (descriptor, { BigWig, RemoteFile }) =>
                this.#createHandle(descriptor, BigWig, RemoteFile),
        });
    }

    get label() {
        return "bigWigSource";
    }

    /**
     * @param {import("../urlDescriptor.js").UrlDescriptor} descriptor
     * @param {typeof import("@gmod/bbi").BigWig} BigWig
     * @param {typeof import("generic-filehandle2").RemoteFile} RemoteFile
     * @returns {Promise<BigWigHandle>}
     */
    async #createHandle(descriptor, BigWig, RemoteFile) {
        const bbi = new BigWig({
            filehandle: new RemoteFile(descriptor.url),
        });
        const header = await bbi.getHeader();
        const reductionLevels = /** @type {{reductionLevel: number}[]} */ (
            header.zoomLevels
        )
            .map((z) => z.reductionLevel)
            .reverse();

        // Add the non-reduced level. Not sure if this is the best way to do it.
        // Afaik, the non-reduced bin size is not available in the header.
        reductionLevels.push(1);

        const handle = {
            bbi,
            fields: new Map(Object.entries(descriptor.fields ?? {})),
            reductionLevels,
            url: descriptor.url,
        };
        return handle;
    }

    /**
     * Listen to the domain change event and update data when the covered windows change.
     *
     * @param {number[]} domain Linearized domain
     */
    onDomainChanged(domain) {
        this.queueDomain(domain);
    }

    /**
     * @param {number[]} domain
     * @param {BigWigHandle[]} handles
     * @param {AbortSignal} signal
     * @param {import("./intervalUrlSource.js").WindowProgress} progress
     * @returns {Promise<{interval: number[], data: BigWigPublication, windowSize: number} | undefined>}
     */
    async loadWindow(domain, handles, signal, progress) {
        // TODO: Postpone the initial load until layout is computed and remove 700.
        const length = this.scaleResolution.getAxisLength() || 700;

        const selectedReductionLevels = handles.map((handle) =>
            findReductionLevel(domain, length, handle.reductionLevels)
        );

        // The sensible minimum window size actually depends on the non-reduced data density...
        // Using 5000 as a default to avoid too many requests.
        const windowSize = Math.max(
            ...selectedReductionLevels.map(
                (reductionLevel) => reductionLevel * length
            ),
            5000
        );

        const interval = this.getChangedWindow(domain, windowSize);
        if (!interval) return;
        const intervals =
            this.genome.continuousToDiscreteChromosomeIntervals(interval);
        const regions = intervals.map((d) => ({
            refName: d.chrom,
            start: d.startPos,
            end: d.endPos,
        }));
        const pixelsPerBin = withoutExprRef(this.params.pixelsPerBin);
        const arrays = await Promise.all(
            handles.map((handle, i) =>
                handle.bbi.getFeaturesAsArraysMulti(regions, {
                    scale: bigWigScale(
                        selectedReductionLevels[i],
                        pixelsPerBin
                    ),
                    signal,
                    onProgress:
                        handles.length === 1 ? progress.onProgress : undefined,
                })
            )
        );
        await progress.beginProcessing();
        signal.throwIfAborted();
        const block = writeFeatureBlock(handles, regions, arrays);
        // TODO: Expose the actual reduction level when @gmod/bbi returns it.
        // The requested scale alone cannot tell us which zoom level was used.
        const summaryFileCount =
            this.params.metadataParam === undefined
                ? 0
                : arrays.reduce((n, file) => n + Number(file.isSummary), 0);
        return { interval, windowSize, data: { block, summaryFileCount } };
    }

    /**
     * @param {BigWigPublication} data
     * @param {number[]} interval
     * @param {BigWigHandle[]} handles
     */
    publishInterval(data, interval, handles) {
        const loaded = Array.isArray(data) ? undefined : data;
        const metadata =
            this.params.metadataParam === undefined
                ? undefined
                : {
                      rowCount: loaded?.block.length ?? 0,
                      fileCount: handles.length,
                      summaryFileCount: loaded?.summaryFileCount ?? 0,
                      windowSpan: interval[1] - interval[0],
                  };
        this.publishData(loaded?.block ?? [], interval, metadata);
    }
}

/**
 * @param {import("../../../spec/data.js").LazyDataParams} params
 * @returns {params is import("../../../spec/data.js").BigWigData}
 */
function isBigWigSource(params) {
    return params?.type == "bigwig";
}

registerBuiltInLazyDataSource(isBigWigSource, BigWigSource);

async function loadBigWigModules() {
    const [{ BigWig }, { RemoteFile }] = await Promise.all([
        import("@gmod/bbi"),
        import("generic-filehandle2"),
    ]);
    return { BigWig, RemoteFile };
}

/** @param {Int32Array} values */
function unsignedView(values) {
    return new Uint32Array(values.buffer, values.byteOffset, values.length);
}

/**
 * BBI packs unsigned BigWig coordinates into signed arrays. A raw interval
 * crossing zero has a genuinely negative start, unlike a pair of high-bit
 * coordinates on a long chromosome.
 * @param {BigWigArrays} features
 */
function featureColumns({ starts, ends, scores, regionOffsets, isSummary }) {
    /** @type {CoordinateColumn} */
    let start = unsignedView(starts);
    if (!isSummary) {
        for (let i = 0; i < starts.length; i++) {
            if (starts[i] < 0 && ends[i] >= 0) {
                if (start instanceof Uint32Array)
                    start = new Float64Array(start);
                start[i] = starts[i];
            }
        }
    }
    return { start, end: unsignedView(ends), score: scores, regionOffsets };
}

/**
 * @param {BigWigHandle[]} handles
 * @param {{refName: string}[]} regions
 * @param {BigWigArrays[]} arrays
 * @returns {import("../../columnar/block.js").Block}
 */
function writeFeatureBlock(handles, regions, arrays) {
    const length = arrays.reduce((sum, file) => sum + file.starts.length, 0);
    if (!length) return { length, columns: {} };

    const chrom = allocateDictionaryColumn(
        length,
        regions.map((region) => region.refName)
    );

    // One file is already in region order. Interleave multiple files by region.
    const files = arrays.map(featureColumns);
    const single = files.length === 1 ? files[0] : undefined;
    const StartArray = files.some((file) => file.start instanceof Float64Array)
        ? Float64Array
        : Uint32Array;
    const start = single?.start ?? new StartArray(length);
    const end = single?.end ?? new Uint32Array(length);
    const score = single?.score ?? new Float32Array(length);
    /** @type {Record<string, import("../../columnar/block.js").Column>} */
    const coreColumns = { chrom, start, end, score };
    /** @type {Map<string, {values: Scalar[] | DictionaryColumn, present: number}>} */
    const extraColumns = new Map();
    /** @type {import("../../columnar/dictionaryColumn.js").DictionaryCodes | undefined} */
    let fileCodes;

    // Complete string fields such as sample IDs can share the file index.
    // Keep ordinary arrays for other fields, including holes for absent values.
    /** @param {string} key @returns {Scalar[] | DictionaryColumn} */
    function allocateField(key) {
        const labels = [];
        for (const { fields } of handles) {
            const value = fields.get(key);
            if (typeof value !== "string") return new Array(length);
            labels.push(value);
        }
        fileCodes ??= allocateDictionaryCodes(length, handles.length);
        return dictionaryColumn(fileCodes, labels);
    }

    let offset = 0;
    for (const regionIndex of regions.keys()) {
        for (const [handleIndex, handle] of handles.entries()) {
            const file = files[handleIndex];
            const from = file.regionOffsets[regionIndex];
            const to = file.regionOffsets[regionIndex + 1];
            const count = to - from;
            if (!count) continue;

            const first = offset;
            if (!single) {
                start.set(file.start.subarray(from, to), first);
                end.set(file.end.subarray(from, to), first);
                score.set(file.score.subarray(from, to), first);
            }
            offset += count;
            if (regionIndex) chrom.codes.fill(regionIndex, first, offset);

            for (const [key, value] of handle.fields) {
                if (key in coreColumns) {
                    checkDescriptorField(
                        coreColumns,
                        key,
                        value,
                        first,
                        offset
                    );
                } else {
                    let column = extraColumns.get(key);
                    if (!column) {
                        column = { values: allocateField(key), present: 0 };
                        extraColumns.set(key, column);
                    }
                    if (Array.isArray(column.values)) {
                        column.values.fill(value, first, offset);
                    }
                    column.present += count;
                }
            }
            if (fileCodes && handleIndex)
                fileCodes.fill(handleIndex, first, offset);
        }
    }

    for (const column of Object.values(coreColumns)) markDenseColumn(column);
    for (const [name, { values, present }] of extraColumns) {
        coreColumns[name] = values;
        if (present === length) markDenseColumn(values);
    }
    return { length, columns: coreColumns };
}

/**
 * @param {number[]} domain
 * @param {number} widthInPixels view width in pixels
 * @param {number[]} reductionLevels
 */
function findReductionLevel(domain, widthInPixels, reductionLevels) {
    const bpPerPixel = (domain[1] - domain[0]) / widthInPixels;
    return (
        reductionLevels.find((r) => r < bpPerPixel) ?? reductionLevels.at(-1)
    );
}

/**
 * @param {number} reductionLevel
 * @param {number} pixelsPerBin
 */
function bigWigScale(reductionLevel, pixelsPerBin) {
    return 1 / 2 / reductionLevel / pixelsPerBin;
}

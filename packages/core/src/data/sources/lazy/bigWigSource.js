import { withoutExprRef } from "../../../paramRuntime/paramUtils.js";
import { registerBuiltInLazyDataSource } from "./lazyDataSourceRegistry.js";
import IntervalUrlSource, { writeCoordinate } from "./intervalUrlSource.js";
import { markDenseColumn } from "../../columnar/fields.js";

/** @typedef {import("./singleAxisLazySource.js").WindowData} WindowData */
/** @typedef {import("../../../spec/channel.js").Scalar} Scalar */
/** @typedef {import("./intervalUrlSource.js").CoordinateColumn} CoordinateColumn */

/** @extends {IntervalUrlSource<BigWigHandle, WindowData>} */
export default class BigWigSource extends IntervalUrlSource {
    /**
     * @typedef {object} BigWigHandle
     * @prop {import("@gmod/bbi").BigWig} bbi
     * @prop {[string, Scalar][]} fields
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
            fields: Object.entries(descriptor.fields ?? {}),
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
     * @returns {Promise<{interval: number[], data: WindowData, windowSize: number} | undefined>}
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
        const chunksByHandle = await Promise.all(
            handles.map((handle, i) =>
                handle.bbi.getFeaturesMulti(regions, {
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
        const data = writeFeatureBlock(handles, regions, chunksByHandle);
        return { interval, windowSize, data };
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

/**
 * @param {BigWigHandle[]} handles
 * @param {{refName: string}[]} regions
 * @param {import("@gmod/bbi").Feature[][][]} chunksByHandle
 * @returns {import("../../columnar/block.js").Block}
 */
function writeFeatureBlock(handles, regions, chunksByHandle) {
    let length = 0;
    for (const chunks of chunksByHandle) {
        for (const features of chunks) length += features.length;
    }
    if (!length) return { length, columns: {} };

    const chrom = new Array(length);
    /** @type {CoordinateColumn} */
    let start = new Uint32Array(length);
    /** @type {CoordinateColumn} */
    let end = new Uint32Array(length);
    const score = new Array(length);
    /** @type {Record<string, Scalar[] | CoordinateColumn>} */
    const coreColumns = { chrom, start, end, score };
    /** @type {Map<string, {values: Scalar[], present: number}>} */
    const extraColumns = new Map();

    let offset = 0;
    for (const [regionIndex, region] of regions.entries()) {
        for (const [handleIndex, handle] of handles.entries()) {
            const features = chunksByHandle[handleIndex][regionIndex];
            if (!features.length) continue;
            const first = offset;
            chrom.fill(region.refName, first, first + features.length);
            for (const feature of features) {
                start = writeCoordinate(start, offset, feature.start);
                end = writeCoordinate(end, offset, feature.end);
                score[offset] = feature.score;
                offset++;
            }
            coreColumns.start = start;
            coreColumns.end = end;

            for (const [key, value] of handle.fields) {
                if (key in coreColumns) {
                    if (!Object.hasOwn(coreColumns, key)) {
                        throw descriptorConflict(key);
                    }
                    const column = coreColumns[key];
                    for (let i = first; i < offset; i++) {
                        if (column[i] !== value) throw descriptorConflict(key);
                    }
                } else {
                    let column = extraColumns.get(key);
                    if (!column) {
                        column = { values: new Array(length), present: 0 };
                        extraColumns.set(key, column);
                    }
                    column.values.fill(value, first, offset);
                    column.present += features.length;
                }
            }
        }
    }

    for (const column of Object.values(coreColumns)) markDenseColumn(column);
    for (const [name, { values, present }] of extraColumns) {
        coreColumns[name] = values;
        if (present === length) markDenseColumn(values);
    }
    return { length, columns: coreColumns };
}

/** @param {string} key */
function descriptorConflict(key) {
    return new Error(
        'Descriptor field "' + key + '" conflicts with loaded datum.'
    );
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

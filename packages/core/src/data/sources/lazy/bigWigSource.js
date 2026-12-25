import { withoutExprRef } from "../../../paramRuntime/exprRef.js";
import { shallowArrayEquals } from "../../../utils/arrayUtils.js";
import { registerBuiltInLazyDataSource } from "./lazyDataSourceRegistry.js";
import { windowReaderHandles } from "./windowReader.js";
import IntervalUrlSource from "./intervalUrlSource.js";
import { createBigWigReader } from "./bigWigWindow.js";

/** @typedef {import("./bigWigWindow.js").BigWigHeader & {id:number}} BigWigHandle */
/** @typedef {(import("./bigWigWindow.js").WindowResult & {levels:number[]}) | []} BigWigPublication */

/** @extends {IntervalUrlSource<BigWigHandle, BigWigPublication>} */
export default class BigWigSource extends IntervalUrlSource {
    /** @type {number[]} */
    #publishedLevels = [];

    windowReader = createBigWigReader();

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

        this.setupUrlLoading(windowReaderHandles(this));
    }

    get label() {
        return "bigWigSource";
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

        // The minimum window size can hide a change in one file's resolution.
        const interval = shallowArrayEquals(
            this.#publishedLevels,
            selectedReductionLevels
        )
            ? this.getChangedWindow(domain, windowSize)
            : this.quantizeWindow(domain, windowSize);
        if (!interval) return;
        const intervals =
            this.genome.continuousToDiscreteChromosomeIntervals(interval);
        const regions = intervals.map((d) => ({
            refName: d.chrom,
            start: d.startPos,
            end: d.endPos,
        }));
        const pixelsPerBin = withoutExprRef(this.params.pixelsPerBin);
        const scales = selectedReductionLevels.map((level) =>
            bigWigScale(level, pixelsPerBin)
        );
        const data = await this.windowReader.read(
            handles.map(({ id }) => id),
            { regions, scales },
            { signal, ...progress }
        );
        return {
            interval,
            windowSize,
            data: { ...data, levels: selectedReductionLevels },
        };
    }

    /**
     * @param {BigWigPublication} data
     * @param {number[]} interval
     * @param {BigWigHandle[]} handles
     */
    publishWindow(data, interval, handles) {
        const loaded = Array.isArray(data) ? undefined : data;
        const metadata =
            this.params.metadataParam === undefined
                ? undefined
                : {
                      rowCount: loaded?.block.length ?? 0,
                      fileCount: handles.length,
                      summaryFileCount: loaded?.summaryFileCount ?? 0,
                  };
        this.publishData(loaded?.block ?? [], interval, metadata);
        this.#publishedLevels = loaded?.levels ?? [];
    }
}

registerBuiltInLazyDataSource("bigwig", BigWigSource);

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

import { withoutExprRef } from "../../../paramRuntime/paramUtils.js";
import { registerBuiltInLazyDataSource } from "./lazyDataSourceRegistry.js";
import { windowReaderHandles } from "./windowReader.js";
import IntervalUrlSource from "./intervalUrlSource.js";
import { createBigBedReader } from "./bigBedWindow.js";

/** @typedef {{id:number}} BigBedHandle */
/** @typedef {import("./bigBedWindow.js").WindowResult | []} BigBedPublication */

/** @extends {IntervalUrlSource<BigBedHandle, BigBedPublication>} */
export default class BigBedSource extends IntervalUrlSource {
    windowReader = createBigBedReader();

    /**
     * @param {import("../../../spec/data.js").BigBedData} params
     * @param {import("../../../view/view.js").default} view
     */
    constructor(params, view) {
        /** @type {import("../../../spec/data.js").BigBedData} */
        const paramsWithDefaults = {
            channel: "x",
            windowSize: 1000000,
            debounce: 200,
            debounceMode: "window",
            ...params,
        };

        const channel = withoutExprRef(paramsWithDefaults.channel);
        super(view, channel);

        this.params = this.activateUrlParams(paramsWithDefaults);

        if (!this.params.url) {
            throw new Error("No URL provided for BigBedSource");
        }

        this.setupUrlLoading(windowReaderHandles(this));
    }

    get label() {
        return "bigBedSource";
    }

    /** @protected */
    get supportsDictionaryEncoding() {
        return true;
    }

    /**
     * @param {number[]} interval
     * @param {BigBedHandle[]} handles
     * @param {AbortSignal} signal
     * @param {import("./intervalUrlSource.js").WindowProgress} progress
     */
    async loadWindow(interval, handles, signal, progress) {
        const regions =
            this.genome.continuousToDiscreteChromosomeIntervals(interval);
        const data = await this.windowReader.read(
            handles.map(({ id }) => id),
            { regions, columnar: !!this.acceptColumnBlock },
            {
                signal,
                ...(handles.length === 1 && regions.length === 1 && progress),
            }
        );
        return { interval, data };
    }

    /**
     * @param {BigBedPublication} data
     * @param {number[]} interval
     * @param {BigBedHandle[]} handles
     */
    publishInterval(data, interval, handles) {
        const block = Array.isArray(data) ? undefined : data.block;
        this.publishData(
            block ?? [],
            interval,
            this.params.metadataParam === undefined
                ? undefined
                : { rowCount: block?.length ?? 0, fileCount: handles.length }
        );
    }
}

registerBuiltInLazyDataSource("bigbed", BigBedSource);

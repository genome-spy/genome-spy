import { withoutExprRef } from "../../../paramRuntime/paramUtils.js";
import IntervalUrlSource from "./intervalUrlSource.js";
import { registerBuiltInLazyDataSource } from "./lazyDataSourceRegistry.js";

/** @extends {IntervalUrlSource<import("@gmod/twobit").TwoBitFile, import("../../dataReadout.js").Datum[][]>} */
export default class TwoBitSource extends IntervalUrlSource {
    /**
     * @param {import("../../../spec/data.js").TwoBitData} params
     * @param {import("../../../view/view.js").default} view
     */
    constructor(params, view) {
        const paramsWithDefaults = {
            channel: /** @type {const} */ ("x"),
            windowSize: 7000,
            debounce: 200,
            debounceMode: /** @type {const} */ ("window"),
            ...params,
        };

        super(view, withoutExprRef(paramsWithDefaults.channel));
        this.params = this.activateUrlParams(paramsWithDefaults);

        this.setupUrlLoading({
            singleUrl: true,
            loadModules: loadTwoBitModules,
            createHandle: async (
                descriptor,
                { TwoBitFile, RemoteFileWithRangeCache }
            ) =>
                new TwoBitFile({
                    filehandle: new RemoteFileWithRangeCache(descriptor.url),
                }),
        });
    }

    get label() {
        return "twobitSource";
    }

    /**
     * @param {number[]} interval
     * @param {import("@gmod/twobit").TwoBitFile[]} handles
     * @param {AbortSignal} signal
     */
    async loadWindow(interval, [reader], signal) {
        const features = await this.discretizeAndLoad(
            interval,
            async ({ chrom, startPos, endPos }) => {
                const sequence = await reader.getSequence(
                    chrom,
                    startPos,
                    endPos
                );
                if (sequence !== undefined) {
                    return { chrom, start: startPos, sequence };
                }
            },
            signal
        );
        return {
            interval,
            data: [features.filter((feature) => feature !== undefined)],
        };
    }
}

async function loadTwoBitModules() {
    const [{ TwoBitFile }, { RemoteFileWithRangeCache }] = await Promise.all([
        import("@gmod/twobit"),
        import("@gmod/range-cache-filehandle"),
    ]);
    return { TwoBitFile, RemoteFileWithRangeCache };
}

/**
 * @param {import("../../../spec/data.js").LazyDataParams} params
 * @returns {params is import("../../../spec/data.js").TwoBitData}
 */
function isTwoBitSource(params) {
    return params.type === "twobit";
}

registerBuiltInLazyDataSource(isTwoBitSource, TwoBitSource);

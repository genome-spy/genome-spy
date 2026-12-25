import { withoutExprRef } from "../../../paramRuntime/exprRef.js";
import { registerBuiltInLazyDataSource } from "./lazyDataSourceRegistry.js";
import readSequenceWindow from "./readSequenceWindow.js";
import IntervalUrlSource from "./intervalUrlSource.js";

/** @extends {IntervalUrlSource<import("@gmod/indexedfasta").IndexedFasta, import("../../dataReadout.js").Datum[][]>} */
export default class IndexedFastaSource extends IntervalUrlSource {
    /**
     * @param {import("../../../spec/data.js").IndexedFastaData} params
     * @param {import("../../../view/view.js").default} view
     */
    constructor(params, view) {
        /** @type {import("../../../spec/data.js").IndexedFastaData} */
        const paramsWithDefaults = {
            channel: "x",
            windowSize: 7000,
            debounce: 200,
            debounceMode: "window",
            ...params,
        };

        super(view, withoutExprRef(paramsWithDefaults.channel));

        this.params = this.activateUrlParams(paramsWithDefaults, {
            descriptorKeys: ["indexUrl"],
        });

        if (!this.params.url) {
            throw new Error("No URL provided for IndexedFastaSource");
        }

        this.setupUrlLoading({
            singleUrl: true,
            loadModules: loadFastaModules,
            createHandle: async (descriptor, { IndexedFasta, RemoteFile }) =>
                new IndexedFasta({
                    fasta: new RemoteFile(descriptor.url),
                    fai: new RemoteFile(
                        descriptor.indexUrl ?? descriptor.url + ".fai"
                    ),
                }),
        });
    }

    get label() {
        return "indexedFastaSource";
    }

    /**
     * @param {number[]} interval
     * @param {import("@gmod/indexedfasta").IndexedFasta[]} handles
     * @param {AbortSignal} signal
     */
    loadWindow(interval, [reader], signal) {
        return readSequenceWindow(this.genome, interval, (chrom, start, end) =>
            reader.getSequence(chrom, start, end, { signal })
        );
    }
}

async function loadFastaModules() {
    const [{ IndexedFasta }, { RemoteFile }] = await Promise.all([
        import("@gmod/indexedfasta"),
        import("generic-filehandle2"),
    ]);
    return { IndexedFasta, RemoteFile };
}

registerBuiltInLazyDataSource("indexedFasta", IndexedFastaSource);

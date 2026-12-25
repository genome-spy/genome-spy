import { withoutExprRef } from "../../../paramRuntime/exprRef.js";
import { urlDescriptorKey } from "../urlDescriptor.js";
import { createTabixReader, vcfFieldNames } from "./tabixWindow.js";
import { isBuiltInReader } from "../../formats/builtInReader.js";
import { windowReaderHandles } from "./windowReader.js";
import IntervalUrlSource from "./intervalUrlSource.js";

/** @typedef {Extract<import("../../../spec/data.js").LazyDataParams, {type: "tabix" | "gff3" | "vcf"}>} TabixParams */

/** @typedef {import("./tabixWindow.js").Header & {id:number}} Handle */
/** @typedef {import("./tabixWindow.js").Result} Publication */

/** @extends {IntervalUrlSource<Handle,Publication>} */
export default class TabixSource extends IntervalUrlSource {
    /**
     * @param {TabixParams} params
     * @param {import("../../../view/view.js").default} view
     */
    constructor(params, view) {
        /** @type {TabixParams} */
        const paramsWithDefaults = {
            channel: "x",
            windowSize: 3_000_000,
            debounce: 200,
            debounceMode: "domain",
            addChrPrefix: false,
            ...params,
        };

        const channel = withoutExprRef(paramsWithDefaults.channel);
        super(view, channel);

        this.params = this.activateUrlParams(paramsWithDefaults, {
            descriptorKeys: ["indexUrl", "addChrPrefix"],
        });

        if (!withoutExprRef(this.params.url)) {
            throw new Error("No URL provided for TabixSource");
        }

        this.windowReader = createTabixReader(params.type);
        this.setupUrlLoading({
            loadsIndex: true,
            cacheKey: (descriptor) =>
                urlDescriptorKey(descriptor) +
                "\n" +
                JSON.stringify(withoutExprRef(this.params.addChrPrefix)),
            ...windowReaderHandles(this),
            createHandle: (descriptor, reader) => {
                const prefix = withoutExprRef(this.params.addChrPrefix);
                const input = {
                    ...descriptor,
                    sourceUrl: descriptor.url,
                    prefix: prefix === true ? "chr" : prefix || "",
                    columns:
                        this.params.type === "tabix"
                            ? withoutExprRef(this.params.columns)
                            : undefined,
                };
                return reader.open(input);
            },
        });
    }

    get useLocalReader() {
        return this.params.type === "tabix" && !isBuiltInReader("tsv");
    }

    get declaredFieldNames() {
        return this.params.type === "vcf" ? vcfFieldNames : undefined;
    }

    get supportsDictionaryEncoding() {
        return true;
    }

    /**
     * @param {number[]} interval
     * @param {Handle[]} handles
     * @param {AbortSignal} signal
     * @param {import("./intervalUrlSource.js").WindowProgress} progress
     */
    async loadWindow(interval, handles, signal, progress) {
        const regions =
            this.genome.continuousToDiscreteChromosomeIntervals(interval);
        const data = await this.windowReader.read(
            handles.map(({ id }) => id),
            {
                regions,
                parse:
                    this.params.type === "tabix"
                        ? withoutExprRef(this.params.parse)
                        : undefined,
                samples: this.shouldLoadField("SAMPLES"),
            },
            {
                signal,
                ...(handles.length === 1 && regions.length === 1 && progress),
            }
        );
        return { interval, data };
    }

    /**
     * @param {Publication} data
     * @param {number[]} interval
     * @param {Handle[]} handles
     */
    publishWindow(data, interval, handles) {
        const { rowCount, featureLineCount } = data;
        /** @type {import("../sourceMetadata.js").SourceMetadata} */
        let metadata;
        if (this.params.metadataParam !== undefined) {
            const counts = { rowCount, fileCount: handles.length };
            if (this.params.type === "vcf") {
                const sampleCounts = Object.freeze(
                    handles.map((h) => h.sampleCount)
                );
                metadata = { ...counts, sampleCounts };
            } else if (this.params.type === "gff3") {
                metadata = { ...counts, featureLineCount };
            } else metadata = counts;
        }

        this.reset();
        if ("files" in data) {
            for (const { file, chunks } of data.files)
                this.publishFileRows(file, chunks);
            this.complete({
                status: "ready",
                loadedDomain: interval,
                metadata,
            });
        } else {
            this.complete({
                status: "resident",
                id: data.block.accept(undefined, interval),
                loadedDomain: interval,
                metadata,
            });
        }
    }
}

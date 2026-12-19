import { withoutExprRef } from "../../../paramRuntime/paramUtils.js";
import { materializeRows } from "../../columnar/block.js";
import { bamMetadata } from "../sourceMetadata.js";
import { createBamReader, recordFields } from "./bamWindow.js";
import { registerBuiltInLazyDataSource } from "./lazyDataSourceRegistry.js";
import IntervalUrlSource from "./intervalUrlSource.js";

export { createBamReadDatum } from "./bamWindow.js";

/** @typedef {import("./bamWindow.js").BamHeader & {id:number}} BamHandle */
/** @typedef {import("./bamWindow.js").WindowResult | []} BamPublication */

/** @extends {IntervalUrlSource<BamHandle, BamPublication>} */
export default class BamSource extends IntervalUrlSource {
    windowReader = createBamReader();

    /**
     * @param {import("../../../spec/data.js").BamData} params
     * @param {import("../../../view/view.js").default} view
     */
    constructor(params, view) {
        /** @type {import("../../../spec/data.js").BamData} */
        const paramsWithDefaults = {
            channel: "x",
            windowSize: 20000,
            debounce: 200,
            debounceMode: "domain",
            ...params,
        };

        const channel = withoutExprRef(paramsWithDefaults.channel);
        super(view, channel);

        this.params = this.activateUrlParams(paramsWithDefaults, {
            descriptorKeys: ["indexUrl"],
        });

        /** @type {[string, string][]} */
        this.tagFields = createTagFields(paramsWithDefaults.tags);

        if (!this.params.url) {
            throw new Error("No URL provided for BamSource");
        }

        this.setupUrlLoading({
            singleUrl: true,
            loadsIndex: true,
            loadModules: async () => this.windowReader,
            createHandle: (descriptor, reader) => reader.open(descriptor),
            disposeHandle: ({ id }) => this.windowReader.close?.(id),
        });
    }

    get label() {
        return "bamSource";
    }

    get declaredFieldNames() {
        return [
            "chrom",
            ...recordFields,
            ...this.tagFields.map(([field]) => field),
        ];
    }

    /**
     * @param {number[]} interval
     * @param {BamHandle[]} handles
     * @param {AbortSignal} signal
     * @param {import("./intervalUrlSource.js").WindowProgress} progress
     */
    async loadWindow(interval, [handle], signal, progress) {
        const genomePrefix = this.genome.hasChrPrefix();
        const regions = this.genome
            .continuousToDiscreteChromosomeIntervals(interval)
            .map(({ chrom, startPos, endPos }) => ({
                chrom,
                startPos,
                endPos,
                refName:
                    genomePrefix === handle.hasChrPrefix
                        ? chrom
                        : genomePrefix
                          ? chrom.replace(/^chr/, "")
                          : "chr" + chrom,
            }));
        const data = await this.windowReader.read(
            [handle.id],
            {
                regions,
                tagFields: this.tagFields,
                fields: this.requestedFields,
                columnar: !!this.acceptColumnBlock,
                metadata: this.params.metadataParam !== undefined,
            },
            { signal, ...progress }
        );
        return { interval, data };
    }

    /**
     * @param {BamPublication} data
     * @param {number[]} interval
     */
    publishInterval(data, interval) {
        if (Array.isArray(data)) {
            this.publishData(
                [],
                interval,
                this.params.metadataParam === undefined
                    ? undefined
                    : bamMetadata([])
            );
            return;
        }
        const { block, stats } = data;
        this.publishData(
            !this.acceptColumnBlock && "columns" in block
                ? [Array.from(materializeRows([block]))]
                : block,
            interval,
            stats
        );
    }
}

/**
 * @param {import("../../../spec/data.js").LazyDataParams} params
 * @returns {params is import("../../../spec/data.js").BamData}
 */
function isBamSource(params) {
    return params?.type == "bam";
}

registerBuiltInLazyDataSource(isBamSource, BamSource);

/**
 * Validates the requested SAM tags and pairs each with its datum field name.
 *
 * @param {string[]} [tags]
 * @returns {[string, string][]} `[fieldName, tag]` pairs
 */
export function createTagFields(tags) {
    if (!tags) {
        return [];
    }
    if (!Array.isArray(tags)) {
        throw new Error("BAM tags must be an array of SAM tag names");
    }
    // Each tag occurs at most once per record, so a repeated name adds nothing
    return [...new Set(tags)].map((tag) => {
        if (!/^[A-Za-z][A-Za-z0-9]$/.test(tag)) {
            throw new Error(
                `Invalid SAM tag name "${tag}". Tags have two characters, e.g. "HP".`
            );
        }
        return ["tag_" + tag, tag];
    });
}

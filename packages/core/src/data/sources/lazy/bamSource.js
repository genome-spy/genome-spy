import { isExprRef, withoutExprRef } from "../../../paramRuntime/exprRef.js";
import { createBamReader, recordFields } from "./bamWindow.js";
import { registerBuiltInLazyDataSource } from "./lazyDataSourceRegistry.js";
import { windowReaderHandles } from "./windowReader.js";
import IntervalUrlSource from "./intervalUrlSource.js";

export { createBamReadDatum } from "./bamWindow.js";

/** @typedef {import("./bamWindow.js").BamHeader & {id:number}} BamHandle */
/** @typedef {import("./bamWindow.js").WindowResult} BamPublication */

/** @extends {IntervalUrlSource<BamHandle, BamPublication>} */
export default class BamSource extends IntervalUrlSource {
    windowReader = createBamReader();

    #dynamicWindow = false;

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
        this.#dynamicWindow = isExprRef(params.windowSize);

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
            ...windowReaderHandles(this),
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
        // A single contig has a constant offset from the linearized domain.
        // Metadata such as totalBases must be recomputed by a fresh read.
        const offset =
            this.#dynamicWindow &&
            regions.length === 1 &&
            this.params.metadataParam === undefined &&
            interval.every(Number.isInteger)
                ? interval[0] - regions[0].startPos
                : undefined;
        const data = await this.windowReader.read(
            [handle.id],
            {
                regions,
                offset,
                tagFields: this.tagFields,
                fields: this.requestedFields,
                metadata: this.params.metadataParam !== undefined,
            },
            { signal, ...progress }
        );
        if (offset === undefined) return { interval, data };

        // A resident block reuses its ticket. The worker applies the selection
        // when it receives the new logical domain with that ticket.
        const { block, select } = data;
        return {
            interval,
            data,
            select: (/** @type {number[]} */ bounds) => ({
                block: select ? select(bounds) : block,
            }),
        };
    }

    /**
     * @param {BamPublication} data
     * @param {number[]} interval
     */
    publishWindow(data, interval) {
        this.publishData(data.block, interval, data.stats);
    }
}

registerBuiltInLazyDataSource("bam", BamSource);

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

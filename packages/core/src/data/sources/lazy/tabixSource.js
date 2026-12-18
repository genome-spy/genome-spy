import { withoutExprRef } from "../../../paramRuntime/paramUtils.js";
import {
    attachDescriptorFieldsToData,
    urlDescriptorKey,
} from "../urlDescriptor.js";
import IntervalUrlSource from "./intervalUrlSource.js";

/** @typedef {Extract<import("../../../spec/data.js").LazyDataParams, {type: "tabix" | "gff3" | "vcf"}>} TabixParams */

/**
 * @template T
 * @template P
 * @abstract
 * @extends {IntervalUrlSource<TabixHandle, [TabixHandle, T[], number][][]>}
 */
export default class TabixSource extends IntervalUrlSource {
    /**
     * @typedef {object} TabixHandle
     * @prop {import("@gmod/tabix").TabixIndexedFile} tbiIndex
     * @prop {Map<string, string>} referenceNames GenomeSpy names mapped to indexed file names
     * @prop {Record<string, import("../../../spec/channel.js").Scalar>} [fields]
     * @prop {P} parserContext
     * @prop {string} url
     */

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

        this.setupUrlLoading({
            loadsIndex: true,
            cacheKey: (descriptor) =>
                urlDescriptorKey(descriptor) +
                "\n" +
                JSON.stringify(withoutExprRef(this.params.addChrPrefix)),
            loadModules: loadTabixModules,
            createHandle: (descriptor, { TabixIndexedFile, bgzf }) =>
                this.#createHandle(descriptor, TabixIndexedFile, bgzf),
        });
    }

    /** @protected */
    get supportsDictionaryEncoding() {
        return true;
    }

    /**
     * @param {import("../urlDescriptor.js").UrlDescriptor} descriptor
     * @param {typeof import("@gmod/tabix").TabixIndexedFile} TabixIndexedFile
     * @param {typeof import("./bgzfRead.js")} bgzf
     * @returns {Promise<TabixHandle>}
     */
    async #createHandle(descriptor, TabixIndexedFile, bgzf) {
        const addChrPrefix = withoutExprRef(this.params.addChrPrefix);
        const prefix = addChrPrefix === true ? "chr" : addChrPrefix || "";
        const tbiIndex = new TabixIndexedFile({
            bgzfWorkerPool: bgzf.getSharedWorkerPool(),
            filehandle: new bgzf.RemoteFile(descriptor.url),
            tbiFilehandle: new bgzf.RemoteFile(
                descriptor.indexUrl ?? descriptor.url + ".tbi"
            ),
        });
        const header = await tbiIndex.getHeader();

        // Preserve unconditional prefixing for lookup only, including names
        // that already have the prefix. Parsed records keep their original names.
        const referenceNames = new Map(
            (await tbiIndex.getReferenceSequenceNames()).map((name) => [
                prefix + name,
                name,
            ])
        );

        return {
            tbiIndex,
            referenceNames,
            fields: descriptor.fields,
            parserContext: await this._createParser(header, tbiIndex),
            url: descriptor.url,
        };
    }

    /**
     * Listen to the domain change event and update data when the covered windows change.
     *
     * @param {number[]} interval linearized domain
     * @param {TabixHandle[]} handles
     * @param {AbortSignal} signal
     * @param {import("./intervalUrlSource.js").WindowProgress} progress
     * @returns {Promise<{interval: number[], data: [TabixHandle, T[], number][][]}>}
     */
    async loadWindow(interval, handles, signal, progress) {
        return {
            interval,
            data: await this.discretizeAndLoad(
                interval,
                async (discreteInterval, signal, progress) =>
                    await Promise.all(
                        handles.map(async (handle) => {
                            /** @type {string[]} */
                            const lines = [];

                            const refName = handle.referenceNames.get(
                                discreteInterval.chrom
                            );
                            if (refName !== undefined) {
                                await handle.tbiIndex.getLines(
                                    refName,
                                    discreteInterval.startPos,
                                    discreteInterval.endPos,
                                    {
                                        lineCallback: (line) => {
                                            lines.push(line);
                                        },
                                        signal,
                                        onProgress: progress?.onProgress,
                                    }
                                );
                                if (progress) await progress.beginProcessing();
                            }

                            return /** @type {[TabixHandle, T[], number]} */ ([
                                handle,
                                attachDescriptorFieldsToData(
                                    this._parseFeatures(
                                        lines,
                                        handle.parserContext,
                                        handle.fields
                                    ),
                                    handle.fields
                                ),
                                lines.length,
                            ]);
                        })
                    ),
                signal,
                handles.length === 1 ? progress : undefined
            ),
        };
    }

    /**
     * @param {number[]} interval
     * @param {TabixHandle[]} handles
     */
    #windowMetadata(interval, handles) {
        if (this.params.metadataParam === undefined) return;
        const counts = {
            rowCount: 0,
            fileCount: handles.length,
            windowSpan: interval[1] - interval[0],
        };
        switch (this.params.type) {
            case "tabix":
                return counts;
            case "gff3":
                return { ...counts, featureLineCount: 0 };
            case "vcf": {
                const sampleCounts = handles.map(({ parserContext }) => {
                    const parser = /** @type {import("@gmod/vcf").default} */ (
                        parserContext
                    );
                    return parser.samples.length;
                });
                return { ...counts, sampleCounts: Object.freeze(sampleCounts) };
            }
            default:
                throw new Error("Unknown Tabix source type.");
        }
    }

    /**
     * @param {[TabixHandle, T[], number][][]} featureChunksByHandle
     * @param {number[]} interval
     * @param {TabixHandle[]} handles
     */
    publishInterval(featureChunksByHandle, interval, handles) {
        const metadata = this.#windowMetadata(interval, handles);
        this.reset();
        const fieldNames = this.declaredFieldNames;
        for (const [handleIndex, handle] of handles.entries()) {
            const chunks = featureChunksByHandle.map((featureChunks) => {
                const [chunkHandle, data, lineCount] =
                    featureChunks[handleIndex];
                if (chunkHandle !== handle)
                    throw new Error("Tabix feature chunks are out of order.");
                if (metadata) {
                    metadata.rowCount += data.length;
                    if ("featureLineCount" in metadata)
                        metadata.featureLineCount += lineCount;
                }
                return data;
            });
            this.publishFileRows(
                {
                    type: "file",
                    url: handle.url,
                    ...(fieldNames && {
                        fieldNames: [
                            ...fieldNames,
                            ...Object.keys(handle.fields ?? {}),
                        ],
                    }),
                },
                chunks
            );
        }
        this.completeWindow(metadata);
    }

    /**
     * @param {string} header
     * @param {import("@gmod/tabix").TabixIndexedFile} tbiIndex
     * @protected
     * @returns {Promise<P>}
     */
    async _createParser(header, tbiIndex) {
        return /** @type {P} */ (undefined);
    }

    /**
     * Read a prefix of the Tabix file and decode it as text.
     *
     * @param {import("@gmod/tabix").TabixIndexedFile} tbiIndex
     * @returns {Promise<string>}
     * @protected
     */
    async _readFilePrefix(tbiIndex) {
        const { maxBlockSize } = await tbiIndex.getMetadata();
        const tabixIndex = /** @type {any} */ (tbiIndex);
        const compressedPrefix = await tabixIndex.filehandle.read(
            maxBlockSize,
            0
        );
        const { unzip } = await import("./bgzfRead.js");
        const bytes = await unzip(compressedPrefix);
        return new TextDecoder("utf-8").decode(bytes);
    }

    /**
     * @abstract
     * @protected
     * @param {string[]} lines
     * @param {P} parserContext
     * @param {TabixHandle["fields"]} [fields]
     * @returns {T[]}
     */
    _parseFeatures(lines, parserContext, fields) {
        // Override me
        return [];
    }
}

async function loadTabixModules() {
    const [{ TabixIndexedFile }, bgzf] = await Promise.all([
        import("@gmod/tabix"),
        import("./bgzfRead.js"),
    ]);
    return { TabixIndexedFile, bgzf };
}

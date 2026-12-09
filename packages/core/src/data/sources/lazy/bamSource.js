import { withoutExprRef } from "../../../paramRuntime/paramUtils.js";
import { materializeRow } from "../../columnar/block.js";
import { markDenseColumn } from "../../columnar/fields.js";
import { listColumn } from "../../columnar/nestedColumns.js";
import { registerBuiltInLazyDataSource } from "./lazyDataSourceRegistry.js";
import IntervalUrlSource from "./intervalUrlSource.js";

/** @typedef {import("./singleAxisLazySource.js").WindowData} WindowData */
/** @typedef {import("@gmod/bam").BamRecord} BamRecord */
/** @typedef {{chrom: string, records: BamRecord[]}} ReadChunk */

const bamFieldNames = [
    "chrom",
    "start",
    "end",
    "name",
    "cigar",
    "mapq",
    "strand",
    "seq",
    "qual",
    "md",
    "flags",
    "isPaired",
    "isProperPair",
    "isDuplicate",
    "isQcFail",
    "isSecondary",
    "isSupplementary",
];
const prunableBamFields = new Set(["name", "cigar", "seq", "qual", "md"]);

/** @extends {IntervalUrlSource<BamHandle, WindowData>} */
export default class BamSource extends IntervalUrlSource {
    /**
     * @typedef {object} BamHandle
     * @prop {import("@gmod/bam").BamFile} bam
     * @prop {(chr: string) => string} fixChrPrefix
     */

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
            loadModules: loadBamModules,
            createHandle: (descriptor, { BamFile, RemoteFile }) =>
                this.#createHandle(descriptor, BamFile, RemoteFile),
        });
    }

    get label() {
        return "bamSource";
    }

    get declaredFieldNames() {
        return [...bamFieldNames, ...this.tagFields.map(([field]) => field)];
    }

    /**
     * @param {import("../urlDescriptor.js").UrlDescriptor} descriptor
     * @param {typeof import("@gmod/bam").BamFile} BamFile
     * @param {typeof import("generic-filehandle2").RemoteFile} RemoteFile
     */
    async #createHandle(descriptor, BamFile, RemoteFile) {
        const bam = new BamFile({
            bamFilehandle: new RemoteFile(descriptor.url),
            baiFilehandle: new RemoteFile(
                descriptor.indexUrl ?? descriptor.url + ".bai"
            ),
        });

        await bam.getHeader();
        const g = this.genome.hasChrPrefix();
        const b = bam.indexToChr?.[0]?.refName.startsWith("chr");
        const fixChrPrefix =
            g && !b
                ? (/** @type {string} */ chr) => chr.replace("chr", "")
                : !g && b
                  ? (/** @type {string} */ chr) => "chr" + chr
                  : (/** @type {string} */ chr) => chr;
        return { bam, fixChrPrefix };
    }

    /**
     * @param {number[]} interval linearized domain
     * @param {BamHandle[]} handles
     * @param {AbortSignal} signal
     * @param {import("./intervalUrlSource.js").WindowProgress} progress
     * @returns {Promise<{interval: number[], data: WindowData}>}
     */
    async loadWindow(interval, handles, signal, progress) {
        const handle = handles[0];
        const chunks = await this.discretizeAndLoad(
            interval,
            async (d, signal, progress) => ({
                chrom: d.chrom,
                records: await handle.bam.getRecordsForRange(
                    handle.fixChrPrefix(d.chrom),
                    d.startPos,
                    d.endPos,
                    { signal, onProgress: progress?.onProgress }
                ),
            }),
            signal,
            progress
        );
        await progress.beginProcessing();
        signal.throwIfAborted();

        const acceptColumns = !!this.acceptColumnBlock;
        const block = packBamReads(
            chunks,
            this.tagFields,
            acceptColumns,
            (field) => this.shouldLoadField(field)
        );
        if (acceptColumns) return { interval, data: block };

        let row = 0;
        return {
            interval,
            data: chunks.map(({ records }) =>
                records.map(() => materializeRow(block, row++))
            ),
        };
    }
}

async function loadBamModules() {
    const [{ BamFile }, { RemoteFile }] = await Promise.all([
        import("@gmod/bam"),
        import("generic-filehandle2"),
    ]);
    return { BamFile, RemoteFile };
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

/**
 * @param {string} chrom
 * @param {BamRecord} record
 * @param {[string, string][]} [tagFields] `[fieldName, tag]` pairs from
 *   `createTagFields`, copied onto the datum
 */
export function createBamReadDatum(chrom, record, tagFields = []) {
    return materializeRow(
        packBamReads([{ chrom, records: [record] }], tagFields),
        0
    );
}

/** @param {Uint8Array | undefined} qualities */
function copyReadQualities(qualities) {
    if (!qualities) return undefined;
    const copy = new Array(qualities.length);
    for (let i = 0; i < qualities.length; i++) copy[i] = qualities[i];
    return copy;
}

/** @param {readonly (Uint8Array | undefined)[]} reads */
function packReadQualities(reads) {
    const length = reads.reduce(
        (total, read) => total + (read?.length ?? 0),
        0
    );
    if (length > 0xffffffff) return reads.map(copyReadQualities);

    const values = new Uint8Array(length);
    const offsets = new Uint32Array(reads.length + 1);
    /** @type {(true | undefined)[] | undefined} */
    let presence;
    let offset = 0;
    for (let row = 0; row < reads.length; row++) {
        const read = reads[row];
        if (read) {
            values.set(read, offset);
            offset += read.length;
        } else {
            (presence ??= new Array(reads.length).fill(true))[row] = undefined;
        }
        offsets[row + 1] = offset;
    }
    return listColumn(offsets, values, { presence });
}

/**
 * @param {ReadChunk[]} chunks
 * @param {[string, string][]} tagFields
 * @param {boolean} [packQuality]
 * @param {(field: string) => boolean} [shouldLoadField]
 * @returns {import("../../columnar/block.js").Block}
 */
function packBamReads(
    chunks,
    tagFields,
    packQuality = false,
    shouldLoadField = () => true
) {
    const length = chunks.reduce(
        (total, { records }) => total + records.length,
        0
    );
    if (!length) return { length, columns: {} };

    const includedTags = tagFields.filter(([field]) => shouldLoadField(field));
    /** @type {Record<string, unknown[]>} */
    const columns = Object.fromEntries(
        [
            ...bamFieldNames.filter(
                (field) =>
                    !prunableBamFields.has(field) || shouldLoadField(field)
            ),
            ...includedTags.map(([field]) => field),
        ].map((name) => [name, new Array(length)])
    );
    const tags = includedTags.map(
        ([field, tag]) => /** @type {const} */ ([columns[field], tag])
    );
    const { name, cigar, seq, qual: qualities, md } = columns;

    let row = 0;
    for (const { chrom, records } of chunks) {
        columns.chrom.fill(chrom, row, row + records.length);
        for (const record of records) {
            columns.start[row] = record.start;
            columns.end[row] = record.end;
            if (name) name[row] = record.name;
            if (cigar) cigar[row] = record.CIGAR || "*";
            columns.mapq[row] = record.mq;
            columns.strand[row] = record.strand === 1 ? "+" : "-";
            if (seq) seq[row] = record.seq;
            if (qualities) {
                const quality = record.qual ?? undefined;
                qualities[row] = packQuality
                    ? quality
                    : copyReadQualities(quality);
            }
            if (md) md[row] = record.getTag("MD");
            columns.flags[row] = record.flags;
            columns.isPaired[row] = record.isPaired();
            columns.isProperPair[row] = record.isProperlyPaired();
            columns.isDuplicate[row] = record.isDuplicate();
            columns.isQcFail[row] = record.isFailedQc();
            columns.isSecondary[row] = record.isSecondary();
            columns.isSupplementary[row] = record.isSupplementary();
            for (const [column, tag] of tags) column[row] = record.getTag(tag);
            row++;
        }
    }

    // The reader exposes borrowed views. Copy them before publishing the block.
    const output =
        packQuality && qualities
            ? {
                  ...columns,
                  qual: packReadQualities(
                      /** @type {(Uint8Array | undefined)[]} */ (qualities)
                  ),
              }
            : columns;
    for (const column of Object.values(output)) markDenseColumn(column);
    return { length, columns: output };
}

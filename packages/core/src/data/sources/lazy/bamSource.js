import { withoutExprRef } from "../../../paramRuntime/paramUtils.js";
import { materializeRow } from "../../columnar/block.js";
import {
    allocateDictionaryCodes,
    dictionaryColumn,
} from "../../columnar/dictionaryColumn.js";
import { markDenseColumn } from "../../columnar/fields.js";
import { listColumn } from "../../columnar/nestedColumns.js";
import { registerBuiltInLazyDataSource } from "./lazyDataSourceRegistry.js";
import IntervalUrlSource from "./intervalUrlSource.js";

/** @typedef {import("@gmod/bam").BamRecord} BamRecord */
/** @typedef {import("../../columnar/block.js").Block} Block */
/** @typedef {{chrom: string, records: BamRecord[]}} ReadChunk */
/** @typedef {ReadChunk & {startPos: number, endPos: number}} ReadWindow */

/**
 * @typedef {object} PackedWindow
 * @prop {Block[]} blocks
 * @prop {Map<string | undefined, Block>} tiles
 * @prop {BamHandle} handle
 * @prop {readonly string[] | undefined} fields
 */

/** @typedef {import("../../dataReadout.js").Datum[][] | Block | PackedWindow} BamWindowData */

const recordFields = [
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

/** @extends {IntervalUrlSource<BamHandle, BamWindowData>} */
export default class BamSource extends IntervalUrlSource {
    /**
     * @typedef {object} BamHandle
     * @prop {import("@gmod/bam").BamFile} bam
     * @prop {(chr: string) => string} fixChrPrefix
     */

    /** @type {PackedWindow | undefined} */
    #packedWindow;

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
            createHandle: (descriptor, { BamFile, bgzf }) =>
                this.#createHandle(descriptor, BamFile, bgzf),
        });
        this.registerDisposer(() => {
            this.#packedWindow = undefined;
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

    invalidateData() {
        this.#packedWindow = undefined;
        super.invalidateData();
    }

    /**
     * @param {BamWindowData} data
     * @param {number[]} interval
     * @param {BamHandle[]} handles
     */
    publishInterval(data, interval, handles) {
        super.publishInterval(data, interval, handles);
        // Keep only the last published window. Aborted loads never enter the cache.
        this.#packedWindow =
            !Array.isArray(data) && "tiles" in data ? data : undefined;
    }

    /**
     * @param {import("../urlDescriptor.js").UrlDescriptor} descriptor
     * @param {typeof import("@gmod/bam").BamFile} BamFile
     * @param {typeof import("./bgzfRead.js")} bgzf
     */
    async #createHandle(descriptor, BamFile, bgzf) {
        const bam = new BamFile({
            bgzfWorkerPool: bgzf.getSharedWorkerPool(),
            bamFilehandle: new bgzf.RemoteFile(descriptor.url),
            baiFilehandle: new bgzf.RemoteFile(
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
     * @returns {Promise<{interval: number[], data: BamWindowData}>}
     */
    async loadWindow(interval, handles, signal, progress) {
        const handle = handles[0];
        // Query the whole window so reads crossing its left edge are included.
        // The cache only saves the work of packing records into columns.
        const chunks = await this.discretizeAndLoad(
            interval,
            async (d, signal, progress) => ({
                ...d,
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
        const pack = (/** @type {ReadChunk[]} */ chunks) =>
            packBamReads(chunks, this.tagFields, acceptColumns, (field) =>
                this.shouldLoadField(field)
            );
        if (acceptColumns) {
            return {
                interval,
                data: this.#packWindow(chunks, handle, pack) ?? pack(chunks),
            };
        }

        const block = pack(chunks);
        let row = 0;
        return {
            interval,
            data: chunks.map(({ records }) =>
                records.map(() => materializeRow(block, row++))
            ),
        };
    }

    /**
     * Pack reads by their start tile. Reads entering from the left depend on
     * the query boundary, so pack them into a separate block on every load.
     * @param {ReadWindow[]} chunks
     * @param {BamHandle} handle
     * @param {(chunks: ReadChunk[]) => Block} pack
     * @returns {PackedWindow | undefined}
     */
    #packWindow(chunks, handle, pack) {
        const size = withoutExprRef(this.params.windowSize);
        if (chunks.length !== 1 || !Number.isSafeInteger(size) || size <= 0)
            return;
        const { chrom, startPos, endPos, records } = chunks[0];
        if (!records.length) return;

        // Fall back to whole-window packing if grouping could reorder reads
        // or a read starts at or beyond the right edge.
        let lastStart = -Infinity;
        let ordered = true;
        const groups = Map.groupBy(records, ({ start }) => {
            ordered &&= start >= lastStart && start < endPos;
            lastStart = start;
            return start < startPos
                ? -1
                : Math.floor((start - startPos) / size);
        });
        if (!ordered) return;

        // Reuse is scoped to the same BAM handle and column projection.
        const fields = this.requestedFields;
        const previous = this.#packedWindow;
        const retained =
            previous?.handle === handle && previous.fields === fields
                ? previous.tiles
                : undefined;
        /** @type {Map<string | undefined, Block>} */
        const tiles = new Map();
        for (const [tile, records] of groups) {
            const start = startPos + tile * size;
            // A clipped tile can contain fewer reads than the full tile.
            const key =
                tile < 0
                    ? undefined
                    : `${chrom}:${size}:${start}:${Math.min(start + size, endPos)}`;
            const block = key === undefined ? undefined : retained?.get(key);
            tiles.set(
                key,
                block?.length === records.length
                    ? block
                    : pack([{ chrom, records }])
            );
        }
        return { blocks: Array.from(tiles.values()), tiles, handle, fields };
    }
}

async function loadBamModules() {
    const [{ BamFile }, bgzf] = await Promise.all([
        import("@gmod/bam"),
        import("./bgzfRead.js"),
    ]);
    return { BamFile, bgzf };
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

// Short sequences built by concatenation can retain many intermediate strings
// until the first mismatch lookup. Decode into a flat string before caching.
const baseCodes = Uint8Array.from("=ACMGRSVTWYHKDBN", (base) =>
    base.charCodeAt(0)
);
const sequenceBuffer = new Uint8Array(300);
const sequenceDecoder = new TextDecoder();

/** @param {BamRecord} record */
function decodeSequence(record) {
    const length = record.seq_length;
    if (length > 0 && length < sequenceBuffer.length) {
        const packed = record.NUMERIC_SEQ;
        if (packed.length !== Math.ceil(length / 2))
            throw new Error("Truncated BAM sequence");

        // TODO: Decode both bases per byte with a 256-entry Uint16Array lookup
        // in native byte order and reuse decoder input views by read length.
        for (let i = 0; i < packed.length; i++) {
            const pair = packed[i];
            sequenceBuffer[2 * i] = baseCodes[pair >>> 4];
            sequenceBuffer[2 * i + 1] = baseCodes[pair & 15];
        }
        // The last low nibble is padding for odd-length reads.
        return sequenceDecoder.decode(sequenceBuffer.subarray(0, length));
    }
    return record.seq;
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
            ...recordFields.filter(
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

    // Chunks already partition reads by chromosome. The zero-filled codes
    // cover the first (usually only) chunk without a per-read lookup.
    const codes = allocateDictionaryCodes(length, chunks.length);
    const chrom = dictionaryColumn(
        codes,
        chunks.map((chunk) => chunk.chrom)
    );
    let row = 0;
    for (const [index, { records }] of chunks.entries()) {
        if (index) codes.fill(index, row, row + records.length);
        for (const record of records) {
            columns.start[row] = record.start;
            columns.end[row] = record.end;
            if (name) name[row] = record.name;
            if (cigar) cigar[row] = record.CIGAR || "*";
            columns.mapq[row] = record.mq;
            columns.strand[row] = record.strand === 1 ? "+" : "-";
            if (seq) seq[row] = decodeSequence(record);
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
    /** @type {Record<string, import("../../columnar/block.js").Column>} */
    const output = { chrom, ...columns };
    if (packQuality && qualities) {
        output.qual = packReadQualities(
            /** @type {(Uint8Array | undefined)[]} */ (qualities)
        );
    }
    for (const column of Object.values(output)) markDenseColumn(column);
    return { length, columns: output };
}

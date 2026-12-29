import { finishFilter, materializeRow } from "../../columnar/block.js";
import {
    allocateDictionaryCodes,
    booleanColumn,
    dictionaryColumn,
} from "../../columnar/dictionaryColumn.js";
import { markDenseColumn } from "../../columnar/fields.js";
import { lazyStringColumn } from "../../columnar/lazyStringColumn.js";
import { listColumn } from "../../columnar/nestedColumns.js";
import { bamMetadata } from "../sourceMetadata.js";
import { createWindowReader } from "./windowReader.js";

/** @typedef {import("@gmod/bam").BamRecord} BamRecord */
/** @typedef {{chrom: string, records: BamRecord[]}} ReadChunk */

const readFields = [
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
];
const flagFields = [
    "isPaired",
    "isProperPair",
    "isDuplicate",
    "isQcFail",
    "isSecondary",
    "isSupplementary",
];
export const recordFields = [...readFields, ...flagFields];
const prunableBamFields = new Set(["name", "cigar", "seq", "qual", "md"]);

/** @typedef {{hasChrPrefix:boolean}} BamHeader */
/** @typedef {{regions:{chrom:string,refName:string,startPos:number,endPos:number}[], offset?:number, tagFields:[string,string][], fields?:readonly string[], metadata:boolean}} WindowRequest */
/** @typedef {{block:import("./singleAxisLazySource.js").WindowBlock, stats?:ReturnType<typeof bamMetadata>, select?:import("./windowReader.js").WindowSelector}} WindowResult */

/**
 * Use the shared decompression pool on the main thread. A dedicated
 * reader already runs off-thread and needs no nested worker pool.
 * @param {boolean} [usePool]
 * @returns {import("./windowReader.js").WindowReader<BamHeader,WindowRequest,WindowResult>}
 */
export function createBamReader(usePool = true) {
    return createWindowReader("bam", {
        async open({ url, indexUrl }) {
            const [{ BamFile }, bgzf] = await Promise.all([
                import("@gmod/bam"),
                import("./bgzfRead.js"),
            ]);
            const file = new BamFile({
                bgzfWorkerPool: usePool
                    ? bgzf.getSharedWorkerPool()
                    : undefined,
                bamFilehandle: new bgzf.RemoteFile(url),
                baiFilehandle: new bgzf.RemoteFile(indexUrl ?? url + ".bai"),
            });
            await file.getHeader();
            return {
                file,
                header: {
                    hasChrPrefix:
                        !!file.indexToChr?.[0]?.refName.startsWith("chr"),
                },
            };
        },
        async read(
            [bam],
            { regions, tagFields, fields, metadata, offset },
            { signal, onProgress, beginProcessing }
        ) {
            // Query each whole interval so reads spanning its left edge are included.
            const chunks = await Promise.all(
                regions.map(async ({ chrom, refName, startPos, endPos }) => ({
                    chrom,
                    records: await bam.getRecordsForRange(
                        refName,
                        startPos,
                        endPos,
                        {
                            signal,
                            onProgress:
                                regions.length === 1 ? onProgress : undefined,
                        }
                    ),
                }))
            );
            await beginProcessing?.();
            signal.throwIfAborted();
            const block = packBamReads(chunks, tagFields, fields);
            return {
                block,
                select:
                    offset === undefined
                        ? undefined
                        : bamSelector(block, offset),
                stats: metadata ? bamMetadata(chunks) : undefined,
            };
        },
    });
}

/**
 * Select from the original packed block, never from a previous selection.
 * Match @gmod/bam's half-open overlap, including its one-base minimum span.
 * @param {import("../../columnar/table.js").Block} block
 * @param {number} offset
 * @returns {import("./windowReader.js").WindowSelector}
 */
function bamSelector(block, offset) {
    const { start, end } = /** @type {{start:number[], end:number[]}} */ (
        block.columns
    );
    return ([a, b]) => {
        const from = a - offset;
        const to = b - offset;
        const rows = new Uint32Array(block.length);
        let n = 0;
        for (let i = 0; i < block.length; i++) {
            if (start[i] < to && Math.max(end[i], start[i] + 1) > from)
                rows[n++] = i;
        }
        return finishFilter(block, rows, n, { compact: true });
    };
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

// Write bytes in sequence order so the 16-bit lookup works on either endian.
const basePairs = new Uint16Array(256);
const pairBytes = new Uint8Array(basePairs.buffer);
const alphabet = "=ACMGRSVTWYHKDBN";
for (let i = 0; i < basePairs.length; i++) {
    pairBytes[2 * i] = alphabet.charCodeAt(i >>> 4);
    pairBytes[2 * i + 1] = alphabet.charCodeAt(i & 15);
}
const sequenceBuffer = new Uint16Array(150);
const decoder = new TextDecoder();

/** @param {Uint8Array} bytes @param {number} offset @param {number} length */
function decodeSequence(bytes, offset, length) {
    const pairs = Math.ceil(length / 2);
    const bases =
        pairs <= sequenceBuffer.length
            ? sequenceBuffer
            : new Uint16Array(pairs);
    for (let i = 0; i < pairs; i++) bases[i] = basePairs[bytes[offset + i]];
    // The last low nibble is padding for odd-length reads.
    return decoder.decode(new Uint8Array(bases.buffer, 0, length));
}

/**
 * Copy only the requested bytes. Keeping records or their subarrays in a
 * decoder would pin entire decompressed BAM chunks after cache eviction.
 * @param {ReadChunk[]} chunks
 * @param {number} length
 * @param {"name" | "seq"} field
 */
function packBamStrings(chunks, length, field) {
    const sequence = field === "seq";
    const lengths = sequence ? new Uint32Array(length) : new Uint8Array(length);
    let size = 0;
    let row = 0;
    for (const { records } of chunks) {
        for (const record of records) {
            // BAM names include a trailing NUL. Sequence lengths count bases.
            const n = sequence
                ? record.seq_length
                : record.read_name_length - 1;
            if (n < 0) throw new Error(`Invalid BAM ${field} length`);
            lengths[row++] = n;
            size += sequence ? Math.ceil(n / 2) : n;
        }
    }

    const offsets =
        size > 0xffffffff ? new Float64Array(length) : new Uint32Array(length);
    const bytes = new Uint8Array(size);
    let offset = 0;
    row = 0;
    for (const { records } of chunks) {
        for (const record of records) {
            const n = lengths[row];
            const source = record.byteArray;
            const start = sequence ? record.seqStart : record.b0;
            const count = sequence ? Math.ceil(n / 2) : n;
            if (start + count > source.length)
                throw new Error("Truncated BAM " + field);

            offsets[row++] = offset;
            // For short fields, creating a subarray costs more than the copy.
            if (count <= 48) {
                for (let i = 0; i < count; i++)
                    bytes[offset + i] = source[start + i];
            } else {
                bytes.set(source.subarray(start, start + count), offset);
            }
            offset += count;
        }
    }

    // Consecutive mismatches often read the same sequence several times.
    let lastRow = -1;
    let lastValue = "";

    /** @param {number} row */
    const read = (row) => {
        if (row !== lastRow) {
            const start = offsets[row];
            lastValue = sequence
                ? decodeSequence(bytes, start, lengths[row])
                : decoder.decode(bytes.subarray(start, start + lengths[row]));
            lastRow = row;
        }
        return lastValue;
    };
    return lazyStringColumn(length, {
        read,
        decodeAll: () => Array.from({ length }, (_, i) => read(i)),
    });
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

/** @param {unknown} value @returns {value is string | null | undefined} */
function isOptionalString(value) {
    return value == null || typeof value === "string";
}

/**
 * @param {ReadChunk[]} chunks
 * @param {[string, string][]} tagFields
 * @param {readonly string[]} [fields]
 * @returns {import("../../columnar/table.js").Block}
 */
function packBamReads(chunks, tagFields, fields) {
    const length = chunks.reduce(
        (total, { records }) => total + records.length,
        0
    );
    if (!length) return { length, columns: {} };

    // Chunks already partition reads by chromosome. The zero-filled codes
    // cover the first (usually only) chunk without a per-read lookup.
    const codes = allocateDictionaryCodes(length, chunks.length);
    const chrom = dictionaryColumn(
        codes,
        chunks.map((chunk) => chunk.chrom)
    );

    /** @type {Record<string, import("../../columnar/table.js").Column>} */
    const output = { chrom };
    /** @type {Record<string, unknown[]>} */
    const columns = {};
    for (const field of readFields) {
        if (fields && prunableBamFields.has(field) && !fields.includes(field))
            continue;
        if (field === "name" || field === "seq") {
            output[field] = packBamStrings(chunks, length, field);
        } else {
            output[field] = columns[field] = new Array(length);
        }
    }

    /** @type {Record<string, Uint8Array>} */
    const flags = {};
    for (const field of flagFields) {
        flags[field] = new Uint8Array(length);
        output[field] = booleanColumn(flags[field]);
    }

    /** @type {[unknown[], string][]} */
    const tags = [];
    for (const [field, tag] of tagFields) {
        if (fields && !fields.includes(field)) continue;
        if (tag === "MD") {
            // Either spelling may be projected out independently.
            columns.md ??= new Array(length);
            output[field] = columns.md;
        } else {
            const values = new Array(length);
            output[field] = values;
            tags.push([values, tag]);
        }
    }
    const { cigar, qual: qualities, md } = columns;

    let lastMatchLength = -1;
    let lastMatch = "";

    /** @param {BamRecord} record */
    function readCigar(record) {
        // A single M is one little-endian word just before SEQ, with opcode
        // zero in the low nibble. Only mapped reads have a usable reference span.
        if (
            record.num_cigar_bytes === 4 &&
            (record.byteArray[record.seqStart - 4] & 15) === 0 &&
            !record.isSegmentUnmapped()
        ) {
            const span = record.length_on_ref;
            if (span !== lastMatchLength) {
                lastMatch = span + "M";
                lastMatchLength = span;
            }
            return lastMatch;
        }
        return record.CIGAR || "*";
    }

    let row = 0;
    for (const [index, { records }] of chunks.entries()) {
        if (index) codes.fill(index, row, row + records.length);
        for (const record of records) {
            columns.start[row] = record.start;
            columns.end[row] = record.end;
            if (cigar) cigar[row] = readCigar(record);
            columns.mapq[row] = record.mq;
            columns.strand[row] = record.strand === 1 ? "+" : "-";
            if (qualities) qualities[row] = record.qual ?? undefined;
            if (md) md[row] = record.getTag("MD");
            columns.flags[row] = record.flags;
            flags.isPaired[row] = Number(record.isPaired());
            flags.isProperPair[row] = Number(record.isProperlyPaired());
            flags.isDuplicate[row] = Number(record.isDuplicate());
            flags.isQcFail[row] = Number(record.isFailedQc());
            flags.isSecondary[row] = Number(record.isSecondary());
            flags.isSupplementary[row] = Number(record.isSupplementary());
            for (const [column, tag] of tags) column[row] = record.getTag(tag);
            row++;
        }
    }

    // Expanded rows must share the original strings across worker replies.
    if (cigar) {
        output.cigar = lazyStringColumn(
            length,
            /** @type {string[]} */ (cigar)
        );
    }
    // MD is an auxiliary tag, so preserve unexpected non-string values as-is.
    if (md?.every(isOptionalString)) {
        const strings = lazyStringColumn(length, md);
        if (output.md) output.md = strings;
        if (output.tag_MD) output.tag_MD = strings;
    }

    // The reader exposes borrowed views. Copy them before publishing the block.
    if (qualities) {
        output.qual = packReadQualities(
            /** @type {(Uint8Array | undefined)[]} */ (qualities)
        );
    }
    for (const column of Object.values(output)) markDenseColumn(column);
    return { length, columns: output };
}

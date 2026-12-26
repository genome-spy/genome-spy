import { mapBlocks, physicalIndex, rowCount } from "../block.js";
import { dictionaryColumn } from "../dictionaryColumn.js";
import { bindField, fieldPath, getColumn, markDenseColumn } from "../fields.js";
import { createCigarWalker, fitsUint32Span } from "../kernels/cigarUtils.js";
import { parseMdTag } from "../kernels/mdUtils.js";
import { hasCell, readCell, readListElement } from "../nestedColumns.js";
import { createFieldGatherer, expansionFields } from "./expandBlock.js";

// MD reference letters are uppercase. Sequence fields may also contain
// other characters, in which case we keep the observed bases as strings.
const alphabet = "=ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const bases = Array.from(alphabet);

/**
 * @template {Uint8Array | Uint32Array | Float64Array} T
 * @param {T} column
 * @returns {T}
 */
function grow(column) {
    const Type = /** @type {new (length: number) => T} */ (column.constructor);
    const larger = new Type(Math.max(64, column.length * 2));
    larger.set(column);
    return larger;
}

const singleMOperation = /^[1-9][0-9]*M$/;
const matchOnlyMd = /^[0-9]+$/;
// baseQuality can inherit a score when the read lacks one.
const generated = new Set([
    "mismatchStart",
    "mismatchEnd",
    "readOffset",
    "base",
    "refBase",
]);

/** @param {{start?: string, cigar?: string, sequence?: string, quality?: string, md?: string, copyFields?: string[]}} [spec] @param {import("../fields.js").LocateField} [locate] @returns {import("../graph.js").Operator} */
export function createAlignmentMismatches(
    {
        start = "start",
        cigar = "cigar",
        sequence = "seq",
        quality = "qual",
        md = "md",
        copyFields,
    } = {},
    locate = fieldPath
) {
    const paths = [
        locate(start, "start"),
        locate(cigar, "cigar"),
        locate(sequence, "sequence"),
        locate(md, "md"),
    ];
    const qualityPath = locate(quality, "quality");

    /** @param {import("../table.js").Block} block */
    function expandBlock(block) {
        const output = createMismatchColumns();
        const [readStart, readCigar, readSeq, readMd] = paths.map((path) =>
            bindField(block, path)
        );
        const qualityColumn = getColumn(block, qualityPath[0]);
        const readQuality =
            qualityPath.length > 1 && bindField(block, qualityPath);
        const walkCigar = createCigarWalker();

        for (let index = 0, count = rowCount(block); index < count; index++) {
            const row = physicalIndex(block, index);
            const cigar = readCigar(row);
            if (typeof cigar !== "string" || !cigar.length)
                throw new Error(
                    `Malformed CIGAR string: ${JSON.stringify(cigar)}`
                );
            if (cigar === "*") continue;
            const start = readStart(row);
            if (!Number.isFinite(start))
                throw new Error(`Invalid CIGAR start coordinate: ${start}`);
            const md = readMd(row);
            if (typeof md !== "string" || !md.length)
                throw new Error("alignmentMismatches requires the MD tag");

            // Match-only rows emit nothing. Keep nested quality reads on
            // the regular path so field errors still surface.
            if (
                qualityPath.length === 1 &&
                singleMOperation.test(cigar) &&
                matchOnlyMd.test(md)
            )
                continue;

            const events = parseMdTag(md);

            const quality =
                readQuality && qualityColumn && hasCell(qualityColumn, row)
                    ? readQuality(row)
                    : undefined;
            /** @param {number} position @param {number} offset @param {string} reference */
            const emitMismatch = (position, offset, reference) => {
                const sequence = readSeq(row);
                if (typeof sequence !== "string")
                    throw new Error(
                        "alignmentMismatches requires read sequence"
                    );
                const base = sequence[offset];
                if (typeof base !== "string")
                    throw new Error(
                        `Read sequence is too short for mismatch offset: ${offset}`
                    );
                let score;
                if (!readQuality && qualityColumn)
                    score = readListElement(qualityColumn, row, offset);
                else if (Array.isArray(quality)) score = quality[offset];

                output.emit(row, position, offset, base, reference, score);
            };
            // CIGAR blocks and MD events both advance in reference order.
            // Keep the first unconsumed event for the next aligned block.
            let cursor = 0;
            let skippedBases = 0;
            walkCigar(
                cigar,
                start,
                (op, cigarStart, _end, length, readStart) => {
                    // MD offsets include deletions but omit reference skips.
                    if (op === "N") {
                        skippedBases += length;
                        return;
                    }
                    if (op !== "M" && op !== "X") return;

                    const mdStart = cigarStart - start - skippedBases;
                    while (
                        cursor < events.length &&
                        events[cursor].refOffset < mdStart
                    ) {
                        cursor++;
                    }

                    if (op === "M") {
                        const mdEnd = mdStart + length;
                        while (
                            cursor < events.length &&
                            events[cursor].refOffset < mdEnd
                        ) {
                            const event = events[cursor++];
                            if (event.type !== "mismatch") continue;
                            const i = event.refOffset - mdStart;
                            emitMismatch(
                                cigarStart + i,
                                readStart + i,
                                event.refBase
                            );
                        }
                    } else {
                        for (let i = 0; i < length; i++) {
                            const event = events[cursor++];
                            if (
                                event?.type !== "mismatch" ||
                                event.refOffset !== mdStart + i
                            )
                                throw new Error(
                                    "MD tag does not provide a reference base for X operation"
                                );
                            emitMismatch(
                                cigarStart + i,
                                readStart + i,
                                event.refBase
                            );
                        }
                    }
                }
            );
        }

        return output;
    }

    return {
        name: "alignmentMismatches",
        ...expansionFields(generated, [...paths, qualityPath], copyFields),
        run(table, _values, _sides, projection) {
            const gather = createFieldGatherer(copyFields, projection);
            return mapBlocks(table, (block, facet) => {
                const output = expandBlock(block);
                const order = output.order();
                // Sparse scores may need an inherited value or a missing-field diagnostic.
                const optional = output.denseScores()
                    ? "baseQuality"
                    : undefined;
                const columns = gather(block, facet, order, optional);
                output.finish(columns);
                return { length: order.length, columns, file: block.file };
            });
        },
    };
}

function createMismatchColumns() {
    // Only aligned MD events emit rows. Grow as needed, then publish
    // exact-size buffers so worker replies don't copy spare capacity.
    let order = new Uint32Array(0);
    /** @type {Uint32Array | Float64Array} */
    let starts = new Uint32Array(0);
    let offsets = new Uint32Array(0);
    let references = new Uint8Array(0);

    /** @type {Uint8Array | string[]} */
    let observed = new Uint8Array(0);

    /** @type {Uint8Array | unknown[]} */
    let scores = new Uint8Array(0);
    let length = 0;

    /**
     * @param {number} row
     * @param {number} position
     * @param {number} offset
     * @param {string} base
     * @param {string} reference
     * @param {unknown} score
     */
    function emit(row, position, offset, base, reference, score) {
        if (length === order.length) {
            order = grow(order);
            starts = grow(starts);
            offsets = grow(offsets);
            references = grow(references);
            if (!Array.isArray(observed)) observed = grow(observed);
            if (!Array.isArray(scores)) scores = grow(scores);
        }

        if (!fitsUint32Span(position, 1) && starts instanceof Uint32Array)
            starts = new Float64Array(starts);

        order[length] = row;
        starts[length] = position;
        offsets[length] = offset;
        references[length] = alphabet.indexOf(reference);
        const code = alphabet.indexOf(base);
        if (code < 0 && !Array.isArray(observed)) {
            observed = Array.from(
                observed.subarray(0, length),
                (i) => bases[i]
            );
        }
        if (Array.isArray(observed)) observed[length] = base;
        else observed[length] = code;

        // Switch to sparse storage if a byte would lose information, even -0.
        if (
            !Array.isArray(scores) &&
            (typeof score !== "number" || !Object.is(score, score & 255))
        ) {
            scores = Array.from(scores.subarray(0, length));
        }
        if (score != null) scores[length] = score;
        length++;
    }

    /** @param {Record<string, import("../table.js").Column>} columns */
    function finish(columns) {
        const Type = starts instanceof Uint32Array ? Uint32Array : Float64Array;
        const mismatchEnd = new Type(length);
        for (let i = 0; i < length; i++) mismatchEnd[i] = starts[i] + 1;
        if (Array.isArray(observed)) markDenseColumn(observed);
        const generated = {
            mismatchStart: starts.slice(0, length),
            mismatchEnd,
            readOffset: offsets.slice(0, length),
            base: Array.isArray(observed)
                ? observed
                : dictionaryColumn(observed.slice(0, length), bases),
            refBase: dictionaryColumn(references.slice(0, length), bases),
        };
        for (const [field, column] of Object.entries(generated)) {
            if (length || !Object.hasOwn(columns, field))
                columns[field] = column;
        }

        // Missing scores inherit a copied baseQuality when available.
        const previous = columns.baseQuality;
        if (!scores.length && previous) return;
        if (Array.isArray(scores)) {
            scores.length = length;
            for (let i = 0; previous && i < length; i++) {
                if (!Object.hasOwn(scores, i) && hasCell(previous, i))
                    scores[i] = readCell(previous, i);
            }
            columns.baseQuality = scores;
        } else columns.baseQuality = scores.slice(0, length);
    }
    return {
        emit,
        finish,
        order: () => order.subarray(0, length),
        denseScores: () => !Array.isArray(scores),
    };
}

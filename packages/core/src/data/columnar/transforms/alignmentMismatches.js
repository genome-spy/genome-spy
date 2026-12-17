import { bindField, fieldPath, getColumn } from "../fields.js";
import { createCigarWalker } from "../kernels/cigarUtils.js";
import { parseMdTag } from "../kernels/mdUtils.js";
import {
    hasCell,
    isList,
    readCell,
    readListElement,
} from "../nestedColumns.js";
import { expandBlock } from "./expandBlock.js";

const singleMOperation = /^[1-9][0-9]*M$/;
const matchOnlyMd = /^[0-9]+$/;

/** @param {{start?: string, cigar?: string, sequence?: string, quality?: string, md?: string, copyFields?: string[]}} [spec] @param {import("../fields.js").LocateField} [locate] */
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
    const names = [
        "mismatchStart",
        "mismatchEnd",
        "readOffset",
        "base",
        "refBase",
        "baseQuality",
    ];
    const paths = [
        locate(start, "start"),
        locate(cigar, "cigar"),
        locate(sequence, "sequence"),
        locate(md, "md"),
    ];
    const qualityPath = locate(quality, "quality");
    return expandBlock(
        "alignmentMismatches",
        names,
        (block) => {
            const [readStart, readCigar, readSeq, readMd] = paths.map((path) =>
                bindField(block, path)
            );
            const qualityColumn = getColumn(block, qualityPath[0]);
            const packedQuality =
                qualityPath.length === 1 && isList(qualityColumn)
                    ? qualityColumn
                    : undefined;
            const readQuality = bindField(block, qualityPath);
            const walkCigar = createCigarWalker();
            return (row, emit) => {
                const cigar = readCigar(row);
                if (typeof cigar !== "string" || !cigar.length)
                    throw new Error(
                        `Malformed CIGAR string: ${JSON.stringify(cigar)}`
                    );
                if (cigar === "*") return;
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
                ) {
                    return;
                }

                const events = parseMdTag(md);

                const quality =
                    !packedQuality &&
                    qualityColumn &&
                    hasCell(qualityColumn, row)
                        ? qualityPath.length === 1
                            ? readCell(qualityColumn, row)
                            : readQuality(row)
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
                    if (packedQuality)
                        score = readListElement(packedQuality, row, offset);
                    else if (Array.isArray(quality)) score = quality[offset];

                    if (score != null) {
                        emit(
                            position,
                            position + 1,
                            offset,
                            base,
                            reference,
                            score
                        );
                    } else {
                        emit(position, position + 1, offset, base, reference);
                    }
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
            };
        },
        { copyFields, fixedFileShape: true }
    );
}

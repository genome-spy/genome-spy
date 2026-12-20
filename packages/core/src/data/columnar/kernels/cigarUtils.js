/**
 * @typedef {"M" | "I" | "D" | "N" | "S" | "H" | "P" | "=" | "X"} CigarOp
 *
 * @typedef {"aligned" | "insertion" | "deletion" | "skip" | "softClip" | "hardClip" | "padding"} CigarType
 *
 * @callback EmitCigarOperation
 * @param {CigarOp} op
 * @param {number} cigarStart
 * @param {number} cigarEnd
 * @param {number} length
 * @param {number} readStart
 * @param {number} readEnd
 * @param {CigarType} cigarType
 *
 * @typedef {object} CigarOperationSemantics
 * @prop {boolean} consumesQuery
 * @prop {boolean} consumesReference
 * @prop {CigarType} cigarType
 */

/**
 * CIGAR operation parsing follows SAMv1, section 1.4 and the CIGAR operation
 * table: https://samtools.github.io/hts-specs/SAMv1.pdf
 *
 * Keep this table aligned with the spec's query/reference consumption rules.
 *
 * @type {Record<CigarOp, CigarOperationSemantics>}
 */
const operationSemantics = {
    M: { consumesQuery: true, consumesReference: true, cigarType: "aligned" },
    I: {
        consumesQuery: true,
        consumesReference: false,
        cigarType: "insertion",
    },
    D: {
        consumesQuery: false,
        consumesReference: true,
        cigarType: "deletion",
    },
    N: { consumesQuery: false, consumesReference: true, cigarType: "skip" },
    S: {
        consumesQuery: true,
        consumesReference: false,
        cigarType: "softClip",
    },
    H: {
        consumesQuery: false,
        consumesReference: false,
        cigarType: "hardClip",
    },
    P: {
        consumesQuery: false,
        consumesReference: false,
        cigarType: "padding",
    },
    "=": { consumesQuery: true, consumesReference: true, cigarType: "aligned" },
    X: { consumesQuery: true, consumesReference: true, cigarType: "aligned" },
};

// Share the vocabularies across blocks. Keep them read-only by contract:
// freezing these arrays slows indexed dictionary reads in V8.
export const cigarOps = /** @type {readonly CigarOp[]} */ (
    Object.keys(operationSemantics)
);
/** @type {readonly CigarType[]} */
export const cigarTypes = Array.from(
    new Set(cigarOps.map((op) => operationSemantics[op].cigarType))
);

/** @type {(CigarOperationSemantics & {op: CigarOp})[]} */
const operations = [];
for (const op of cigarOps) {
    operations[op.charCodeAt(0)] = { op, ...operationSemantics[op] };
}

/**
 * Include the exclusive end. CIGAR lengths are nonnegative integers.
 * @param {number} start
 * @param {number} length
 */
export function fitsUint32Span(start, length) {
    return Object.is(start, start >>> 0) && start + length <= 0xffffffff;
}

/**
 * Validate before emitting anything. The sum of operation lengths bounds
 * both the query and reference spans, even when only one cursor advances.
 * @param {string} cigar
 */
export function measureCigar(cigar) {
    if (cigar === "*") return { count: 0, totalLength: 0 };
    if (
        typeof cigar !== "string" ||
        !operations[cigar.charCodeAt(cigar.length - 1)]
    )
        throw malformedCigar(cigar);

    let count = 0;
    let length = 0;
    let totalLength = 0;
    for (let i = 0; i < cigar.length; i++) {
        const code = cigar.charCodeAt(i);
        if (code >= 48 && code <= 57) {
            length = length * 10 + (code - 48);
        } else {
            if (!length || !operations[code]) throw malformedCigar(cigar);
            totalLength += length;
            length = 0;
            count++;
        }
    }
    return { count, totalLength };
}

/** @param {unknown} cigar */
function malformedCigar(cigar) {
    return new Error(`Malformed CIGAR string: ${JSON.stringify(cigar)}`);
}

/**
 * Stream coordinates from a 0-based reference start without allocating an
 * object per operation. Short reads often repeat a single match such as 150M.
 * @param {{validated?: boolean}} [options] Set only after measureCigar.
 */
export function createCigarWalker({ validated = false } = {}) {
    let matchCigar = "*";
    let matchLength = 0;

    /**
     * @param {string} cigar
     * @param {number} start
     * @param {EmitCigarOperation} emit
     */
    return (cigar, start, emit) => {
        if (!Number.isFinite(start)) {
            throw new Error(`Invalid CIGAR start coordinate: ${start}`);
        }
        if (cigar === "*") return;
        if (cigar === matchCigar) {
            const length = matchLength;
            emit("M", start, start + length, length, 0, length, "aligned");
            return;
        }
        if (!validated) measureCigar(cigar);

        let refPos = start;
        let readPos = 0;
        let length = 0;
        let first = true;
        for (let i = 0; i < cigar.length; i++) {
            const code = cigar.charCodeAt(i);
            if (code >= 48 && code <= 57) {
                length = length * 10 + (code - 48);
                continue;
            }

            const { op, consumesReference, consumesQuery, cigarType } =
                operations[code];
            if (first && op === "M" && i === cigar.length - 1) {
                matchCigar = cigar;
                matchLength = length;
            }
            first = false;

            const cigarStart = refPos;
            const readStart = readPos;
            if (consumesReference) refPos += length;
            if (consumesQuery) readPos += length;

            emit(op, cigarStart, refPos, length, readStart, readPos, cigarType);
            length = 0;
        }
    };
}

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

/** @type {(CigarOperationSemantics & {op: CigarOp})[]} */
const operations = [];
for (const op of /** @type {CigarOp[]} */ (Object.keys(operationSemantics))) {
    operations[op.charCodeAt(0)] = { op, ...operationSemantics[op] };
}

/**
 * Check the entire string before emitting even the first operation.
 * @param {string} cigar
 */
function isValidCigar(cigar) {
    if (!operations[cigar.charCodeAt(cigar.length - 1)]) return false;

    let positive = false;
    for (let i = 0; i < cigar.length; i++) {
        const code = cigar.charCodeAt(i);
        if (code >= 48 && code <= 57) {
            positive ||= code !== 48;
        } else {
            if (!positive || !operations[code]) return false;
            positive = false;
        }
    }
    return true;
}

/**
 * Stream coordinates from a 0-based reference start without allocating an
 * object per operation. Short reads often repeat a single match such as 150M.
 */
export function createCigarWalker() {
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
        if (typeof cigar !== "string" || !isValidCigar(cigar)) {
            throw new Error(`Malformed CIGAR string: ${JSON.stringify(cigar)}`);
        }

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

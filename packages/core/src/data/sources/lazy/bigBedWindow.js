import createIndexer from "../../../utils/indexer.js";
import {
    isBedItemColor,
    isBedPlaceholder,
    isBedText,
    parseBedRow,
} from "../../formats/bedFields.js";
import { createDescriptorFieldAttacher } from "../urlDescriptor.js";
import { createWindowReader } from "./windowReader.js";
import { allocateDictionaryColumn } from "../../columnar/dictionaryColumn.js";
import { markDenseColumn } from "../../columnar/fields.js";

/** @typedef {"number" | "text" | "color" | "strand"} FieldKind */
/** @typedef {Pick<import("@gmod/bbi").Feature, "start" | "end" | "rest">} Feature */
/** @typedef {{file:Parser, chrom: string, features: Feature[]}} FeatureChunk */
/** @typedef {import("../urlDescriptor.js").UrlDescriptor["fields"]} DescriptorFields */
/** @typedef {import("./intervalUrlSource.js").CoordinateColumn | unknown[]} ColumnBuffer */

/** @typedef {{regions: import("../../../genome/genome.js").DiscreteChromosomeInterval[]}} WindowRequest */
/** @typedef {{rowCount:number} & (import("../sourcePublication.js").FileResult | {block:import("../sourcePublication.js").ResidentBlock})} WindowResult */
/**
 * @typedef {object} ScalarLayout
 * @prop {string} key Includes field order, conversions and descriptor keys.
 * @prop {string[]} names
 * @prop {FieldKind[]} kinds
 * @prop {[string, import("../../../spec/channel.js").Scalar][]} metadata
 *
 * @typedef {(chrom:string, feature:Feature)=>Record<string, unknown>} RowParser
 * @typedef {ScalarLayout | {parseLine:RowParser}} Parser
 */

/** @returns {import("./windowReader.js").WindowReader<{},WindowRequest,WindowResult>} */
export function createBigBedReader() {
    /** @type {ReturnType<typeof loadBigBedModules>} */
    let modules;
    return createWindowReader("bigbed", {
        async open({ url, fields }) {
            const { BigBed, RemoteFile, BED } = await (modules ??=
                loadBigBedModules());
            const bbi = new BigBed({ filehandle: new RemoteFile(url) });
            const { autoSql, fieldCount } = await bbi.getHeader();
            const parser = new BED({ autoSql });
            return {
                file: {
                    bbi,
                    batch: { type: /** @type {const} */ ("file") },
                    ...createParser(parser, fields, fieldCount, !!autoSql),
                },
                header: {},
            };
        },
        async read(
            files,
            { regions },
            { signal, onProgress, beginProcessing }
        ) {
            const chunks = await Promise.all(
                regions.flatMap(({ chrom, startPos, endPos }) =>
                    files.map(async (file) => ({
                        file,
                        chrom,
                        features: await file.bbi.getFeatures(
                            chrom,
                            startPos,
                            endPos,
                            { signal, onProgress }
                        ),
                    }))
                )
            );
            await beginProcessing?.();
            signal.throwIfAborted();

            // Preserve region-major order and reuse one file identity across
            // regions so schema-dependent transforms see each descriptor.
            const batches =
                files.length === 1
                    ? [{ file: files[0].batch, block: parseWindow(chunks) }]
                    : chunks.map((chunk) => ({
                          file: chunk.file.batch,
                          block: parseWindow([chunk]),
                      }));
            return {
                files: batches,
                rowCount: batches.reduce((n, b) => n + b.block.length, 0),
            };
        },
    });
}

/**
 * Keep interval coordinates exact when the reader returns a value outside uint32.
 * @param {ColumnBuffer} column
 * @param {number} index
 * @param {number} value
 */
function writeCoordinate(column, index, value) {
    if (!Object.is(value, value >>> 0) && column instanceof Uint32Array) {
        column = new Float64Array(column);
    }
    column[index] = value;
    return column;
}

/**
 * Scalar records keep their literal strand and numeric coordinates, even
 * when another file in the same window requires sparse row packing.
 *
 * @param {import("@gmod/bed").default} parser
 * @param {DescriptorFields} fields
 * @param {number} fieldCount
 * @param {boolean} hasAutoSql
 * @returns {Parser}
 */
export function createParser(parser, fields, fieldCount, hasAutoSql) {
    const tail = parser.autoSql.fields.slice(3);
    const names = tail.map((field) => field.name);
    /** @type {FieldKind[]} */
    const kinds = [];

    for (const [i, { name, type, isNumeric, isArray }] of tail.entries()) {
        // Column 9 can contain RGB triples even when declared as uint.
        const color = i === 5 && isBedItemColor(name);
        if (isArray) break;
        if (isNumeric) {
            kinds.push(color ? "color" : "number");
        } else if (name === "name" || color || isBedText(type)) {
            kinds.push(name === "strand" ? "strand" : "text");
        } else {
            break;
        }
    }

    const scalar = kinds.length === tail.length;

    // Only compatible, collision-free layouts can share a dense block.
    // The row attacher checks overlapping descriptor values on emitted rows.
    const keys = Object.keys(fields ?? {});
    const all = ["chrom", "chromStart", "chromEnd", ...names, ...keys];
    if (
        scalar &&
        new Set(all).size === all.length &&
        !all.some((name) => name in Object.prototype)
    ) {
        const key = JSON.stringify([names, kinds, keys]);
        return { key, names, kinds, metadata: Object.entries(fields ?? {}) };
    }

    const attach = createDescriptorFieldAttacher(fields);
    return {
        parseLine(chrom, { start, end, rest }) {
            if (!scalar) {
                const values = [chrom, String(start), String(end)];
                if (fieldCount > 3 || rest) values.push(...rest.split("\t"));
                return attach(parseBedRow(parser, values, hasAutoSql));
            }

            /** @type {Record<string, unknown>} */
            const row = { chrom, chromStart: start, chromEnd: end };
            const tokens = rest.split("\t");
            for (let j = 0; j < names.length; j++) {
                row[names[j]] = readToken(kinds[j], tokens[j] ?? "");
            }
            return attach(row);
        },
    };
}

/** @param {FieldKind} kind @param {string} token */
function readToken(kind, token) {
    if (kind === "strand") return token;
    if (isBedPlaceholder(token)) return kind === "number" ? NaN : null;
    if (kind === "text" || (kind === "color" && token.includes(",")))
        return token;
    return Number(token);
}

/**
 * Accumulate short signed integers directly, including integer tokens in
 * float fields. A longer mantissa may need rounding. Give Number the whole
 * token in that case, and for fractions, exponents and other spellings.
 *
 * @param {string} line
 * @param {number} start
 * @param {Float64Array} column
 * @param {number} row
 */
function writeNumber(line, start, column, row) {
    const negative = line.charCodeAt(start) === 45;
    const first = negative ? start + 1 : start;
    let end = first;
    let value = 0;

    while (end < line.length) {
        const code = line.charCodeAt(end);
        if (code === 9) break;
        if (code < 48 || code > 57 || end - first === 15) {
            end = line.indexOf("\t", end);
            if (end < 0) end = line.length;
            column[row] = Number(line.slice(start, end));
            return end + 1;
        }
        value = value * 10 + (code - 48);
        end++;
    }

    column[row] = end === first ? NaN : negative ? -value : value;
    return end + 1;
}

/**
 * Keep the inner loop over wide matrices free of per-field dispatch.
 * @param {string} line
 * @param {Float64Array[]} buffers
 * @param {number} row
 */
function writeNumbers(line, buffers, row) {
    let pos = 0;
    for (let j = 0; j < buffers.length; j++) {
        pos = writeNumber(line, pos, buffers[j], row);
    }
}

/**
 * @param {string} line
 * @param {ColumnBuffer[]} buffers
 * @param {number} row
 * @param {FieldKind[]} kinds
 */
function writeMixed(line, buffers, row, kinds) {
    let pos = 0;
    for (let j = 0; j < buffers.length; j++) {
        const buffer = buffers[j];
        if (buffer instanceof Float64Array) {
            pos = writeNumber(line, pos, buffer, row);
        } else {
            let end = line.indexOf("\t", pos);
            if (end < 0) end = line.length;
            buffer[row] = readToken(kinds[j], line.slice(pos, end));
            pos = end + 1;
        }
    }
}

/**
 * @param {FeatureChunk[]} chunks
 * @returns {import("../../columnar/table.js").Block}
 */
export function parseWindow(chunks) {
    const length = chunks.reduce(
        (sum, { features }) => sum + features.length,
        0
    );
    if (!length) return { length, columns: {} };

    const first = chunks[0].file;
    const dense =
        "key" in first &&
        chunks.every(({ file }) => "key" in file && file.key === first.key);

    /** @type {ReturnType<typeof createIndexer<string>>} */
    const codes = createIndexer();
    let chrom;
    if (dense) {
        for (const chunk of chunks) codes(chunk.chrom);
        chrom = allocateDictionaryColumn(length, codes.domain());
    }

    /** @type {Record<string, ColumnBuffer>} */
    const columns = Object.create(null);
    /** @type {Record<string, number>} */
    const present = Object.create(null);

    // Only compatible files can share typed buffers. For mixed schemas
    // allocate fields on first use and leave holes for absent values.
    /** @param {string} name @param {number} count */
    function plain(name, count) {
        if (!dense) present[name] = (present[name] ?? 0) + count;
        return /** @type {unknown[]} */ (columns[name] ??= new Array(length));
    }

    /** @param {string} name @param {number} count */
    function coordinate(name, count) {
        return dense
            ? (columns[name] ??= new Uint32Array(length))
            : plain(name, count);
    }

    let index = 0;
    for (const { file, chrom: label, features } of chunks) {
        const count = features.length;
        if (!count) continue;
        if ("parseLine" in file) {
            for (const feature of features) {
                const row = file.parseLine(label, feature);
                for (const key of Object.keys(row))
                    plain(key, 1)[index] = row[key];
                index++;
            }
            continue;
        }

        const endIndex = index + count;
        if (chrom) {
            const code = codes(label);
            if (code) chrom.codes.fill(code, index, endIndex);
        } else {
            plain("chrom", count).fill(label, index, endIndex);
        }

        let starts = coordinate("chromStart", count);
        let ends = coordinate("chromEnd", count);
        const { names, kinds } = file;
        const buffers = names.map((name, i) =>
            dense && kinds[i] === "number"
                ? (columns[name] ??= new Float64Array(length))
                : plain(name, count)
        );
        const numeric = buffers.every(
            (buffer) => buffer instanceof Float64Array
        );

        for (const [name, value] of file.metadata)
            plain(name, count).fill(value, index, endIndex);

        for (const { start, end, rest } of features) {
            // Keep plain arrays out of the hot typed coordinate writes in V8.
            if (dense) {
                starts = writeCoordinate(starts, index, start);
                ends = writeCoordinate(ends, index, end);
            } else {
                starts[index] = start;
                ends[index] = end;
            }

            if (numeric) writeNumbers(rest, buffers, index);
            else writeMixed(rest, buffers, index, kinds);
            index++;
        }
        columns.chromStart = starts;
        columns.chromEnd = ends;
    }

    for (const name of Object.keys(columns)) {
        if (dense || present[name] === length) markDenseColumn(columns[name]);
    }
    return { length, columns: chrom ? { chrom, ...columns } : columns };
}

async function loadBigBedModules() {
    const [bed, { BigBed }, { RemoteFile }] = await Promise.all([
        import("@gmod/bed"),
        import("@gmod/bbi"),
        import("generic-filehandle2"),
    ]);
    return { BigBed, RemoteFile, BED: bed.default };
}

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
/** @typedef {{file:BigBedFile, chrom: string, features: Feature[]}} FeatureChunk */
/** @typedef {import("../urlDescriptor.js").UrlDescriptor["fields"]} DescriptorFields */
/** @typedef {import("./intervalUrlSource.js").CoordinateColumn} CoordinateColumn */

/** @typedef {{regions: import("../../../genome/genome.js").DiscreteChromosomeInterval[]}} WindowRequest */
/** @typedef {{block:import("./singleAxisLazySource.js").WindowBlock}} WindowResult */
/**
 * @typedef {object} ScalarLayout
 * @prop {string} key Includes field order, conversions and descriptor keys.
 * @prop {string[]} names
 * @prop {FieldKind[]} kinds
 *
 * @typedef {(chrom:string, feature:Feature)=>Record<string, unknown>} RowParser
 * @typedef {{layout:ScalarLayout} | {parseLine:RowParser}} Parser
 * @typedef {[string, import("../../../spec/channel.js").Scalar]} MetadataEntry
 * @typedef {Parser & {bbi:import("@gmod/bbi").BigBed, metadata:MetadataEntry[]}} BigBedFile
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
                    metadata: Object.entries(fields ?? {}),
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

            return { block: parseWindow(files, chunks) };
        },
    });
}

/**
 * Keep interval coordinates exact when the reader returns a value outside uint32.
 * @param {CoordinateColumn} column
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
function createParser(parser, fields, fieldCount, hasAutoSql) {
    const tail = parser.autoSql.fields.slice(3);
    const names = tail.map((field) => field.name);
    /** @type {FieldKind[]} */
    const kinds = [];

    for (const [i, { name, type, isNumeric, isArray }] of tail.entries()) {
        // Column 9 can contain RGB triples even when declared as uint.
        const color = i === 5 && isBedItemColor(name);
        if (!isArray && isNumeric) {
            kinds.push(color ? "color" : "number");
        } else if (!isArray && (name === "name" || color || isBedText(type))) {
            kinds.push(name === "strand" ? "strand" : "text");
        } else {
            const attach = createDescriptorFieldAttacher(fields);
            return {
                parseLine(chrom, { start, end, rest }) {
                    const values = [chrom, String(start), String(end)];
                    if (fieldCount > 3 || rest)
                        values.push(...rest.split("\t"));
                    return attach(parseBedRow(parser, values, hasAutoSql));
                },
            };
        }
    }

    // Only compatible, collision-free layouts can share a dense block.
    // The row attacher checks overlapping descriptor values on emitted rows.
    const keys = Object.keys(fields ?? {});
    const all = ["chrom", "chromStart", "chromEnd", ...names, ...keys];
    if (
        new Set(all).size === all.length &&
        !all.some((name) => name in Object.prototype)
    ) {
        const key = JSON.stringify([names, kinds, keys]);
        return { layout: { key, names, kinds } };
    }

    const attach = createDescriptorFieldAttacher(fields);
    return {
        parseLine(chrom, { start, end, rest }) {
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
 * @param {(Float64Array | unknown[])[]} buffers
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
 * Allocate plain arrays on first use so absent fields stay absent. Even in
 * a mixed window, scalar files can write into their part of each array
 * without building a record per feature.
 *
 * @param {FeatureChunk[]} chunks
 * @param {number} length
 */
function parseSparse(chunks, length) {
    /** @type {Record<string, unknown[]>} */
    const columns = Object.create(null);
    /** @type {Record<string, number>} */
    const present = Object.create(null);

    /** @param {string} name @param {number} count */
    function column(name, count) {
        present[name] = (present[name] ?? 0) + count;
        return (columns[name] ??= new Array(length));
    }

    let index = 0;
    for (const { file, chrom, features } of chunks) {
        if (!features.length) continue;
        if ("parseLine" in file) {
            for (const feature of features) {
                const row = file.parseLine(chrom, feature);
                for (const key of Object.keys(row))
                    column(key, 1)[index] = row[key];
                index++;
            }
        } else {
            const { names, kinds } = file.layout;
            const count = features.length;
            const endIndex = index + count;
            column("chrom", count).fill(chrom, index, endIndex);
            const starts = column("chromStart", count);
            const ends = column("chromEnd", count);
            const buffers = names.map((name) => column(name, count));
            for (const [name, value] of file.metadata)
                column(name, count).fill(value, index, endIndex);
            for (const { start, end, rest } of features) {
                starts[index] = start;
                ends[index] = end;
                writeMixed(rest, buffers, index, kinds);
                index++;
            }
        }
    }

    for (const name of Object.keys(columns)) {
        if (present[name] === length) markDenseColumn(columns[name]);
    }
    return { length, columns };
}

/**
 * @param {BigBedFile[]} files
 * @param {FeatureChunk[]} chunks
 * @returns {import("../../columnar/table.js").Block}
 */
function parseWindow(files, chunks) {
    const length = chunks.reduce(
        (sum, { features }) => sum + features.length,
        0
    );
    if (!length) return { length, columns: {} };

    const first = files[0];
    if (
        !("layout" in first) ||
        !files.every(
            (file) => "layout" in file && file.layout.key === first.layout.key
        )
    ) {
        return parseSparse(chunks, length);
    }

    const { names, kinds } = first.layout;
    const { metadata } = first;

    /** @type {ReturnType<typeof createIndexer<string>>} */
    const codes = createIndexer();
    for (const chunk of chunks) codes(chunk.chrom);
    const chrom = allocateDictionaryColumn(length, codes.domain());

    /** @type {CoordinateColumn} */
    let starts = new Uint32Array(length);
    /** @type {CoordinateColumn} */
    let ends = new Uint32Array(length);
    const buffers = kinds.map((kind) =>
        kind === "number" ? new Float64Array(length) : new Array(length)
    );
    const numericBuffers = kinds.every((kind) => kind === "number")
        ? /** @type {Float64Array[]} */ (buffers)
        : undefined;
    const extra = metadata.map(() => new Array(length));

    let index = 0;
    for (const { file, chrom: label, features } of chunks) {
        const endIndex = index + features.length;
        const code = codes(label);
        if (code) chrom.codes.fill(code, index, endIndex);
        for (let j = 0; j < extra.length; j++) {
            extra[j].fill(file.metadata[j][1], index, endIndex);
        }

        for (const { start, end, rest } of features) {
            starts = writeCoordinate(starts, index, start);
            ends = writeCoordinate(ends, index, end);
            if (numericBuffers) writeNumbers(rest, numericBuffers, index);
            else writeMixed(rest, buffers, index, kinds);
            index++;
        }
    }

    /** @type {Record<string, import("../../columnar/table.js").Column>} */
    const columns = { chrom, chromStart: starts, chromEnd: ends };
    for (const [i, name] of names.entries()) columns[name] = buffers[i];
    for (const [i, [name]] of metadata.entries()) columns[name] = extra[i];
    for (const column of Object.values(columns)) markDenseColumn(column);

    return { length, columns };
}

async function loadBigBedModules() {
    const [bed, { BigBed }, { RemoteFile }] = await Promise.all([
        import("@gmod/bed"),
        import("@gmod/bbi"),
        import("generic-filehandle2"),
    ]);
    return { BigBed, RemoteFile, BED: bed.default };
}

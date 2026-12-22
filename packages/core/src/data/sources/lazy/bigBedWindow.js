import { isBedPlaceholder, parseBedRow } from "../../formats/bedFields.js";
import { createDescriptorFieldAttacher } from "../urlDescriptor.js";
import { createWindowReader } from "./windowReader.js";
import { packRows } from "../../columnar/fromRows.js";
import { allocateDictionaryColumn } from "../../columnar/dictionaryColumn.js";
import { markDenseColumn } from "../../columnar/fields.js";

/** @typedef {Pick<import("@gmod/bbi").Feature, "start" | "end" | "rest">} Feature */
/** @typedef {{chrom: string, features: Feature[]}} FeatureChunk */
/** @typedef {import("../urlDescriptor.js").UrlDescriptor["fields"]} DescriptorFields */
/** @typedef {import("./intervalUrlSource.js").CoordinateColumn} CoordinateColumn */

/** @typedef {{regions: import("../../../genome/genome.js").DiscreteChromosomeInterval[], columnar:boolean}} WindowRequest */
/** @typedef {{block:import("./singleAxisLazySource.js").WindowBlock}} WindowResult */
/**
 * @typedef {object} BigBedFile
 * @prop {import("@gmod/bbi").BigBed} bbi
 * @prop {ReturnType<typeof createDescriptorFieldAttacher>} attachFields
 * @prop {(chrom:string, feature:Feature)=>Record<string, unknown>} parseLine
 * @prop {(chunks:FeatureChunk[])=>import("../../columnar/block.js").Block} [parseBlock]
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
                    attachFields: createDescriptorFieldAttacher(fields),
                    ...createParser(parser, fields, fieldCount, !!autoSql),
                },
                header: {},
            };
        },
        async read(
            files,
            { regions, columnar },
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

            if (columnar && files.length === 1 && files[0].parseBlock)
                return { block: files[0].parseBlock(chunks) };

            // Different schemas may contribute sparse columns. Preserve region
            // and descriptor order even when reads finish out of order.
            const rows = [];
            for (const { file, chrom, features } of chunks) {
                for (const feature of features)
                    rows.push(
                        file.attachFields(file.parseLine(chrom, feature))
                    );
            }
            return { block: packRows(rows) };
        },
    });
}

/**
 * @param {import("@gmod/bed").default} parser
 * @param {DescriptorFields} fields
 * @param {number} fieldCount
 * @param {boolean} hasAutoSql
 * @returns {Pick<BigBedFile, "parseLine" | "parseBlock">}
 */
function createParser(parser, fields, fieldCount, hasAutoSql) {
    try {
        return makeFastParser(parser, fields);
    } catch {
        return {
            parseLine(chrom, { start, end, rest }) {
                const values = [chrom, String(start), String(end)];
                if (fieldCount > 3 || rest) values.push(...rest.split("\t"));
                return parseBedRow(parser, values, hasAutoSql);
            },
        };
    }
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
 * A typed array would coerce null to zero. Switch only columns that
 * actually encounter a placeholder to ordinary arrays.
 * @param {(Float64Array | (number | null)[])[]} buffers
 * @param {number} field
 * @param {number} index
 * @param {number | null} value
 */
function writeNumber(buffers, field, index, value) {
    const column = buffers[field];
    if (value === null && column instanceof Float64Array) {
        // Only the prefix has been filled when the first placeholder arrives.
        const promoted = new Array(column.length);
        for (let j = 0; j < index; j++) promoted[j] = column[j];
        buffers[field] = promoted;
    }
    buffers[field][index] = value;
}

/**
 * An optimized parser for Hautaniemi Lab's Methylation project, where
 * we have hundreds of columns having small integers (0-100). This is over 5x
 * faster than @gmod/bed's parser.
 *
 * Techniques used:
 *
 * 1. Avoid generating garbage by parsing integers directly from the string,
 *    i.e., without splitting the line into an array of strings.
 * 2. Use a template object to avoid hidden class changes after each property
 *    assignment. Avoids garbage generation.
 * 3. Generate and compile code that uses constants to access object properties,
 *    avoiding Map lookups during assignment.
 * 4. Input chrom, startPos, and endPos as parameters so that @gmod/bbi's
 *    output doesn't first need to be converted to a string just to be parsed
 *    again.
 *
 * This parser doesn't support arrays, etc. at the moment. This could, however,
 * be extended into a fully-featured parser.
 *
 * @param {import("@gmod/bed").default} bed
 * @param {DescriptorFields} descriptorFields
 * @returns {Pick<BigBedFile, "parseLine" | "parseBlock">}
 */
function makeFastParser(bed, descriptorFields) {
    // Skip the first three fields: chrom, chromStart, chromEnd
    const fields = bed.autoSql.fields.filter((field) => field.type).slice(3);

    // BED column 9 can contain RGB triples even when AutoSQL declares a
    // uint. Both the reader and its column buffer must allow strings here.
    const ninth = fields[5];
    const itemColor =
        ninth?.isNumeric &&
        ["reserved", "itemrgb"].includes(ninth.name.toLowerCase())
            ? ninth
            : undefined;

    let i = 0;
    let currentLine = "";
    let lineLength = 0;

    const delimiter = "\t";
    const delimiterCode = delimiter.charCodeAt(0);
    const dotCode = ".".charCodeAt(0);
    const zero = "0".charCodeAt(0);
    const minusCode = "-".charCodeAt(0);

    function parseString() {
        let end = currentLine.indexOf(delimiter, i);
        if (end < 0) {
            end = lineLength;
        }
        const str = currentLine.substring(i, end);
        i = end + 1;
        return str;
    }

    function parseName() {
        const value = parseString();
        return isBedPlaceholder(value) ? null : value;
    }

    function parseNumber() {
        const value = parseString();
        return isBedPlaceholder(value) ? null : Number(value);
    }

    function parseItemColor() {
        const value = parseString();
        if (isBedPlaceholder(value)) return null;
        return value.includes(",") ? value : Number(value);
    }

    function parseInt() {
        let value = 0;

        let charCode = currentLine.charCodeAt(i);

        // Keep the digit loop allocation-free for ordinary integers.
        if (
            charCode === dotCode ||
            charCode === delimiterCode ||
            i >= lineLength
        ) {
            return parseNumber();
        }

        let sign = 1;

        if (charCode === minusCode) {
            sign = -1;
            i++;
            charCode = currentLine.charCodeAt(i);
        }

        do {
            if (charCode === delimiterCode) {
                i++;
                break;
            }
            value = value * 10 + charCode - zero;
            charCode = currentLine.charCodeAt(++i);
        } while (i < lineLength);

        return value * sign;
    }

    const templateFields = fields.map(
        (field) =>
            `${JSON.stringify(field.name)}: ${
                field.isNumeric ? "0" : "emptyString"
            }`
    );

    /**
     * Make a template object with all fields to avoid the JavaScript VM's
     * hidden class to be changed after each property assignment. Transitions
     * between hidden classes generate plenty of garbage to be collected.
     *
     * Ideally, the parsed values would be assigned directly in this function,
     * but for some reason, it results in abysmally slow performance on Chrome,
     * but not on Firefox, where it would be super fast.
     */
    const makeTemplate = new Function(`
        const emptyString = "";
        return function makeTemplate(chrom, chromStart, chromEnd) {
            return {
                chrom,
                chromStart,
                chromEnd,
                ${templateFields.join(",\n")}
            }
        };`)();

    /*
     * Generate setter code that uses constant field names to access the
     * object's properties. This avoids Map lookups and allows for efficient
     * machine code to be generated by the VM.
     */
    const fieldReads = fields.map((field) => {
        const { type, isNumeric, isArray } = field;
        if (field === itemColor) return "parseItemColor()";
        if (isArray) throw new Error("Array fields require the BED parser.");
        if (["ubyte", "int", "uint"].includes(type)) return "parseInt()";
        if (isNumeric) return "parseNumber()";
        if (field.name === "name") return "parseName()";
        if (["char", "string", "lstring"].includes(type))
            return "parseString()";
        throw new Error("Unsupported type: " + type);
    });

    /*
     * Split the field parsers into chunks to avoid creating so large
     * functions that the JavaScript VM would decline to optimize it.
     * Not sure if this is really necessary, but the added cost is minimal.
     */
    const helpers = {
        parseInt,
        parseString,
        parseItemColor,
        parseName,
        parseNumber,
        writeNumber,
    };

    /** @param {string} parameters @param {string[]} writes */
    function compileWriters(parameters, writes) {
        return chunk(writes, 50).map((statements, i) =>
            Function(
                ...Object.keys(helpers),
                `return function parseFieldChunk${i}(${parameters}) {
                    ${statements.join("\n")}
                }`
            )(...Object.values(helpers))
        );
    }

    const writeRow = compileWriters(
        "row",
        fields.map(
            ({ name }, i) => `row[${JSON.stringify(name)}] = ${fieldReads[i]};`
        )
    );

    /**
     * @param {string} line
     */
    function setLine(line) {
        currentLine = line;
        lineLength = line.length;
        i = 0;
    }

    /**
     * @param {string} chrom
     * @param {Feature} feature
     */
    function parseLine(chrom, { start, end, rest }) {
        setLine(rest);
        const row = makeTemplate(chrom, start, end);
        for (const write of writeRow) write(row);
        return row;
    }

    const metadata = Object.entries(descriptorFields ?? {});
    const names = [
        "chrom",
        "chromStart",
        "chromEnd",
        ...fields.map(({ name }) => name),
        ...metadata.map(([name]) => name),
    ];
    // Keep descriptor collision checks on the row path.
    if (
        new Set(names).size !== names.length ||
        names.some((name) => name in Object.prototype)
    ) {
        return { parseLine };
    }

    const numeric = fields.map(
        (field) => field.isNumeric && field !== itemColor
    );
    // Wide sample matrices often use the same parser for every column.
    // One small loop lets the VM inline it even for hundreds of samples.
    const uniform =
        fields.length > 0 &&
        fields.every((_, i) => numeric[i] && fieldReads[i] === fieldReads[0]);
    const writeColumns = compileWriters(
        "buffers, index",
        uniform
            ? [
                  `for (let j = 0; j < buffers.length; j++) {
                    writeNumber(buffers, j, index, ${fieldReads[0]});
                }`,
              ]
            : fieldReads.map((read, i) =>
                  numeric[i]
                      ? `writeNumber(buffers, ${i}, index, ${read});`
                      : `buffers[${i}][index] = ${read};`
              )
    );

    /** @param {FeatureChunk[]} chunks */
    function parseBlock(chunks) {
        const length = chunks.reduce(
            (sum, { features }) => sum + features.length,
            0
        );
        /** @type {Record<string, import("../../columnar/block.js").Column>} */
        const columns = Object.create(null);
        if (!length) return { length, columns };

        const chrom = allocateDictionaryColumn(
            length,
            chunks.map((chunk) => chunk.chrom)
        );
        /** @type {CoordinateColumn} */
        let starts = new Uint32Array(length);
        /** @type {CoordinateColumn} */
        let ends = new Uint32Array(length);
        const buffers = numeric.map((isNumeric) =>
            isNumeric ? new Float64Array(length) : new Array(length)
        );
        let index = 0;
        for (const [code, { features }] of chunks.entries()) {
            if (code) chrom.codes.fill(code, index, index + features.length);
            for (const { start, end, rest } of features) {
                starts = writeCoordinate(starts, index, start);
                ends = writeCoordinate(ends, index, end);
                setLine(rest);
                for (const write of writeColumns) write(buffers, index);
                index++;
            }
        }

        columns.chrom = chrom;
        columns.chromStart = starts;
        columns.chromEnd = ends;
        for (const [i, { name }] of fields.entries())
            columns[name] = buffers[i];
        for (const [name, value] of metadata)
            columns[name] = new Array(length).fill(value);
        for (const column of Object.values(columns)) markDenseColumn(column);

        return { length, columns };
    }

    return { parseLine, parseBlock };
}

async function loadBigBedModules() {
    const [bed, { BigBed }, { RemoteFile }] = await Promise.all([
        import("@gmod/bed"),
        import("@gmod/bbi"),
        import("generic-filehandle2"),
    ]);
    return { BigBed, RemoteFile, BED: bed.default };
}

/**
 * @param {T[]} arr
 * @param {number} size
 * @template T
 */
function chunk(arr, size) {
    // https://www.30secondsofcode.org/js/s/split-array-into-chunks/
    return Array.from({ length: Math.ceil(arr.length / size) }, (_v, i) =>
        arr.slice(i * size, i * size + size)
    );
}

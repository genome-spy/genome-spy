import { withoutExprRef } from "../../../paramRuntime/paramUtils.js";
import { createDescriptorFieldAttacher } from "../urlDescriptor.js";
import { registerBuiltInLazyDataSource } from "./lazyDataSourceRegistry.js";
import IntervalUrlSource, { writeCoordinate } from "./intervalUrlSource.js";
import { allocateDictionaryColumn } from "../../columnar/dictionaryColumn.js";
import { markDenseColumn } from "../../columnar/fields.js";

/** @typedef {import("./singleAxisLazySource.js").WindowData} WindowData */
/** @typedef {Pick<import("@gmod/bbi").Feature, "start" | "end" | "rest">} Feature */
/** @typedef {{chrom: string, features: Feature[]}} FeatureChunk */
/** @typedef {import("../urlDescriptor.js").UrlDescriptor["fields"]} DescriptorFields */
/** @typedef {import("./intervalUrlSource.js").CoordinateColumn} CoordinateColumn */

/** @extends {IntervalUrlSource<BigBedHandle, WindowData>} */
export default class BigBedSource extends IntervalUrlSource {
    /**
     * @typedef {object} BigBedHandle
     * @prop {(datum: Record<string, any>) => Record<string, any>} attachFields
     * @prop {import("@gmod/bbi").BigBed} bbi
     * @prop {(chrom: string, feature: Feature) => Record<string, any>} parseLine
     * @prop {(chunks: FeatureChunk[]) => import("../../columnar/block.js").Block} [parseBlock]
     * @prop {string} url
     */

    /**
     * @param {import("../../../spec/data.js").BigBedData} params
     * @param {import("../../../view/view.js").default} view
     */
    constructor(params, view) {
        /** @type {import("../../../spec/data.js").BigBedData} */
        const paramsWithDefaults = {
            channel: "x",
            windowSize: 1000000,
            debounce: 200,
            debounceMode: "window",
            ...params,
        };

        const channel = withoutExprRef(paramsWithDefaults.channel);
        super(view, channel);

        this.params = this.activateUrlParams(paramsWithDefaults);

        if (!this.params.url) {
            throw new Error("No URL provided for BigBedSource");
        }

        this.setupUrlLoading({
            loadModules: loadBigBedModules,
            createHandle: (descriptor, { BigBed, RemoteFile, BED }) =>
                this.#createHandle(descriptor, BigBed, RemoteFile, BED),
        });
    }

    get label() {
        return "bigBedSource";
    }

    /** @protected */
    get supportsDictionaryEncoding() {
        return true;
    }

    /**
     * @param {import("../urlDescriptor.js").UrlDescriptor} descriptor
     * @param {typeof import("@gmod/bbi").BigBed} BigBed
     * @param {typeof import("generic-filehandle2").RemoteFile} RemoteFile
     * @param {typeof import("@gmod/bed").default} BED
     * @returns {Promise<BigBedHandle>}
     */
    async #createHandle(descriptor, BigBed, RemoteFile, BED) {
        const bbi = new BigBed({
            filehandle: new RemoteFile(descriptor.url),
        });
        const header = await bbi.getHeader();

        // @ts-ignore TODO: Fix
        const parser = new BED({ autoSql: header.autoSql });
        /** @type {BigBedHandle["parseLine"]} */
        let parseLine;
        /** @type {BigBedHandle["parseBlock"]} */
        let parseBlock;
        try {
            const fastParser = makeFastParser(parser, descriptor.fields);
            parseLine = fastParser.parseLine;
            parseBlock = fastParser.parseBlock;
        } catch {
            parseLine = (chrom, f) =>
                parser.parseLine(`${chrom}\t${f.start}\t${f.end}\t${f.rest}`);
        }

        return {
            attachFields: createDescriptorFieldAttacher(descriptor.fields),
            bbi,
            parseLine,
            parseBlock,
            url: descriptor.url,
        };
    }

    /**
     * @param {WindowData} data
     * @param {number[]} interval
     * @param {BigBedHandle[]} handles
     */
    publishInterval(data, interval, handles) {
        this.publishData(
            data,
            interval,
            this.params.metadataParam === undefined
                ? undefined
                : {
                      rowCount: Array.isArray(data)
                          ? data.reduce((n, rows) => n + rows.length, 0)
                          : data.length,
                      fileCount: handles.length,
                      windowSpan: interval[1] - interval[0],
                  }
        );
    }

    /**
     * @param {number[]} interval linearized domain
     * @param {BigBedHandle[]} handles
     * @param {AbortSignal} signal
     * @param {import("./intervalUrlSource.js").WindowProgress} progress
     * @returns {Promise<{interval: number[], data: WindowData}>}
     */
    async loadWindow(interval, handles, signal, progress) {
        const [handle] = handles;
        if (
            handles.length === 1 &&
            this.acceptColumnBlock &&
            handle.parseBlock
        ) {
            const chunks = await this.discretizeAndLoad(
                interval,
                async (region, signal, progress) => ({
                    chrom: region.chrom,
                    features: await readFeatures(
                        handle,
                        region,
                        signal,
                        progress
                    ),
                }),
                signal,
                progress
            );
            signal.throwIfAborted();
            return { interval, data: handle.parseBlock(chunks) };
        }

        return {
            interval,
            data: await this.discretizeAndLoad(
                interval,
                async (d, signal, progress) =>
                    (
                        await Promise.all(
                            handles.map((handle) =>
                                readFeatures(handle, d, signal, progress).then(
                                    (features) =>
                                        features.map((f) =>
                                            handle.attachFields(
                                                handle.parseLine(d.chrom, f)
                                            )
                                        )
                                )
                            )
                        )
                    ).flat(),
                signal,
                handles.length === 1 ? progress : undefined
            ),
        };
    }
}

/**
 * @param {BigBedHandle} handle
 * @param {import("../../../genome/genome.js").DiscreteChromosomeInterval} region
 * @param {AbortSignal} signal
 * @param {import("./intervalUrlSource.js").WindowProgress} [progress]
 */
async function readFeatures(
    handle,
    { chrom, startPos, endPos },
    signal,
    progress
) {
    const features = await handle.bbi.getFeatures(chrom, startPos, endPos, {
        signal,
        onProgress: progress?.onProgress,
    });
    if (progress) await progress.beginProcessing();
    return features;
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
 * @returns {Pick<BigBedHandle, "parseLine" | "parseBlock">}
 */
function makeFastParser(bed, descriptorFields) {
    // Skip the first three fields: chrom, chromStart, chromEnd
    const fields = bed.autoSql.fields.filter((field) => field.type).slice(3);

    let i = 0;
    let currentLine = "";
    let lineLength = 0;

    const delimiter = "\t";
    const delimiterCode = delimiter.charCodeAt(0);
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

    function parseInt() {
        let value = 0;

        let charCode = currentLine.charCodeAt(i);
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
    const fieldReads = fields.map(({ type, isNumeric }) => {
        if (["ubyte", "int", "uint"].includes(type)) return "parseInt()";
        if (isNumeric) return "Number(parseString())";
        if (["char", "string", "lstring"].includes(type))
            return "parseString()";
        throw new Error("Unsupported type: " + type);
    });

    /*
     * Split the field parsers into chunks to avoid creating so large
     * functions that the JavaScript VM would decline to optimize it.
     * Not sure if this is really necessary, but the added cost is minimal.
     */
    /** @param {string} parameters @param {string[]} writes */
    function compileWriters(parameters, writes) {
        return chunk(writes, 50).map((statements, i) =>
            Function(
                "parseInt",
                "parseString",
                `return function parseFieldChunk${i}(${parameters}) {
                    ${statements.join("\n")}
                }`
            )(parseInt, parseString)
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
    // Keep complex schemas and descriptor collision checks on the row path.
    if (
        fields.some(({ isArray }) => isArray) ||
        new Set(names).size !== names.length ||
        names.some((name) => name in Object.prototype)
    ) {
        return { parseLine };
    }

    const writeColumns = compileWriters(
        "buffers, index",
        fields.map((_, i) => `buffers[${i}][index] = ${fieldReads[i]};`)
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
        const buffers = fields.map(({ isNumeric }) =>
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

/**
 * @param {import("../../../spec/data.js").LazyDataParams} params
 * @returns {params is import("../../../spec/data.js").BigBedData}
 */
function isBigBedSource(params) {
    return params?.type == "bigbed";
}

registerBuiltInLazyDataSource(isBigBedSource, BigBedSource);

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

import { parseFields } from "../../formats/delimitedRead.js";
import { attachDescriptorColumns } from "../descriptorField.js";
import { attachDescriptorFieldsToData } from "../urlDescriptor.js";
import { extendFieldNames } from "../../formats/builtInReader.js";
import { createVcfParser, parseVcfLines } from "../../formats/vcfParser.js";
import {
    extractTabixTsvColumns,
    extractTabixTsvColumnsFromFirstLine,
    parseTabixTsvLines,
} from "./tabixTsv.js";
import { createWindowReader } from "./windowReader.js";

/** @type {readonly (keyof import("../../formats/vcfTypes.js").ParsedVariant)[]} */
export const vcfFieldNames = [
    "CHROM",
    "POS",
    "ID",
    "REF",
    "ALT",
    "QUAL",
    "FILTER",
    "INFO",
    "FORMAT",
    "SAMPLES",
];

/** @typedef {"tabix"|"gff3"|"vcf"} Format */
/** @typedef {import("../urlDescriptor.js").UrlDescriptor & {sourceUrl:string, prefix:string, columns?:string[], parse?:import("../../../spec/data.js").Parse|null}} Descriptor */
/** @typedef {{regions:{chrom:string,startPos:number,endPos:number}[], samples:boolean}} Request */
/** @typedef {import("../../columnar/table.js").Block} Block */
/** @typedef {import("../../dataReadout.js").Datum[]} Rows */
/** @typedef {{rowCount:number,featureLineCount:number} & (import("../sourcePublication.js").FileResult | {block:import("../sourcePublication.js").ResidentBlock})} Result */
/** @typedef {{sampleCount?:number}} Header */

/**
 * @param {Format} type
 * @param {boolean} [usePool]
 * @returns {import("./windowReader.js").WindowReader<Header,Request,Result>}
 */
export function createTabixReader(type, usePool = true) {
    const loadModules = () =>
        Promise.all([import("@gmod/tabix"), import("./bgzfRead.js")]);
    /** @type {ReturnType<typeof loadModules>} */
    let modules;
    return createWindowReader(type, {
        async open(input) {
            const descriptor = /** @type {Descriptor} */ (input);
            const { url, indexUrl, fields, sourceUrl, prefix } = descriptor;
            const [{ TabixIndexedFile }, bgzf] = await (modules ??=
                loadModules());
            const index = new TabixIndexedFile({
                bgzfWorkerPool: usePool
                    ? bgzf.getSharedWorkerPool()
                    : undefined,
                filehandle: new bgzf.RemoteFile(url),
                tbiFilehandle: new bgzf.RemoteFile(indexUrl ?? url + ".tbi"),
            });
            const header = await index.getHeader();
            // The prefix affects lookup only. Keep the original names in records.
            const names = new Map(
                (await index.getReferenceSequenceNames()).map((name) => [
                    prefix + name,
                    name,
                ])
            );
            const parser = await createParser(type, header, index, descriptor);

            /** @type {import("../../../types/flowBatch.js").FileBatch} */
            const batch = { type: "file", url: sourceUrl };
            if (parser.fieldNames)
                batch.fieldNames = extendFieldNames(
                    parser.fieldNames,
                    Object.keys(fields ?? {})
                );
            return {
                file: { index, names, batch, parser, fields },
                header: { sampleCount: parser.sampleCount },
            };
        },
        async read(handles, request, context) {
            let rowCount = 0;
            let featureLineCount = 0;

            /**
             * @param {typeof handles[number]} handle
             * @param {Request["regions"][number]} region
             */
            async function readRegion(
                { index, names, parser, fields },
                { chrom, startPos, endPos }
            ) {
                const name = names.get(chrom);
                if (name === undefined) return;

                /** @type {string[]} */
                const lines = [];
                await index.getLines(name, startPos, endPos, {
                    signal: context.signal,
                    onProgress: context.onProgress,
                    lineCallback: (line) => lines.push(line),
                });
                await context.beginProcessing?.();

                featureLineCount += lines.length;
                if (!lines.length) return;
                const data = parser.parse(lines, request);
                rowCount += data.length;
                if (!Array.isArray(data))
                    return attachDescriptorColumns(data, fields);
                return type === "gff3"
                    ? data
                    : attachDescriptorFieldsToData(data, fields);
            }

            /** @param {typeof handles[number]} handle */
            async function readFile(handle) {
                const file = handle.batch;
                const regions = await Promise.all(
                    request.regions.map((region) => readRegion(handle, region))
                );
                // Keep decoded blocks in genomic order under one file identity.
                // Row parsers still pack their chunks once per file.
                /** @type {import("../sourcePublication.js").SourceFile[]} */
                const batches = [];
                /** @type {Rows[]} */
                const chunks = [];
                for (const data of regions) {
                    if (!data) continue;
                    if (Array.isArray(data)) chunks.push(data);
                    else batches.push({ file, block: data });
                }
                if (!batches.length) batches.push({ file, chunks });
                return batches;
            }

            const files = (await Promise.all(handles.map(readFile))).flat();
            return { files, rowCount, featureLineCount };
        },
    });
}

/**
 * @param {Format} type
 * @param {string} header
 * @param {import("@gmod/tabix").TabixIndexedFile} index
 * @param {Descriptor} descriptor
 * @returns {Promise<{sampleCount?:number,fieldNames?:readonly string[],parse:(lines:string[], request:Request)=>Rows | Block}>}
 */
async function createParser(type, header, index, descriptor) {
    switch (type) {
        case "vcf": {
            const parser = await createVcfParser(header);
            const collision =
                descriptor.fields &&
                Object.hasOwn(descriptor.fields, "SAMPLES");
            return {
                fieldNames: vcfFieldNames,
                sampleCount: parser.samples.length,
                parse: (lines, { samples }) =>
                    samples || collision
                        ? parseVcfLines(lines, parser)
                        : lines.map((line) => parser.parseLine(line).toJSON()),
            };
        }
        case "gff3": {
            const gff = await import("gff-nostream");
            return {
                parse(lines) {
                    const records = [];
                    for (const line of lines) {
                        if (line.startsWith("##FASTA") || line.startsWith(">"))
                            break;
                        if (line && !line.startsWith("#"))
                            records.push({
                                line,
                                hasEscapes: line.includes("%"),
                            });
                    }
                    const groups = gff.parseRecords(records);
                    // Flatten emits feature lines and drops properties on the group array.
                    if (descriptor.fields) {
                        for (const group of groups)
                            attachDescriptorFieldsToData(
                                group,
                                descriptor.fields
                            );
                    }
                    return groups;
                },
            };
        }
        case "tabix": {
            let columns = descriptor.columns ?? extractTabixTsvColumns(header);
            if (!columns?.length) {
                const { maxBlockSize } = await index.getMetadata();
                const bytes = await /** @type {any} */ (index).filehandle.read(
                    maxBlockSize,
                    0
                );
                const { unzip } = await import("./bgzfRead.js");
                columns = extractTabixTsvColumnsFromFirstLine(
                    new TextDecoder().decode(await unzip(bytes))
                );
            }
            if (!columns?.length)
                throw Error(
                    "No columns available for Tabix TSV source. Provide data.lazy.columns or a tabix header line such as #chrom\tstart\tend, or a plain first row such as chrom\tstart\tend."
                );
            const { parse } = descriptor;
            return {
                fieldNames: extendFieldNames(columns, parseFields(parse)),
                parse: (lines) => parseTabixTsvLines(lines, columns, parse),
            };
        }
        default:
            throw Error("Unknown Tabix source type.");
    }
}

import { attachDescriptorFieldsToData } from "../urlDescriptor.js";
import { createVcfParser, parseVcfLines } from "../../formats/vcfParser.js";
import {
    extractTabixTsvColumns,
    extractTabixTsvColumnsFromFirstLine,
    parseTabixTsvLines,
} from "./tabixTsv.js";
import { createWindowReader } from "./windowReader.js";

/** @type {readonly (keyof import("../../formats/vcfTypes.js").ParsedVariant)[]} */
const vcfFieldNames = [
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

export { vcfFieldNames };

/** @typedef {"tabix"|"gff3"|"vcf"} Format */
/** @typedef {import("../urlDescriptor.js").UrlDescriptor & {sourceUrl:string, prefix:string, columns?:string[]}} Descriptor */
/** @typedef {{regions:{chrom:string,startPos:number,endPos:number}[], samples:boolean, parse?:import("../../../spec/data.js").Parse|null}} Request */
/** @typedef {{rowCount:number,featureLineCount:number} & ({files:{file:import("../../../types/flowBatch.js").FileBatch,chunks:import("../../dataReadout.js").Datum[][]}[]} | {block:import("../sourcePublication.js").ResidentBlock})} Result */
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
            return {
                file: { index, names, fields, sourceUrl, parser },
                header: { sampleCount: parser.sampleCount },
            };
        },
        async read(handles, request, { signal, onProgress, beginProcessing }) {
            let rowCount = 0;
            let featureLineCount = 0;
            const files = await Promise.all(
                handles.map(
                    async ({ index, names, fields, sourceUrl, parser }) => {
                        const chunks = await Promise.all(
                            request.regions.map(
                                async ({ chrom, startPos, endPos }) => {
                                    const name = names.get(chrom);
                                    /** @type {string[]} */
                                    const lines = [];
                                    if (name !== undefined) {
                                        await index.getLines(
                                            name,
                                            startPos,
                                            endPos,
                                            {
                                                signal,
                                                onProgress,
                                                lineCallback: (line) =>
                                                    lines.push(line),
                                            }
                                        );
                                        await beginProcessing?.();
                                    }
                                    const rows = parser.parse(lines, request);
                                    // Flatten emits feature lines, discarding properties on the group array.
                                    if (type === "gff3" && fields) {
                                        for (const group of rows)
                                            attachDescriptorFieldsToData(
                                                /** @type {import("gff-nostream").GFF3Feature} */ (
                                                    group
                                                ),
                                                fields
                                            );
                                    } else
                                        attachDescriptorFieldsToData(
                                            rows,
                                            fields
                                        );
                                    rowCount += rows.length;
                                    featureLineCount += lines.length;
                                    return rows;
                                }
                            )
                        );
                        return {
                            file: {
                                type: /** @type {const} */ ("file"),
                                url: sourceUrl,
                                ...(type === "vcf" && {
                                    fieldNames: [
                                        ...vcfFieldNames,
                                        ...Object.keys(fields ?? {}),
                                    ],
                                }),
                            },
                            chunks,
                        };
                    }
                )
            );
            return { files, rowCount, featureLineCount };
        },
    });
}

/**
 * @param {Format} type
 * @param {string} header
 * @param {import("@gmod/tabix").TabixIndexedFile} index
 * @param {Descriptor} descriptor
 * @returns {Promise<{sampleCount?:number,parse:(lines:string[], request:Request)=>import("../../dataReadout.js").Datum[]}>}
 */
async function createParser(type, header, index, descriptor) {
    switch (type) {
        case "vcf": {
            const parser = await createVcfParser(header);
            const collision =
                descriptor.fields &&
                Object.hasOwn(descriptor.fields, "SAMPLES");
            return {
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
                    return gff.parseRecords(records);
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
            return {
                parse: (lines, { parse }) =>
                    parseTabixTsvLines(lines, columns, parse),
            };
        }
        default:
            throw Error("Unknown Tabix source type.");
    }
}

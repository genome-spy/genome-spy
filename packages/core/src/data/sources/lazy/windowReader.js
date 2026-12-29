/** @typedef {import("../urlDescriptor.js").UrlDescriptor} Descriptor */
/** @typedef {(interval:readonly number[])=>import("../../columnar/table.js").Block} WindowSelector */
/** @typedef {{signal:AbortSignal,isCurrent?:()=>boolean} & Partial<import("./intervalUrlSource.js").WindowProgress>} WindowContext */
/** @typedef {"bam" | "bigbed" | "bigwig" | "figwig" | "tabix" | "gff3" | "vcf" | "hic" | "higlass"} ReaderType */

/**
 * Each source owns one session. Opening a file returns its header facts
 * and ID. Later requests carry IDs in descriptor order. Live file objects
 * stay with the reader.
 * @template Header, Request, Result
 * @typedef {object} WindowReader
 * @prop {ReaderType} type
 * @prop {(descriptor:Descriptor) => Promise<Header & {id:number}>} open
 * @prop {(ids:number[], request:Request, context:WindowContext) => Promise<Result>} read
 * @prop {(id:number) => Promise<void>} [close] Dedicated workers release all files on termination.
 */

/**
 * @template File, Header, Request, Result
 * @param {ReaderType} type
 * @param {{
 *     open:(descriptor:Descriptor)=>Promise<{file:File,header:Header}>,
 *     read:(files:File[],request:Request,context:WindowContext)=>Promise<Result>,
 *     close?:(file:File)=>Promise<void>
 * }} reader
 * @returns {WindowReader<Header,Request,Result>}
 */
export function createWindowReader(type, reader) {
    /** @type {Map<number,File>} */
    const files = new Map();
    let nextId = 0;
    return {
        type,
        async open(descriptor) {
            const { file, header } = await reader.open(descriptor);
            const id = nextId++;
            files.set(id, file);
            return { ...header, id };
        },
        read(ids, request, context) {
            return reader.read(
                ids.map((id) => files.get(id)),
                request,
                context
            );
        },
        async close(id) {
            const file = files.get(id);
            files.delete(id);
            await reader.close?.(file);
        },
    };
}

/**
 * Adapt a window reader to IntervalUrlSource's handle cache. Read the
 * source's current reader because worker placement happens after construction.
 * @template Header, Request, Result
 * @param {{windowReader: WindowReader<Header, Request, Result>}} source
 */
export function windowReaderHandles(source) {
    return {
        loadModules: async () => source.windowReader,

        /** @param {Descriptor} descriptor @param {typeof source.windowReader} reader */
        createHandle: (descriptor, reader) => reader.open(descriptor),

        /** @param {{id:number}} handle */
        disposeHandle: ({ id }) => source.windowReader.close?.(id),
    };
}

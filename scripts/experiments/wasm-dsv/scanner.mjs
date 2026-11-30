import {
    getDelimitedColumnParse,
    readDelimitedColumns,
    readDelimitedTokenColumns,
} from "../../../packages/core/src/data/formats/delimitedRead.js";

const pageSize = 65536;
const responseDecoder = new TextDecoder();
// The scanner removes the file BOM. Preserve BOM characters inside fields.
const tokenDecoder = new TextDecoder("utf-8", { ignoreBOM: true });

/**
 * Instantiate an experimental reader explicitly. Each read holds an entire
 * input in private Wasm memory and publishes ordinary, independent columns.
 * @param {BufferSource} binary
 */
export async function createWasmDelimitedReader(binary) {
    const { instance } = await WebAssembly.instantiate(binary);
    const memory = /** @type {WebAssembly.Memory} */ (instance.exports.memory);
    const scan =
        /** @type {(offset: number, length: number, separator: number) => bigint} */ (
            instance.exports.scan
        );
    const start = Number(
        /** @type {WebAssembly.Global} */ (instance.exports.__heap_base).value
    );

    /**
     * @param {Uint8Array} bytes
     * @param {Parameters<typeof readDelimitedColumns>[1]} format
     */
    function tryRead(bytes, format) {
        const parse = getDelimitedColumnParse(format);
        if (format.header || parse === undefined) return undefined;

        const required = start + bytes.length + 1;
        if (required > 0xffffffff) return undefined;
        const pages = Math.ceil(
            (required - memory.buffer.byteLength) / pageSize
        );
        if (pages > 0) {
            try {
                memory.grow(pages);
            } catch (error) {
                if (error instanceof RangeError) return undefined;
                throw error;
            }
        }

        new Uint8Array(memory.buffer, start, bytes.length).set(bytes);
        const layout = scan(
            start,
            bytes.length,
            format.type === "tsv" ? 9 : 44
        );
        if (!layout) return undefined;

        const width = Number(layout >> 32n);
        const byteLength = Number(layout & 0xffffffffn);
        const fields = tokenDecoder
            .decode(new Uint8Array(memory.buffer, start, byteLength))
            .split("\0");
        const length = fields.length / width - 1;

        // Repeated names select the last field in D3's reader.
        const indices = new Map();
        for (let i = 0; i < width; i++) indices.set(fields[i], i);

        const names = Array.from(indices.keys());
        const tokens = Array.from(indices.values(), (index) => {
            const column = new Array(length);
            for (let i = 0; i < length; i++)
                column[i] = fields[(i + 1) * width + index];
            return column;
        });

        return readDelimitedTokenColumns({ names, tokens, length }, parse);
    }

    return {
        tryRead,
        /**
         * @param {Uint8Array} bytes
         * @param {Parameters<typeof readDelimitedColumns>[1]} format
         */
        read(bytes, format) {
            return (
                tryRead(bytes, format) ??
                readDelimitedColumns(responseDecoder.decode(bytes), format)
            );
        },
    };
}

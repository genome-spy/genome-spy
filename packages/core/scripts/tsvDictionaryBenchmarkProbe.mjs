import assert from "node:assert/strict";

export async function installTsvControls(override, phase, arm) {
    const resultKey = 'Symbol.for("genome-spy.tsv-benchmark-result")';

    await override("/data/columnarViewBinding.js", (source) => {
        const anchor = "        this.#refreshDictionaryHints();";
        assert(source.includes(anchor), "Missing TSV hint timing hook.");
        return source.replace(
            anchor,
            arm === "baseline"
                ? "        /* Disable production hint discovery. */"
                : `        {
                    const start = performance.now();
                    this.#refreshDictionaryHints();
                    ${phase('"tsv.hints"')}
                }`
        );
    });

    await override("/data/columnar/dictionaryColumn.js", (source) => {
        const fn = "export function encodeStringColumn(";
        assert(source.includes(fn), "Missing TSV encoding timing hook.");
        return (
            source.replace(fn, "function encodeStringColumnImpl(") +
            `
            export function encodeStringColumn(values, budget) {
                const start = performance.now();
                try { return encodeStringColumnImpl(values, budget); }
                finally { ${phase('"tsv.encode"')} }
            }`
        );
    });

    await override("/data/sources/urlSource.js", (source) => {
        const anchor = "readDelimitedColumns(\n";
        assert(source.includes(anchor), "Missing TSV reader hook.");
        return (
            source.replace(anchor, "readBenchmarkTsv(\n") +
            `
            function readBenchmarkTsv(content, format) {
                const start = performance.now();
                const block = readDelimitedColumns(content, format);
                ${phase('"tsv.parse"')}
                const info = globalThis[${resultKey}] ??= { reads: 0 };
                info.reads++;
                info.pendingBlock = new WeakRef(block);
                return block;
            }`
        );
    });

    await override("/data/sources/sourcePublication.js", (source) => {
        const fn = "export function toSourceUpdate(";
        assert(source.includes(fn), "Missing TSV publication hook.");
        // Match only the parsed fixture block. Give the diagnostic ID priority
        // so it reaches the cardinality limit while the row budget is available.
        return (
            source.replace(fn, "function toSourceUpdateImpl(") +
            `
            export function toSourceUpdate(publication, hints) {
                const info = globalThis[${resultKey}];
                const block = info?.pendingBlock?.deref();
                if (publication.status !== "ready" || !block ||
                    !publication.files.some((file) => file.block === block)) {
                    return toSourceUpdateImpl(publication, hints);
                }
                delete info.pendingBlock;
                const requested = new Map(hints);
                ${arm === "rejected-id" ? 'requested.set("rowId", 4);' : ""}
                const result = toSourceUpdateImpl(publication, requested);
                info.nominated = Object.fromEntries(requested.entries().filter(([, uses]) => uses > 0));
                info.encoded = [];
                info.rejected = [];
                const [{ columns }] = result.table[0].blocks;
                for (const field of Object.keys(info.nominated)) {
                    const fields = columns[field]?.kind === "dictionary" ? info.encoded : info.rejected;
                    fields.push(field);
                }
                return result;
            }`
        );
    });
}

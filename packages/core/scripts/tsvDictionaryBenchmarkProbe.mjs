import assert from "node:assert/strict";

export async function installTsvControls(override, phase, arm) {
    const resultKey = 'Symbol.for("genome-spy.tsv-benchmark-result")';

    await override("/data/columnarViewBinding.js", (source) => {
        const anchor = "        this.#planFields();";
        assert(source.includes(anchor), "Missing field planning hook.");
        return source.replace(
            anchor,
            arm === "baseline"
                ? "        this.#graph.planFields();"
                : `        {
                    const start = performance.now();
                    this.#planFields();
                    ${phase('"tsv.planning"')}
                }`
        );
    });

    await override("/data/columnar/dictionaryColumn.js", (source) => {
        const fn = "export function encodeCategoryColumn(";
        assert(source.includes(fn), "Missing TSV encoding timing hook.");
        return (
            source.replace(fn, "function encodeCategoryColumnImpl(") +
            `
            export function encodeCategoryColumn(values, budget) {
                const start = performance.now();
                try { return encodeCategoryColumnImpl(values, budget); }
                finally { ${phase('"tsv.encode"')} }
            }`
        );
    });

    await override("/data/sources/urlFiles.js", (source) => {
        const anchor = "readDelimitedColumns(content,";
        assert(source.includes(anchor), "Missing TSV reader hook.");
        return (
            source.replace(anchor, "readBenchmarkTsv(content,") +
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
                const requested = ${arm === "rejected-id" ? 'new Map([["rowId", true], ...hints])' : "hints ?? new Map()"};
                const result = toSourceUpdateImpl(publication, requested);
                info.nominated = [];
                info.encoded = [];
                info.rejected = [];
                const [{ columns }] = result.table[0].blocks;
                for (const [field, encode] of requested) {
                    if (!encode) continue;
                    info.nominated.push(field);
                    const fields = columns[field]?.kind === "dictionary" ? info.encoded : info.rejected;
                    fields.push(field);
                }
                return result;
            }`
        );
    });
}

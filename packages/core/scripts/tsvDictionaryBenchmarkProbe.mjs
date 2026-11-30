import assert from "node:assert/strict";

/** @typedef {import("../src/view/view.js").default} View */
/** @typedef {import("../src/data/sources/dataSource.js").default} DataSource */

/**
 * Trace only the field origins needed by the experiment. Functions are
 * serialized into the browser modules the benchmark intercepts.
 * @param {readonly View[]} views
 * @param {(view: View) => DataSource | undefined} unloadedSource
 * @param {typeof import("../src/data/columnar/fields.js").fieldPath} fieldPath
 */
export function nominateDictionaryInputs(views, unloadedSource, fieldPath) {
    const sources = new Map();

    for (const view of views) {
        const hints = [];
        for (const [channel, definition] of Object.entries(
            view.getEncoding()
        )) {
            if (
                definition &&
                "field" in definition &&
                (definition.type === "nominal" ||
                    definition.type === "ordinal") &&
                !definition.domainInert &&
                definition.scale !== null &&
                definition.scale?.domain === undefined &&
                view.getScaleResolution(channel)
            ) {
                hints.push([definition.field, "scale"]);
            }
        }

        for (let current = view; current; current = current.dataParent) {
            for (const transform of (
                current.spec.transform ?? []
            ).toReversed()) {
                if (transform.type === "filter") continue;
                if (transform.type === "project") {
                    const paths = transform.fields.map(fieldPath);
                    const names =
                        transform.as ??
                        paths.map((path, i) =>
                            path.length === 1 ? path[0] : transform.fields[i]
                        );
                    for (let i = hints.length - 1; i >= 0; i--) {
                        const path = fieldPath(hints[i][0]);
                        const index =
                            path.length === 1 ? names.lastIndexOf(path[0]) : -1;
                        if (index < 0 || paths[index].length !== 1)
                            hints.splice(i, 1);
                        else hints[i][0] = transform.fields[index];
                    }
                } else {
                    hints.length = 0;
                    if (
                        transform.type === "aggregate" &&
                        transform.groupby?.length === 1 &&
                        (!transform.fields ||
                            transform.ops.every((op) => op === "count"))
                    ) {
                        hints.push([transform.groupby[0], "count"]);
                    }
                }
            }

            if (current.spec.data) {
                const source = unloadedSource(current);
                if (source && hints.length) {
                    let fields = sources.get(source);
                    if (!fields) sources.set(source, (fields = new Map()));
                    for (const [field, reason] of hints) {
                        const path = fieldPath(field);
                        if (path.length !== 1) continue;
                        let reasons = fields.get(path[0]);
                        if (!reasons)
                            fields.set(path[0], (reasons = new Set()));
                        reasons.add(reason);
                    }
                }
                break;
            }
        }
    }

    return sources;
}

/**
 * The prototype uses byte codes and leaves small, mixed, and mostly unique
 * columns ordinary. Bound interned strings before allocating full-length codes.
 * @param {ArrayLike<unknown>} values
 * @param {typeof import("../src/data/columnar/dictionaryColumn.js").dictionaryColumn} makeColumn
 */
export function encodeTsvDictionary(values, makeColumn) {
    const maxLevels = Math.min(256, Math.floor(values.length / 8));
    if (maxLevels === 0) return;

    const slots = new Map();
    const dictionary = [];
    const prefixLength = Math.min(512, values.length);
    let codes = new Uint8Array(prefixLength);
    let textUnits = 0;

    for (let i = 0; i < values.length; i++) {
        const value = values[i];
        if (typeof value !== "string") return;

        let code = slots.get(value);
        if (code === undefined) {
            if (
                dictionary.length === maxLevels ||
                textUnits + value.length + 1 > values.length
            ) {
                return;
            }
            code = dictionary.length;
            textUnits += value.length + 1;
            dictionary.push(value);
            slots.set(value, code);
        }

        if (i === prefixLength) {
            const full = new Uint8Array(values.length);
            full.set(codes);
            codes = full;
        }
        codes[i] = code;
    }

    return makeColumn(codes, dictionary);
}

export async function installTsvControls(override, phase, arm) {
    const hintsKey = 'Symbol.for("genome-spy.tsv-benchmark-hints")';
    const resultKey = 'Symbol.for("genome-spy.tsv-benchmark-result")';
    if (arm !== "baseline") {
        await override(
            "/data/columnarViewBinding.js",
            (source) =>
                source.replace(
                    "    initializeBoundViews(bound);",
                    `    initializeBoundViews(bound);
                {
                    const start = performance.now();
                    const sourceHints = globalThis[${hintsKey}] ??= new WeakMap();
                    const hints = nominateDictionaryInputs(
                        bound.filter(view => view instanceof UnitView),
                        (view) => {
                            const owner = this.#views.get(view);
                            const binding = owner && Array.from(owner.sources).find(
                                ({ source }) => source === owner.dataSource
                            );
                            if (binding?.source instanceof UrlSource && !binding.initialLoad)
                                return binding.source;
                        },
                        benchmarkFieldPath
                    );
                    for (const [source, fields] of hints) {
                        ${arm === "rejected-id" ? 'fields.set("rowId", new Set([...(fields.get("rowId") ?? []), "diagnostic"]));' : ""}
                        for (const [field, prior] of sourceHints.get(source) ?? []) {
                            fields.set(field, new Set([...prior, ...(fields.get(field) ?? [])]));
                        }
                        sourceHints.set(source, fields);
                    }
                    ${phase('"tsv.hints"')}
                }`
                ) +
                `
            import { fieldPath as benchmarkFieldPath } from "/data/columnar/fields.js";
            ${nominateDictionaryInputs.toString()}`
        );
    }
    await override("/data/sources/urlSource.js", (source) => {
        const anchor = "readDelimitedColumns(\n";
        assert(source.includes(anchor), "Missing TSV read hook.");
        return (
            source.replace(anchor, "readBenchmarkTsv(tsvHints,\n").replace(
                "async load() {",
                `async load() {
                const tsvHints = globalThis[${hintsKey}]?.get(this);`
            ) +
            `
            import { dictionaryColumn as benchmarkDictionaryColumn } from "/data/columnar/dictionaryColumn.js";
            ${encodeTsvDictionary.toString()}
            function readBenchmarkTsv(hints, content, format) {
                const start = performance.now();
                const block = readDelimitedColumns(content, format);
                ${phase('"tsv.parse"')}
                const info = {
                    reads: (globalThis[${resultKey}]?.reads ?? 0) + 1,
                    nominated: Object.fromEntries(Array.from(hints ?? [], ([field, reasons]) => [field, [...reasons].sort()])),
                    encoded: [],
                    rejected: [],
                };
                let columns = block.columns;
                if (hints) {
                    const start = performance.now();
                    for (const [field] of hints) {
                        const values = block.columns[field];
                        const encoded = values && encodeTsvDictionary(values, benchmarkDictionaryColumn);
                        if (encoded) {
                            if (columns === block.columns) columns = { ...columns };
                            columns[field] = encoded;
                            info.encoded.push(field);
                        } else {
                            info.rejected.push(field);
                        }
                    }
                    ${phase('"tsv.encode"')}
                }
                globalThis[${resultKey}] = info;
                return columns === block.columns ? block : { ...block, columns };
            }`
        );
    });
}

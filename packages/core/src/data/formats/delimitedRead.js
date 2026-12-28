import projectHeader from "./projectHeader.js";
import { dsvFormat } from "d3-dsv";
import { timeFormatDefaultLocale } from "vega-format";
import { toBoolean, toDate, toNumber, toString } from "vega-util";
import { markDenseColumn } from "../columnar/fields.js";

/** @typedef {import("../../spec/data.js").Parse} Parse */
/** @typedef {{type?: string, delimiter?:string, parse?: Parse | "auto" | null, columns?: string[]}} DelimitedFormat */
/** @typedef {import("../columnar/table.js").Block} Block */

const INT32_MIN = -(2 ** 31);
const INT32_MAX = 2 ** 31 - 1;
const UINT32_MAX = 2 ** 32 - 1;

/** Only conversions can add fields that were absent in the input.
 * @param {Parse | null | undefined} parse
 * @returns {string[]}
 */
export function parseFields(parse) {
    return parse
        ? Object.getOwnPropertyNames(parse).filter(
              (name) => parse[name] !== null
          )
        : [];
}

/** @param {string} text
 * @param {DelimitedFormat} format
 * @param {import("../columnar/operator.js").HeaderProjection} [projection]
 * @param {import("../../types/flowBatch.js").FileBatch} [file]
 * @returns {Block}
 */
export function readDelimitedColumns(text, format, projection, file) {
    const { type, parse } = format;
    const delimiter =
        type === "tsv" ? "\t" : type === "dsv" ? format.delimiter : ",";
    const declared = format.columns;
    /** @type {string[]} */
    let names = [];
    /** @type {number[]} */
    let indices = [];
    /** @type {string[][]} */
    let tokens = [];
    let length = 0;

    /** @param {string[]} header */
    function init(header) {
        const fields = new Map(header.map((name, index) => [name, index]));
        if (projection && (!parse || parse === "auto"))
            projectDelimitedHeader(fields, projection, file);
        fields.delete("__proto__");
        names = Array.from(fields.keys());
        indices = Array.from(fields.values());
        tokens = names.map(/** @returns {string[]} */ () => []);
    }

    if (declared) init(declared);
    dsvFormat(delimiter).parseRows(
        text,
        /** @returns {null} */ (row, index) => {
            if (index === 0 && !declared) {
                // D3 uses the last cell for a repeated header name.
                init(row);
            } else {
                for (let i = 0; i < tokens.length; i++) {
                    tokens[i].push(row[indices[i]] ?? "");
                }
                length++;
            }
            return null;
        }
    );

    // Explicit parsing can add a field even when the file omits it.
    const directives = parse === "auto" ? null : parse;
    for (const name of parseFields(directives)) {
        if (!names.includes(name)) {
            names.push(name);
            tokens.push(new Array(length).fill(undefined));
        }
    }
    if (!length) {
        if (file && indices.length) file.fieldNames ??= names;
        return { length, columns: {} };
    }
    /** @type {Record<string, import("../columnar/table.js").Column>} */
    const columns = Object.create(null);
    for (const [i, name] of names.entries()) {
        let kind;
        if (parse === "auto") {
            if (!name) kind = "string";
        } else {
            kind =
                directives && Object.hasOwn(directives, name)
                    ? directives[name]
                    : null;
        }
        const column = convertValues(tokens[i], name, kind, i < indices.length);
        markDenseColumn(column);
        columns[name] = column;
    }
    return { length, columns };
}

/**
 * Keep the full schema for special headers and diagnostics.
 * @param {Map<string, number>} fields
 * @param {import("../columnar/operator.js").HeaderProjection} projection
 * @param {import("../../types/flowBatch.js").FileBatch} [file]
 */
function projectDelimitedHeader(fields, projection, file) {
    if (fields.has("__proto__") || fields.has("")) return;
    if (file) file.fieldNames = Array.from(fields.keys());
    projectHeader(fields, projection);
}

// Based on vega-loader 5.1.3, src/type.js and src/read.js (BSD-3-Clause).
// https://registry.npmjs.org/vega-loader/-/vega-loader-5.1.3.tgz
// Integer and number share a converter. Only storage needs to distinguish them.
/** @param {any[]} values */
export function inferType(values) {
    if (!values.length) return "unknown";
    const missing = (/** @type {unknown} */ value) =>
        value == null || Number.isNaN(value);
    if (
        values.every(
            (v) =>
                missing(v) ||
                v === "true" ||
                v === "false" ||
                typeof v === "boolean"
        )
    )
        return "boolean";
    if (
        values.every(
            (v) => missing(v) || (!(v instanceof Date) && !Number.isNaN(+v))
        )
    )
        return "number";
    return values.every((v) => missing(v) || !Number.isNaN(Date.parse(v)))
        ? "date"
        : "string";
}

/**
 * Undefined requests inference. Parse numeric tokens once when possible.
 * @param {any[]} values
 * @param {string} field
 * @param {string|null|undefined} kind
 * @param {boolean} [tokens]
 */
export function convertValues(values, field, kind, tokens = false) {
    if (
        tokens &&
        (kind === "number" ||
            kind === "integer" ||
            (kind === undefined && !Number.isNaN(+values[0])))
    ) {
        const numbers = readNumbers(values, kind === undefined);
        if (numbers) return numbers;
    }
    if (kind === undefined) kind = inferType(values);
    if (kind === null || kind === "unknown") return values;
    const pattern = /^(utc|date):(['"]?)(.+)\2$/.exec(kind);
    if (pattern) {
        const locale = timeFormatDefaultLocale();
        return values.map(
            (pattern[1] === "utc" ? locale.utcParse : locale.timeParse)(
                pattern[3]
            )
        );
    }
    const parsers = {
        boolean: toBoolean,
        number: toNumber,
        integer: toNumber,
        string: toString,
        date: toDate,
    };
    if (!Object.hasOwn(parsers, kind))
        throw new Error(`Illegal format pattern: ${field}:${kind}`);
    const convert = parsers[/** @type {keyof typeof parsers} */ (kind)];
    return values.map((value) => convert(value));
}

/**
 * Parse each token once per numeric column. Vega uses the same converter for
 * integer and number, so the storage width depends on the converted values.
 * @param {string[]} tokens
 * @param {boolean} infer
 */
function readNumbers(tokens, infer) {
    const nullable = tokens.includes("");
    const values = nullable
        ? new Array(tokens.length)
        : new Float64Array(tokens.length);
    let integer = !nullable;
    let min = 0;
    let max = 0;

    for (let i = 0; i < tokens.length; i++) {
        const value = toNumber(tokens[i]);
        if (infer && Number.isNaN(value)) return undefined;
        values[i] = value;
        if (integer) {
            integer = Number.isInteger(value) && !Object.is(value, -0);
            if (integer) {
                if (value < min) min = value;
                if (value > max) max = value;
            }
        }
    }

    if (integer && min >= INT32_MIN && max <= INT32_MAX) {
        return new Int32Array(values);
    }
    if (integer && min >= 0 && max <= UINT32_MAX) {
        return new Uint32Array(values);
    }
    return values;
}

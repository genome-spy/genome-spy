import { formats } from "vega-loader";

const autoParseFormats = new Set(["csv", "tsv", "dsv"]);
const compressionExtensions = new Set(["gz", "bgz", "bgzf"]);
const gzipMimeTypes = new Set(["application/gzip", "application/x-gzip"]);

/**
 * Validates data source params, infers format if not specified explicitly,
 * returns a complete DataSource params object.
 *
 * @param {import("../../spec/data.js").DataSource} params
 *      DataSource parameters
 * @param {string | string[]} [urls]
 */
export function getFormat(params, urls = []) {
    if (!isInlineData(params) && !isUrlData(params)) {
        return;
    }
    const format = { ...params.format };

    format.type ??= isUrlData(params) && extractTypeFromUrl(urls);
    if (format.parse === undefined && isAutoParseFormat(format.type)) {
        // @ts-ignore TODO: Fix typing
        format.parse = "auto";
    }

    if (!format.type) {
        throw new Error(
            "Format for the data source was not defined and it could not be inferred: " +
                JSON.stringify(params)
        );
    }

    return format;
}

/**
 * Vega's DSV readers support synthetic header rows via `format.header`.
 * GenomeSpy exposes the user-facing option as `format.columns`.
 *
 * @template {import("../../spec/data.js").DataFormat} Format
 * @param {Format} format
 * @returns {Format & {header?: string[]}}
 */
export function toVegaLoaderFormat(format) {
    /** @type {Format & {header?: string[]}} */
    const readFormat = { ...format };
    if (
        (isCsvDataFormat(readFormat) || isDsvDataFormat(readFormat)) &&
        readFormat.columns &&
        !("header" in readFormat)
    ) {
        readFormat.header = readFormat.columns;
    }
    return readFormat;
}

/**
 * @param {string} type
 * @returns {string}
 */
export function responseType(type) {
    return formats(type)?.responseType ?? "text";
}

/**
 * @param {string | string[]} url
 */
export function extractTypeFromUrl(url) {
    if (Array.isArray(url)) {
        url = url[0];
    }

    if (url) {
        const path = stripUrlQueryAndHash(url).split("/").pop()?.toLowerCase();

        if (!path) {
            return;
        }

        const extensions = path.split(".");
        while (
            extensions.length > 1 &&
            compressionExtensions.has(extensions.at(-1))
        ) {
            extensions.pop();
        }

        const extension = extensions.at(-1);
        if (extension && formats(extension)) {
            return extension;
        }
    }
}

/**
 * @param {string} url
 */
export function hasGzipExtension(url) {
    const path = stripUrlQueryAndHash(url).split("/").pop()?.toLowerCase();

    if (!path) {
        return false;
    }

    const extension = path.split(".").at(-1);
    return !!extension && compressionExtensions.has(extension);
}

/** @param {string | null} contentType */
export function isGzipMimeType(contentType) {
    return (
        !!contentType &&
        gzipMimeTypes.has(contentType.split(";")[0].trim().toLowerCase())
    );
}

/**
 * @param {string} url
 */
function stripUrlQueryAndHash(url) {
    return url.replace(/[?#].*$/, "");
}

export const makeWrapper = (/** @type {any} */ d) =>
    typeof d != "object" ? scalarWrapper : nopWrapper;

const scalarWrapper = (
    /** @type {import("../../spec/channel.js").Scalar} */ x
) => ({ data: x });

const nopWrapper = (/** @type {import("../dataReadout.js").Datum} */ x) => x;

/**
 * @param {import("../../spec/data.js").DataFormat} dataFormat
 * @return {dataFormat is import("../../spec/data.js").CsvDataFormat}
 */
export function isCsvDataFormat(dataFormat) {
    return dataFormat.type == "csv" || dataFormat.type == "tsv";
}

/**
 * @param {import("../../spec/data.js").DataFormat} dataFormat
 * @return {dataFormat is import("../../spec/data.js").DsvDataFormat}
 */
export function isDsvDataFormat(dataFormat) {
    return dataFormat.type == "dsv";
}

/**
 * @param {Partial<import("../../spec/data.js").Data>} data
 * @returns {data is import("../../spec/data.js").InlineData}
 */
export function isInlineData(data) {
    return "values" in data;
}

/**
 * @param {Partial<import("../../spec/data.js").Data>} data
 * @returns {data is import("../../spec/data.js").UrlData}
 */
export function isUrlData(data) {
    return "url" in data;
}

/**
 * @param {string | undefined} type
 */
export function isAutoParseFormat(type) {
    return autoParseFormats.has(type);
}

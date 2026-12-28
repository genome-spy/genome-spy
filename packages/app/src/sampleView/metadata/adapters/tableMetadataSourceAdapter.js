import { readFileRows } from "@genome-spy/core/data/formats/builtInReader.js";
import {
    getFormat,
    inlineRows,
    responseType,
} from "@genome-spy/core/data/sources/dataUtils.js";
import { loadResponse } from "@genome-spy/core/data/sources/urlFiles.js";
import { concatUrl } from "@genome-spy/core/utils/url.js";
import { validateMetadata } from "../metadataValidation.js";
import { wrangleMetadata } from "../metadataUtils.js";
import { resolveMetadataSourceAttributes } from "../metadataSourceAttributes.js";
import { collectExampleValues } from "../exampleValues.js";

/**
 * @typedef {import("@genome-spy/app/spec/sampleView.js").MetadataSourceDef} MetadataSourceDef
 */

export default class TableMetadataSourceAdapter {
    /** @type {MetadataSourceDef} */
    #source;

    /** @type {string} */
    #sampleIdField;

    /** @type {string | undefined} */
    #baseUrl;

    /** @type {Promise<Record<string, any>[]> | undefined} */
    #rowsPromise;

    /** @type {Set<string>} */
    #excludedColumns;

    /**
     * @param {MetadataSourceDef} source
     * @param {{ baseUrl?: string; sampleIdField?: string; excludedColumns?: string[] }} [options]
     */
    constructor(source, options = {}) {
        this.#source = source;
        this.#sampleIdField =
            options.sampleIdField ??
            (source.backend.backend === "data"
                ? (source.backend.sampleIdField ?? "sample")
                : "sample");
        this.#baseUrl = options.baseUrl;
        this.#excludedColumns = new Set([
            this.#sampleIdField,
            ...(options.excludedColumns ?? []),
            ...(source.excludeColumns ?? []),
        ]);
    }

    /**
     * @param {AbortSignal} [signal]
     * @returns {Promise<{ id: string }[]>}
     */
    async listColumns(signal) {
        const rows = await this.#loadRows(signal);
        const sampleIdField = this.#sampleIdField;

        /** @type {Set<string>} */
        const columns = new Set();
        for (const row of rows) {
            for (const key of Object.keys(row)) {
                if (key === sampleIdField) {
                    continue;
                }
                if (this.#isExcludedColumn(key)) {
                    continue;
                }
                columns.add(key);
            }
        }

        return Array.from(columns).map((id) => ({ id }));
    }

    /**
     * @param {AbortSignal} [signal]
     * @returns {Promise<string[]>}
     */
    async listSampleIds(signal) {
        const rows = await this.#loadRows(signal);
        return rows.map((row) => String(row[this.#sampleIdField] ?? ""));
    }

    /**
     * @param {{ displayNameField?: string }} [options]
     * @param {AbortSignal} [signal]
     * @returns {Promise<{ id: string; displayName: string }[]>}
     */
    async listSamples(options = {}, signal) {
        const rows = await this.#loadRows(signal);
        const sampleIdField = this.#sampleIdField;
        return rows.map((row) => {
            const id = String(row[sampleIdField] ?? "");
            const label = options.displayNameField
                ? row[options.displayNameField]
                : undefined;

            return {
                id,
                displayName:
                    label === undefined || label === null ? id : String(label),
            };
        });
    }

    /**
     * @param {number} maxExamples
     * @param {AbortSignal} [signal]
     * @returns {Promise<{ name: string; primary?: boolean; examples: string[] }[]>}
     */
    async listIdentifierExamples(maxExamples, signal) {
        const columns = await this.listColumns(signal);
        return [
            {
                name: "column",
                primary: true,
                examples: collectExampleValues(
                    columns.map((column) => column.id),
                    maxExamples
                ),
            },
        ];
    }

    /**
     * @param {string[]} queries
     * @param {AbortSignal} [signal]
     * @returns {Promise<{ columnIds: string[]; missing: string[] }>}
     */
    async resolveColumns(queries, signal) {
        const columns = await this.listColumns(signal);
        const available = new Set(columns.map((column) => column.id));

        /** @type {string[]} */
        const columnIds = [];
        /** @type {Set<string>} */
        const missing = new Set();

        for (const query of queries) {
            if (available.has(query)) {
                if (!columnIds.includes(query)) {
                    columnIds.push(query);
                }
            } else {
                missing.add(query);
            }
        }

        return { columnIds, missing: Array.from(missing) };
    }

    /**
     * @param {{
     *   columnIds: string[];
     *   sampleIds: string[];
     *   groupPath?: string;
     *   replace?: boolean;
     * }} request
     * @param {AbortSignal} [signal]
     * @returns {Promise<import("../../state/payloadTypes.js").SetMetadata>}
     */
    async fetchColumns(request, signal) {
        const rows = await this.#loadRows(signal);
        const sampleIdField = this.#sampleIdField;
        const sampleIdSet = new Set(request.sampleIds);

        for (const columnId of request.columnIds) {
            if (this.#isExcludedColumn(columnId)) {
                throw new Error(
                    'Column "' +
                        columnId +
                        '" is excluded by metadata source configuration.'
                );
            }
        }

        /** @type {Record<string, any>[]} */
        const selectedRows = [];
        for (const row of rows) {
            const sampleId = String(row[sampleIdField] ?? "");
            if (!sampleIdSet.has(sampleId)) {
                continue;
            }

            /** @type {Record<string, any>} */
            const selected = { sample: sampleId };
            for (const columnId of request.columnIds) {
                selected[columnId] = row[columnId];
            }

            selectedRows.push(selected);
        }

        if (selectedRows.length === 0) {
            throw new Error(
                "Metadata source rows do not match any sample ids in the current view."
            );
        }

        const validation = validateMetadata(request.sampleIds, selectedRows);
        if ("error" in validation) {
            const firstError = validation.error[0];
            throw new Error(
                "Invalid metadata source payload: " + String(firstError.message)
            );
        }

        if (validation.statistics.samplesInBoth.size === 0) {
            throw new Error(
                "Metadata source rows do not match any sample ids in the current view."
            );
        }

        const attributeDefs = resolveMetadataSourceAttributes(
            this.#source,
            request.columnIds
        );

        const groupPath = request.groupPath ?? this.#source.groupPath;
        const setMetadata = wrangleMetadata(
            selectedRows,
            attributeDefs,
            this.#source.attributeGroupSeparator,
            groupPath
        );

        if (request.replace !== undefined) {
            setMetadata.replace = request.replace;
        }

        return setMetadata;
    }

    /**
     * @param {AbortSignal} [signal]
     * @returns {Promise<Record<string, any>[]>}
     */
    async #loadRows(signal) {
        if (!this.#rowsPromise) {
            this.#rowsPromise = this.loadRows(signal).catch((error) => {
                this.#rowsPromise = undefined;
                throw error;
            });
        }
        return this.#rowsPromise;
    }

    /**
     * @param {AbortSignal} [signal]
     * @returns {Promise<Record<string, any>[]>}
     * @protected
     */
    async loadRows(signal) {
        const backend = this.#source.backend;
        if (backend.backend !== "data") {
            throw new Error("Table metadata loading requires a data backend.");
        }
        const data = backend.data;

        if ("values" in data) {
            return typeof data.values === "string"
                ? readFileRows(data.values, getFormat(data))
                : inlineRows(data.values);
        }
        if (!("url" in data)) {
            throw new Error(
                "Metadata source data backend supports only UrlData and InlineData."
            );
        }
        if (typeof data.url !== "string") {
            throw new Error(
                "Metadata source UrlData currently supports only string URLs."
            );
        }

        const url = concatUrl(this.#baseUrl, data.url);
        const format = getFormat(data, url);
        try {
            const content = await loadResponse(
                url,
                responseType(format.type),
                signal
            );
            return readFileRows(content, format);
        } catch (error) {
            if (error.errorPhase !== "request") throw error;
            // Keep the metadata diagnostic free of signed URLs.
            throw new Error(
                "Could not load metadata source: " + error.cause.message,
                { cause: error }
            );
        }
    }

    /**
     * @param {string} columnId
     * @returns {boolean}
     */
    #isExcludedColumn(columnId) {
        return this.#excludedColumns.has(columnId);
    }
}

import { readDelimitedColumns } from "../formats/delimitedRead.js";
import { isDelimitedFormat, readFileRows } from "../formats/builtInReader.js";
import { getFormat, inlineRows } from "./dataUtils.js";
import DataSource from "./dataSource.js";

export { isInlineData } from "./dataUtils.js";

export default class InlineSource extends DataSource {
    /**
     * @param {import("../../spec/data.js").InlineData} params
     * @param {import("../../view/view.js").default} view
     */
    constructor(params, view) {
        super(view);

        this.params = params;

        if (typeof params.values == "string" && !params?.format?.type) {
            throw new Error(
                "Data format type (csv, dsv, ...) must be specified if a string is provided!"
            );
        }
    }

    get label() {
        return "inlineSource";
    }

    /** @protected */
    get supportsDictionaryEncoding() {
        return true;
    }

    /**
     * Returns true if the data source emits a single dummy datum.
     * The behavior is unspecified if `updateDynamicData` is used.
     */
    isTrivial() {
        const values = this.params.values;
        /** @type {any} */
        const value = Array.isArray(values) ? values[0] : values;
        return !!(
            value &&
            Object.keys(value).length == 0 &&
            value.constructor === Object
        );
    }

    /**
     * Programmatically updates the inline-provided data with new data.
     *
     * @param {import("../dataReadout.js").Datum[]} data
     */
    updateDynamicData(data) {
        this.#loadValuesSynchronously(data);
    }

    loadSynchronously() {
        this.#loadValuesSynchronously(this.params.values);
    }

    /**
     *
     * @param {import("../../spec/data.js").InlineDataset} values
     */
    #loadValuesSynchronously(values) {
        const batch = this.#readValues(values);
        this.reset();
        this.complete(this.stageResult({ files: [batch] }));
    }

    /**
     * @param {import("../../spec/data.js").InlineDataset} values
     * @returns {import("./sourcePublication.js").SourceFile}
     */
    #readValues(values) {
        const file = { type: /** @type {const} */ ("file") };
        if (typeof values !== "string")
            return { file, chunks: [inlineRows(values)] };

        const format = getFormat(this.params);
        if (isDelimitedFormat(format.type)) {
            return {
                file,
                block: readDelimitedColumns(values, format, undefined, file),
            };
        }
        return { file, chunks: [readFileRows(values, format, file)] };
    }

    async load() {
        this.loadSynchronously();
    }
}

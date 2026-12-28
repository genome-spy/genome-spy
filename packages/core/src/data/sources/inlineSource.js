import { readDelimitedColumns } from "../formats/delimitedRead.js";
import { isDelimitedFormat, readFileRows } from "../formats/builtInReader.js";
import { getFormat, makeWrapper } from "./dataUtils.js";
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
        /** @type {import("../../types/flowBatch.js").FileBatch} */
        const file = { type: "file" };
        let data = [];

        /** @type {(x: any) => import("../dataReadout.js").Datum} */
        let wrap = (x) => x;

        if (Array.isArray(values)) {
            if (values.length > 0) {
                data = values;
                // TODO: Should check the whole array and abort if types are heterogeneous
                wrap = makeWrapper(values[0]);
            }
        } else if (typeof values == "object") {
            data = [values];
        } else if (typeof values == "string") {
            const format = getFormat(this.params);
            if (isDelimitedFormat(format.type)) {
                const block = readDelimitedColumns(
                    values,
                    format,
                    undefined,
                    file
                );
                this.reset();
                this.publishBlock(file, block);
                this.complete();
                return;
            }
            data = readFileRows(values, format, file);
        } else {
            throw new Error(
                '"values" in data configuration is not an array, object, or a string!'
            );
        }

        this.reset();
        this.beginBatch(file);

        for (const d of data) {
            this.appendRow(wrap(d));
        }

        this.complete();
    }

    async load() {
        this.loadSynchronously();
    }
}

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

    // Replacing inline rows is immediate, even when the initial parser was async.
    get replaysSynchronously() {
        return true;
    }

    /** @param {import("../dataReadout.js").Datum[]} data */
    updateDynamicData(data) {
        this.#publish({ file: { type: "file" }, chunks: [inlineRows(data)] });
    }

    /** @param {import("./sourcePublication.js").SourceFile} batch */
    #publish(batch) {
        this.reset();
        this.complete(this.stageResult({ files: [batch] }));
    }

    async load() {
        const { values } = this.params;
        const file = { type: /** @type {const} */ ("file") };
        if (typeof values !== "string") {
            this.#publish({ file, chunks: [inlineRows(values)] });
            return;
        }

        const format = getFormat(this.params);
        if (isDelimitedFormat(format.type)) {
            this.#publish({
                file,
                block: readDelimitedColumns(values, format, undefined, file),
            });
        } else {
            const rows = readFileRows(values, format, file);
            this.#publish({
                file,
                chunks: [rows instanceof Promise ? await rows : rows],
            });
        }
    }
}

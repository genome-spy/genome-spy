import DataSource from "./dataSource.js";
import { makeWrapper } from "./dataUtils.js";

/**
 * @param {Partial<import("../../spec/data.js").Data>} data
 * @returns {data is import("../../spec/data.js").NamedData}
 */
export function isNamedData(data) {
    return "name" in data;
}

export default class NamedSource extends DataSource {
    /**
     * @param {import("../../spec/data.js").NamedData} params
     * @param {import("../../view/view.js").default} view
     * @param {import("../namedDataScope.js").NamedDataBinding} binding
     */
    constructor(params, view, binding) {
        super(view);

        this.params = params;
        this.binding = binding;
    }

    /**
     * @return {string}
     */
    get identifier() {
        return this.params.name;
    }

    get shareKey() {
        return this.binding;
    }

    get label() {
        return "namedSource";
    }

    /** @protected */
    get supportsDictionaryEncoding() {
        return true;
    }

    /**
     * Updates the dataset binding and reloads all of its consumers. Omitting
     * data resets the binding to its configured or provider-backed default.
     *
     * @param {import("../dataReadout.js").Datum[]} [data]
     */
    updateDynamicData(data) {
        this.view.context.dataFlow.updateNamedDataBinding(
            this.binding,
            data === undefined ? undefined : { rows: data }
        );
    }

    loadSynchronously() {
        const data = this.binding.getData();

        /** @type {import("../../types/flowBatch.js").FileBatch} */
        const file = { type: "file" };
        this.reset();

        if ("blocks" in data) {
            for (const block of data.blocks)
                this.acceptColumnBlock(file, block);
        } else {
            this.beginBatch(file);
            if (data.rows.length > 0) {
                const wrap = makeWrapper(data.rows[0]);
                for (const datum of data.rows) this.appendRow(wrap(datum));
            }
        }

        this.complete();
    }

    async load() {
        this.loadSynchronously();
    }
}

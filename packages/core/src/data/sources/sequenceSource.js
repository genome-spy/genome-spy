import {
    activateExprRefProps,
    withoutExprRef,
} from "../../paramRuntime/paramUtils.js";
import { materializeRows } from "../columnar/block.js";
import { sequenceBlock } from "./sequence.js";
import DataSource from "./dataSource.js";

/**
 * @param {Partial<import("../../spec/data.js").Data>} data
 * @returns {data is import("../../spec/data.js").SequenceGenerator}
 */
export function isSequenceGenerator(data) {
    return "sequence" in data;
}

export default class SequenceSource extends DataSource {
    /** @type {import("../worker/readerClient.js").WorkerLoad} */
    workerLoad;

    #controller = new AbortController();

    /**
     * @param {import("../../spec/data.js").SequenceGenerator} params
     * @param {import("../../view/view.js").default} view
     */
    constructor(params, view) {
        super(view);
        this.registerDisposer(() => this.#controller.abort());

        this.sequence = activateExprRefProps(
            view.paramRuntime,
            params.sequence,
            () => (this.workerLoad ? this.load() : this.loadSynchronously()),
            (disposer) => this.registerDisposer(disposer)
        );

        if (!("start" in this.sequence)) {
            throw new Error("'start' is missing from sequence parameters!");
        }
        if (!("stop" in this.sequence)) {
            throw new Error("'stop' is missing from sequence parameters!");
        }
    }

    get label() {
        return "sequenceSource";
    }

    #bounds() {
        const as = withoutExprRef(this.sequence.as) ?? "data";
        const start = withoutExprRef(this.sequence.start) ?? 0;
        const step = withoutExprRef(this.sequence.step) ?? 1;
        const stop = withoutExprRef(this.sequence.stop);

        return { as, start, step, stop };
    }

    loadSynchronously() {
        const block = sequenceBlock(this.#bounds());
        this.reset();
        if (this.acceptColumnBlock) this.acceptColumnBlock(block.file, block);
        else
            this.publishFileRows(block.file, [
                Array.from(materializeRows([block])),
            ]);
        this.complete();
    }

    async load() {
        if (!this.workerLoad) return this.loadSynchronously();
        this.#controller.abort();
        this.#controller = new AbortController();
        const { signal } = this.#controller;
        this.reset();
        /** @type {import("./sourcePublication.js").ResidentBlock} */
        let block;
        try {
            block = await this.workerLoad(
                { type: "sequence", sequence: this.#bounds() },
                signal
            );
        } catch (error) {
            if (!signal.aborted) this.complete(false, error);
            return;
        }
        if (!signal.aborted) this.completeWindow(undefined, block.accept());
    }
}

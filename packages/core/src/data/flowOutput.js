/** A producer-owned value, published by the columnar graph. */
export default class FlowOutput {
    /** @type {import("../view/view.js").default | undefined} */
    owner;

    /** @type {import("../view/view.js").default | undefined} */
    producerView;

    /**
     * @param {import("../paramRuntime/types.js").WritableParamRef<readonly import("../spec/channel.js").Scalar[]>} value
     */
    constructor(value) {
        this.value = value;
    }
}

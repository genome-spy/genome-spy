import ViewParamRuntime from "../paramRuntime/viewParamRuntime.js";
import FlowNode from "./flowNode.js";

/**
 *
 * @returns {import("./flowNode.js").ParamRuntimeProvider}
 */
export function makeParamRuntimeProvider() {
    const runtime = new ViewParamRuntime();
    return {
        paramRuntime: runtime,
    };
}

/**
 * For testing
 */
export class SynchronousSource extends FlowNode {
    /**
     *
     * @param {any[]} data
     */
    constructor(data) {
        super();
        this.data = data;
    }

    dispatch() {
        for (const d of this.data) {
            this._propagate(d);
        }

        this.complete();
    }
}

/**
 * For testing
 */
export class SynchronousSequenceSource extends SynchronousSource {
    /**
     *
     * @param {number} n number of elements
     */
    constructor(n) {
        n = n || 10;

        const data = [];
        for (let i = 0; i < n; i++) {
            data.push({ data: i });
        }

        super(data);
    }
}

import ViewParamRuntime from "../paramRuntime/viewParamRuntime.js";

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

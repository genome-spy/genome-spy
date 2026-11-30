import ViewParamRuntime from "../paramRuntime/viewParamRuntime.js";

export function makeParamRuntimeProvider() {
    const runtime = new ViewParamRuntime();
    return {
        paramRuntime: runtime,
    };
}

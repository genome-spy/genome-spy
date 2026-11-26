import { createWindow } from "./window.js";

/** @param {Omit<import("../../../core/src/spec/transform.js").JoinAggregateParams, "type">} spec */
export function createJoinAggregate(spec) {
    return createWindow({ ...spec, type: "joinaggregate" });
}

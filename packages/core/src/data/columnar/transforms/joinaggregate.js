import { createWindow } from "./window.js";

/** @param {Omit<import("../../../spec/transform.js").JoinAggregateParams, "type">} spec @param {import("../fields.js").LocateField} [locate] */
export function createJoinAggregate(spec, locate) {
    return createWindow({ ...spec, type: "joinaggregate" }, locate);
}

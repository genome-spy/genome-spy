export { placeTableWorker } from "../src/data/worker/tableClient.js";

/** @typedef {import("../src/data/columnarViewBinding.js").default} Binding */
/** @typedef {import("../src/view/view.js").default} View */

/** Resolve an authored endpoint, leaving intermediate paths to Graph.
 * @param {Binding} binding @param {View} view
 * @param {import("../src/data/worker/region.js").Spec["type"]} type
 */
export function endpoint(binding, view, type) {
    const matches = binding
        .debugNodes()
        .filter(
            (node) =>
                node.view === view &&
                node.kind === "transform" &&
                node.params &&
                typeof node.params === "object" &&
                "type" in node.params &&
                node.params.type === type
        )
        .toArray();
    if (matches.length !== 1)
        throw Error(`Expected one ${type} in ${view.name}.`);
    return matches[0].handle;
}

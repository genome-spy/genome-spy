import { previewValue } from "./valuePreview.js";
import {
    materializeRow,
    physicalIndex,
    rowCount,
} from "../data/columnar/block.js";

/**
 * @typedef {object} DataflowDebugSnapshotOptions
 * @prop {(object: object) => string} getDebugId
 * @prop {import("../view/view.js").default} [rootView]
 */

/**
 * @typedef {object} DataflowDebugSnapshot
 * @prop {string[]} sourceIds
 * @prop {DataflowDebugNode[]} nodes
 * @prop {number} collectorCount
 */

/**
 * @typedef {object} DataflowDebugNode
 * @prop {string} id
 * @prop {string | undefined} parentId
 * @prop {string[]} childIds
 * @prop {string} label
 * @prop {number} count
 * @prop {Record<string, any> | null} first
 * @prop {boolean} completed
 * @prop {boolean} initialized
 * @prop {boolean} disposed
 * @prop {Record<string, any> | undefined} params
 * @prop {string | undefined} viewId
 * @prop {string | undefined} viewPath
 * @prop {string[]} domainSensitiveScaleChannels
 */

/**
 * @param {import("../data/dataFlow.js").default | undefined} _dataFlow
 * @param {DataflowDebugSnapshotOptions} options
 * @returns {DataflowDebugSnapshot}
 */
export function createDataflowDebugSnapshot(_dataFlow, options) {
    const binding = options.rootView?.context.columnarBinding;
    return binding
        ? snapshotColumnarDataflow(binding, options.getDebugId)
        : { sourceIds: [], nodes: [], collectorCount: 0 };
}

/**
 * @param {import("../data/columnarViewBinding.js").default} binding
 * @param {DataflowDebugSnapshotOptions["getDebugId"]} getDebugId
 * @returns {DataflowDebugSnapshot}
 */
function snapshotColumnarDataflow(binding, getDebugId) {
    const topology = new Map(
        binding.debugNodes().map((node) => [node.handle, node])
    );
    /** @type {Map<symbol, DataflowDebugNode>} */
    const nodes = new Map();
    const sourceIds = [];
    let collectorCount = 0;
    for (const [handle, node] of topology) {
        const id = getDebugId(node.identity);
        const parent = topology.get(node.parent);
        let count = 0;
        let first = null;
        for (const { blocks } of node.table ?? []) {
            for (const block of blocks) {
                const length = rowCount(block);
                if (!count && length)
                    first = previewValue(
                        materializeRow(block, physicalIndex(block, 0))
                    );
                count += length;
            }
        }
        const { view } = node;
        nodes.set(handle, {
            id,
            parentId: parent && getDebugId(parent.identity),
            childIds: [],
            label: node.kind === "collector" ? "collect" : handle.description,
            count,
            first,
            completed: !!node.table,
            initialized: true,
            disposed: false,
            params: node.params && previewValue(node.params),
            viewId: view && getDebugId(view),
            viewPath: view?.getPathString(),
            domainSensitiveScaleChannels:
                node.domainSensitiveScaleChannels.slice(),
        });
        if (node.kind === "source") sourceIds.push(id);
        if (node.kind === "collector") collectorCount++;
    }
    for (const { handle, parent } of topology.values()) {
        if (parent) nodes.get(parent).childIds.push(nodes.get(handle).id);
    }
    return { sourceIds, nodes: [...nodes.values()], collectorCount };
}

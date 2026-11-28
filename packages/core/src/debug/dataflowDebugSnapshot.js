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
 * @param {import("../data/dataFlow.js").default | undefined} dataFlow
 * @param {DataflowDebugSnapshotOptions} options
 * @returns {DataflowDebugSnapshot}
 */
export function createDataflowDebugSnapshot(dataFlow, options) {
    const binding = options.rootView?.context.columnarBinding;
    if (binding) return snapshotColumnarDataflow(binding, options.getDebugId);

    if (!dataFlow) {
        return {
            sourceIds: [],
            nodes: [],
            collectorCount: 0,
        };
    }

    /** @type {DataflowDebugNode[]} */
    const nodes = [];
    /** @type {string[]} */
    const sourceIds = [];
    const seen = new Set();
    const flowNodeViewLookup = createFlowNodeViewLookup(options.rootView);

    for (const source of dataFlow.dataSources) {
        const node = visitFlowNode(
            source,
            undefined,
            options,
            nodes,
            seen,
            flowNodeViewLookup
        );
        sourceIds.push(node.id);
    }

    return {
        sourceIds,
        nodes,
        collectorCount: dataFlow.collectors.length,
    };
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

/**
 * @param {import("../data/flowNode.js").default} flowNode
 * @param {string | undefined} parentId
 * @param {DataflowDebugSnapshotOptions} options
 * @param {DataflowDebugNode[]} nodes
 * @param {Set<object>} seen
 * @param {WeakMap<object, import("../view/view.js").default>} flowNodeViewLookup
 * @returns {DataflowDebugNode}
 */
function visitFlowNode(
    flowNode,
    parentId,
    options,
    nodes,
    seen,
    flowNodeViewLookup
) {
    const id = options.getDebugId(flowNode);
    if (seen.has(flowNode)) {
        const existing = nodes.find((node) => node.id === id);
        if (!existing) {
            throw new Error("Seen flow node missing from debug snapshot.");
        }
        return existing;
    }

    seen.add(flowNode);
    const state = flowNode.getDebugState();
    const view = state.view ?? flowNodeViewLookup.get(flowNode);
    /** @type {string[]} */
    const childIds = [];
    const node = {
        id,
        parentId,
        childIds,
        label: state.label,
        count: state.stats.count,
        first: previewValue(state.stats.first),
        completed: state.completed,
        initialized: state.initialized,
        disposed: state.disposed,
        params: state.params ? previewValue(state.params) : undefined,
        viewId: view ? options.getDebugId(view) : undefined,
        viewPath: view ? view.getPathString() : undefined,
        domainSensitiveScaleChannels: state.domainSensitiveScaleChannels,
    };
    nodes.push(node);

    for (const child of state.children) {
        const childNode = visitFlowNode(
            child,
            id,
            options,
            nodes,
            seen,
            flowNodeViewLookup
        );
        node.childIds.push(childNode.id);
    }

    return node;
}

/**
 * @param {import("../view/view.js").default | undefined} root
 * @returns {WeakMap<object, import("../view/view.js").default>}
 */
function createFlowNodeViewLookup(root) {
    /** @type {WeakMap<object, import("../view/view.js").default>} */
    const lookup = new WeakMap();

    if (!root) {
        return lookup;
    }

    root.visit((view) => {
        const flowHandle = view.flowHandle;
        if (flowHandle?.dataSource) {
            lookup.set(flowHandle.dataSource, view);
        }
        if (flowHandle?.node) {
            lookup.set(flowHandle.node, view);
        }
        if (flowHandle?.collector) {
            lookup.set(flowHandle.collector, view);
        }
    });
    return lookup;
}

import { previewList, previewValue } from "./valuePreview.js";
import {
    materializeRow,
    physicalIndex,
    rowCount,
} from "../data/columnar/block.js";

/**
 * @typedef {object} DataflowDebugSnapshotOptions
 * @prop {(object: object) => string} getDebugId
 * @prop {import("../view/view.js").default} [rootView]
 * @prop {boolean} [includeValues] Include datum and parameter previews. Defaults to true.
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
 * @prop {Record<string, any> | unknown[] | null} first
 * @prop {boolean} completed
 * @prop {boolean} initialized
 * @prop {boolean} disposed
 * @prop {Record<string, any> | undefined} params
 * @prop {string | undefined} viewId
 * @prop {string | undefined} viewPath
 * @prop {string[]} domainSensitiveScaleChannels
 * @prop {DataflowDebugFields} fields
 */

/**
 * @typedef {object} DataflowDebugFields
 * @prop {string[]} available Declared fields and fields observed in published columns.
 * @prop {string[]} loaded Fields present in the current publication's column blocks.
 * @prop {{field: string, type: string, bytes?: number}[]} storage Observed views per field. Aliases may share bytes.
 * @prop {boolean} complete Whether the available names come from a complete declaration.
 * @prop {string[][] | null} [requested] Source projection paths. Null means a full read was requested.
 * @prop {{id: string, url?: string, declared?: string[], loaded: string[]}[]} [files] Physical inputs on a source node.
 */

/** @typedef {import("../data/columnar/table.js").Column} Column */

/**
 * Group by representation because a field can change type between blocks.
 * Count each typed view once per field even when many runs select from it.
 * @param {string} field
 * @param {Set<Column>} columns
 */
function describeStorage(field, columns) {
    const groups = Map.groupBy(columns, (column) => {
        if (column.kind === "dictionary")
            return column.codes.constructor.name + " codes";
        return (
            column.kind ??
            (ArrayBuffer.isView(column) ? column.constructor.name : "Array")
        );
    });
    return Array.from(groups, ([type, group]) => {
        const views = new Set(
            group.map((column) =>
                column.kind === "dictionary" ? column.codes : column
            )
        );
        let bytes = 0;
        for (const view of views) {
            if (!ArrayBuffer.isView(view)) return { field, type };
            bytes += view.byteLength;
        }
        return { field, type, bytes };
    });
}

/**
 * @param {import("../data/dataFlow.js").default | undefined} _dataFlow
 * @param {DataflowDebugSnapshotOptions} options
 * @returns {DataflowDebugSnapshot}
 */
export function createDataflowDebugSnapshot(_dataFlow, options) {
    const binding = options.rootView?.context.columnarBinding;
    return binding
        ? snapshotColumnarDataflow(binding, options)
        : { sourceIds: [], nodes: [], collectorCount: 0 };
}

/**
 * @param {import("../data/columnarViewBinding.js").default} binding
 * @param {DataflowDebugSnapshotOptions} options
 * @returns {DataflowDebugSnapshot}
 */
function snapshotColumnarDataflow(
    binding,
    { getDebugId, includeValues = true }
) {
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
        /** @type {Map<string, Set<Column>>} */
        const loaded = new Map();
        /** @type {Map<import("../types/flowBatch.js").FileBatch, Set<string>> | undefined} */
        const fileColumns = node.kind === "source" ? new Map() : undefined;
        for (const { blocks } of node.table ?? []) {
            for (const block of blocks) {
                const length = rowCount(block);
                if (includeValues && !count && length) {
                    const row = physicalIndex(block, 0);
                    first = block.root
                        ? previewList(block.root, row)
                        : previewValue(materializeRow(block, row));
                }
                count += length;

                const names = Object.keys(block.columns);
                for (const name of names) {
                    let columns = loaded.get(name);
                    if (!columns) loaded.set(name, (columns = new Set()));
                    columns.add(block.columns[name]);
                }
                if (fileColumns) {
                    const file =
                        /** @type {import("../types/flowBatch.js").FileBatch} */ (
                            block.file
                        );
                    let namesInFile = fileColumns.get(file);
                    if (!namesInFile) {
                        namesInFile = new Set();
                        fileColumns.set(file, namesInFile);
                    }
                    for (const name of names) namesInFile.add(name);
                }
            }
        }
        const files = fileColumns
            ?.entries()
            .map(([file, names]) => ({
                id: getDebugId(file),
                ...(file.url !== undefined && { url: file.url }),
                ...(file.fieldNames && { declared: [...file.fieldNames] }),
                loaded: [...names],
            }))
            .toArray();
        const operator = node.kind === "transform" ? node.operator : undefined;
        const declared =
            operator?.closedFields ??
            operator?.addedFields ??
            operator?.collectorProjection?.addedFields ??
            files?.flatMap((file) => file.declared ?? []) ??
            [];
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
            params:
                includeValues && node.params
                    ? previewValue(node.params)
                    : undefined,
            viewId: view && getDebugId(view),
            viewPath: view?.getPathString(),
            domainSensitiveScaleChannels:
                node.domainSensitiveScaleChannels.slice(),
            fields: {
                available: [...new Set([...declared, ...loaded.keys()])],
                loaded: [...loaded.keys()],
                storage: loaded
                    .entries()
                    .flatMap(([name, columns]) =>
                        describeStorage(name, columns)
                    )
                    .toArray(),
                complete:
                    operator?.closedFields !== undefined ||
                    (!!files?.length && files.every((file) => !!file.declared)),
                ...(node.kind === "source" && {
                    requested:
                        node.requestedFields?.map((name) => [name]) ?? null,
                }),
                ...(files && { files }),
            },
        });
        if (node.kind === "source") sourceIds.push(id);
        if (node.kind === "collector") collectorCount++;
    }
    for (const { handle, parent } of topology.values()) {
        if (parent) nodes.get(parent).childIds.push(nodes.get(handle).id);
    }
    return { sourceIds, nodes: [...nodes.values()], collectorCount };
}

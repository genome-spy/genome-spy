import { UNIQUE_ID_KEY } from "./identifierAllocator.js";

/**
 * @template Row
 * @typedef {object} LayoutNode
 * @prop {string | number} key
 * @prop {Row} row
 * @prop {LayoutNode<Row> | null} parent
 * @prop {LayoutNode<Row>[]} children
 * @prop {number} height
 * @prop {number} position
 * @prop {number} firstLeaf
 * @prop {number} lastLeaf
 * @prop {number} leafCount
 */

const OUTPUT_FIELDS = [
    "sourceId",
    "targetId",
    "sourceHeight",
    "targetHeight",
    "sourceIndex",
    "targetIndex",
    "sourceOffset",
    "targetOffset",
];

/** @param {import("../../../core/src/spec/transform.js").DendrogramParams} params */
export function dendrogramFields(params) {
    const categorical = params.leaf !== undefined;
    if (categorical) {
        if (
            params.leafIndex !== undefined ||
            (params.siblingOrder !== undefined) ===
                (params.leafOrder !== undefined)
        ) {
            throw new Error(
                "Categorical dendrograms require exactly one of siblingOrder and leafOrder, without leafIndex."
            );
        }
    } else if (
        params.domainParam !== undefined ||
        params.siblingOrder !== undefined ||
        params.leafOrder !== undefined
    ) {
        throw new Error(
            "Numeric dendrograms require leafIndex without categorical ordering or publication."
        );
    }

    const as =
        params.as ??
        OUTPUT_FIELDS.map((name, i) =>
            categorical && (i === 4 || i === 5)
                ? name.replace("Index", "Value")
                : name
        );
    if (
        as.length !== 8 ||
        new Set(as).size !== 8 ||
        as.some(
            (name) =>
                typeof name !== "string" || !name || name === UNIQUE_ID_KEY
        )
    ) {
        throw new Error(
            "Dendrogram as must contain eight distinct, nonempty field names, excluding " +
                UNIQUE_ID_KEY +
                "."
        );
    }
    return as;
}

/**
 * @template Row
 * @param {ArrayLike<Row>} data
 * @param {{
 *   categorical: boolean,
 *   keyAccessor: (row: Row) => unknown,
 *   parentAccessor: (row: Row) => unknown,
 *   heightAccessor: (row: Row) => unknown,
 *   leafAccessor: (row: Row) => unknown,
 *   siblingOrderAccessor?: (row: Row) => unknown,
 * }} access
 * @param {() => unknown} getLeafOrder
 */
export function layoutDendrogram(data, access, getLeafOrder) {
    const {
        categorical,
        keyAccessor,
        parentAccessor,
        heightAccessor,
        leafAccessor,
        siblingOrderAccessor,
    } = access;
    /** @type {import("../../../core/src/spec/channel.js").Scalar[]} */
    let categories = [];
    /** @type {Map<string | number, LayoutNode<Row>>} */
    const byKey = new Map();
    const nodes = Array.from(data, (row) => {
        const key = keyAccessor(row);
        if (!isKey(key) || byKey.has(key))
            throw new Error(
                "Invalid or duplicate dendrogram key: " + String(key)
            );
        const height = heightAccessor(row);
        if (
            typeof height !== "number" ||
            !Number.isFinite(height) ||
            height < 0
        )
            throw new Error(
                "Invalid dendrogram height for node " + String(key)
            );
        /** @type {LayoutNode<Row>} */
        const node = {
            key,
            row,
            parent: null,
            children: [],
            height,
            position: 0,
            firstLeaf: 0,
            lastLeaf: 0,
            leafCount: 0,
        };
        byKey.set(key, node);
        return node;
    });
    if (!nodes.length) return { nodes, categories };

    const roots = [];
    for (const node of nodes) {
        const parentKey = parentAccessor(node.row);
        if (parentKey === null) {
            roots.push(node);
        } else {
            const parent = isKey(parentKey) && byKey.get(parentKey);
            if (!parent)
                throw new Error(
                    "Missing dendrogram parent for node " + String(node.key)
                );
            node.parent = parent;
            parent.children.push(node);
        }
    }
    if (roots.length !== 1)
        throw new Error(
            "Dendrogram requires exactly one root; found " + roots.length
        );

    if (siblingOrderAccessor) {
        for (const node of nodes) {
            const ranks = new Set();
            for (const child of node.children) {
                const rank = siblingOrderAccessor(child.row);
                if (
                    typeof rank !== "number" ||
                    !Number.isFinite(rank) ||
                    ranks.has(rank)
                ) {
                    throw new Error(
                        "Invalid or duplicate dendrogram sibling order at node " +
                            String(child.key)
                    );
                }
                ranks.add(rank);
            }
            node.children.sort(
                (a, b) =>
                    /** @type {number} */ (siblingOrderAccessor(a.row)) -
                    /** @type {number} */ (siblingOrderAccessor(b.row))
            );
        }
    }

    const order = [];
    const pending = [roots[0]];
    // Unique nodes with one parent cannot form a cycle reachable from the root.
    while (pending.length) {
        const node = pending.pop();
        order.push(node);
        for (let i = node.children.length - 1; i >= 0; i--)
            pending.push(node.children[i]);
    }
    if (order.length !== nodes.length) {
        const visited = new Set(order);
        const unreachable = nodes.find((node) => !visited.has(node));
        throw new Error(
            "Dendrogram cycle or disconnected node: " + String(unreachable.key)
        );
    }

    const leaves = order.filter((node) => !node.children.length);
    if (categorical)
        categories = assignCategories(
            leaves,
            leafAccessor,
            siblingOrderAccessor ? undefined : getLeafOrder
        );
    for (const node of leaves) {
        const index = categorical ? node.position : leafAccessor(node.row);
        if (
            typeof index !== "number" ||
            !Number.isSafeInteger(index) ||
            index < 0 ||
            index >= 2 ** 44
        )
            throw new Error(
                "Invalid dendrogram leaf index for node " + String(node.key)
            );
        node.position = index;
    }
    leaves.sort((a, b) => a.position - b.position);
    leaves.forEach((node, rank) => {
        if (rank > 0 && node.position === leaves[rank - 1].position)
            throw new Error(
                "Duplicate dendrogram leaf index: " + node.position
            );
        node.firstLeaf = node.lastLeaf = rank;
        node.leafCount = 1;
    });

    // Bottom-up child midpoints follow the ComplexHeatmap layout convention.
    // https://github.com/jokergoo/ComplexHeatmap/blob/master/R/grid.dendrogram.R
    for (const node of order.reverse()) {
        if (!node.children.length) continue;
        let minimum = Infinity;
        let maximum = -Infinity;
        node.firstLeaf = Infinity;
        node.lastLeaf = -Infinity;
        for (const child of node.children) {
            minimum = Math.min(minimum, child.position);
            maximum = Math.max(maximum, child.position);
            node.firstLeaf = Math.min(node.firstLeaf, child.firstLeaf);
            node.lastLeaf = Math.max(node.lastLeaf, child.lastLeaf);
            node.leafCount += child.leafCount;
        }
        if (node.lastLeaf - node.firstLeaf + 1 !== node.leafCount)
            throw new Error(
                "Incompatible dendrogram leaf order at node " + String(node.key)
            );
        node.position = (minimum + maximum) / 2;
    }
    return { nodes, categories };
}

/**
 * @template Row
 * @param {LayoutNode<Row>[]} leaves
 * @param {(row: Row) => unknown} leafAccessor
 * @param {() => unknown} [getLeafOrder]
 */
function assignCategories(leaves, leafAccessor, getLeafOrder) {
    const values = leaves.map((node) => leafAccessor(node.row));
    validateCategories(values);
    const domain = getLeafOrder ? getLeafOrder() : values;
    validateCategories(domain);
    const categories = Array.from(domain);
    const ranks = new Map(categories.map((value, rank) => [value, rank]));
    for (let i = 0; i < leaves.length; i++) {
        const rank = ranks.get(values[i]);
        if (rank === undefined)
            throw new Error(
                "Dendrogram leafOrder is missing category " + String(values[i])
            );
        leaves[i].position = rank;
    }
    return categories;
}

/** @param {unknown} values @returns {asserts values is import("../../../core/src/spec/channel.js").Scalar[]} */
function validateCategories(values) {
    if (
        !Array.isArray(values) ||
        values.some(
            (value) =>
                !(
                    typeof value === "string" ||
                    typeof value === "boolean" ||
                    (typeof value === "number" && Number.isFinite(value))
                )
        ) ||
        new Set(values).size !== values.length
    ) {
        throw new Error(
            "Dendrogram categories must be unique strings, finite numbers, or booleans."
        );
    }
}

/** @param {unknown} value @returns {value is string | number} */
function isKey(value) {
    return (
        typeof value === "string" ||
        (typeof value === "number" && Number.isFinite(value))
    );
}

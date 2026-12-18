/** @typedef {import("../src/data/columnar/block.js").Table} Table */
/** @typedef {(Uint32Array | undefined)[][]} Selections */

/**
 * Filter preserves blocks and selects physical rows. Copy just the indices
 * so transferring them cannot detach a cached or published selection.
 * @param {Table} base
 * @param {Table} selected
 */
export function packSelection(base, selected) {
    /** @type {ArrayBuffer[]} */
    const transfer = [];
    let bytes = 0;
    const selections = selected.map((facet, i) =>
        facet.blocks.map((block, j) => {
            if (block.columns !== base[i].blocks[j].columns)
                throw new Error(
                    "Expected a selection over the installed columns."
                );
            if (!block.selection) return undefined;
            const indices = block.selection.slice();
            transfer.push(indices.buffer);
            bytes += indices.byteLength;
            return indices;
        })
    );
    return { selections, transfer, bytes };
}

/** @param {Table} base @param {Selections} selections @returns {Table} */
export function applySelection(base, selections) {
    if (
        selections.length !== base.length ||
        base.some((facet, i) => selections[i].length !== facet.blocks.length)
    )
        throw new Error("Selection does not match the installed blocks.");
    return base.map((facet, i) => ({
        ...facet,
        blocks: facet.blocks.map((block, j) => ({
            ...block,
            selection: selections[i][j],
        })),
    }));
}

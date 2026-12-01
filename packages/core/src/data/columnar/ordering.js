/** @typedef {import("./block.js").Facet} Facet */
/** @typedef {import("./block.js").Table} Table */
/** @typedef {readonly string[]} FieldPath */
/** @typedef {{path: FieldPath, descending: boolean}} NumericOrder */
/** @typedef {{keys: readonly FieldPath[], uniquePrefixLength?: number, prefixContiguous?: true, ends?: Uint32Array}} ContiguousGroups */
/** @typedef {{numericOrder?: NumericOrder, contiguous?: ContiguousGroups}} Ordering */

// A new facet starts without guarantees until its producer certifies them.
/** @type {WeakMap<Facet, Ordering>} */
const orderings = new WeakMap();

/**
 * Certify order across all logical blocks before publishing the facet.
 * Numeric order requires finite values. Contiguity uses SameValueZero on
 * primitive values in the complete tuple. A unique prefix identifies the same
 * groups, so any prefix of at least that length has the same boundaries.
 * With prefixContiguous, each key prefix also occurs in a single run, so
 * complete groups are already in nested first-seen order.
 * Optional ends mark the exclusive logical row positions of successive
 * nonempty groups across all blocks.
 * The last end equals the logical row count. The vector is empty for an empty
 * facet and immutable after publication.
 *
 * A row expansion can translate each input end to the cumulative number of
 * children emitted so far in logical order. Skip duplicate ends from empty
 * groups. Field-based Flatten has a child count per parent. RegexFold has one
 * width per block. Carry the certificate only when all grouping fields survive
 * unchanged, and preserve the density guarantee on gathered dense keys.
 * @param {Facet} facet
 * @param {Ordering} ordering
 * @returns {Facet}
 */
export function withOrdering(facet, ordering) {
    orderings.set(facet, ordering);
    return facet;
}

/** @param {FieldPath} first @param {FieldPath} second */
function samePath(first, second) {
    return (
        first.length === second.length &&
        first.every((segment, i) => segment === second[i])
    );
}

/** @param {Facet} facet @param {NumericOrder} expected */
export function hasNumericOrder(facet, expected) {
    const actual = orderings.get(facet)?.numericOrder;
    return (
        actual &&
        actual.descending === expected.descending &&
        samePath(actual.path, expected.path)
    );
}

/** @param {Facet} facet @param {readonly FieldPath[]} keys */
export function getContiguousGroups(facet, keys) {
    const actual = orderings.get(facet)?.contiguous;
    if (
        actual &&
        keys.length >= (actual.uniquePrefixLength ?? actual.keys.length) &&
        keys.length <= actual.keys.length &&
        keys.every((path, i) => samePath(path, actual.keys[i]))
    )
        return actual;
}

/**
 * Transfer guarantees between corresponding facets after writing top-level
 * fields without reordering rows.
 * A filter may also keep a subsequence, preserving runs but changing their ends.
 * @param {Table} input
 * @param {Table} output
 * @param {{writtenFields?: readonly string[], filtered?: boolean}} [changes]
 */
export function preserveOrdering(
    input,
    output,
    { writtenFields = [], filtered = false } = {}
) {
    for (let i = 0; i < input.length; i++) {
        const ordering = orderings.get(input[i]);
        if (!ordering) continue;
        let { numericOrder, contiguous } = ordering;
        if (numericOrder && writtenFields.includes(numericOrder.path[0]))
            numericOrder = undefined;
        if (contiguous?.keys.some(([name]) => writtenFields.includes(name)))
            contiguous = undefined;
        if (
            contiguous?.ends &&
            filtered &&
            (output[i].blocks.length !== input[i].blocks.length ||
                output[i].blocks.some(
                    (block, j) => block !== input[i].blocks[j]
                ))
        )
            contiguous = { ...contiguous, ends: undefined };
        if (
            numericOrder === ordering.numericOrder &&
            contiguous === ordering.contiguous
        )
            withOrdering(output[i], ordering);
        else if (numericOrder || contiguous)
            withOrdering(output[i], { numericOrder, contiguous });
    }
    return output;
}

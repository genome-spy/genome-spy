/*
 * Step selection adapted from Vega's binning algorithm (BSD-3-Clause).
 * https://github.com/vega/vega/blob/1f8b73961d7b80fb36d4653b4396b7fba3a5deb5/packages/vega-statistics/src/bin.js
 * Copyright (c) 2015-2023, University of Washington Interactive Data Lab.
 * See docs/license.md for the full notice.
 */

import { physicalIndex, rowCount } from "../block.js";
import { bindField, fieldPath, markDenseColumn } from "../fields.js";
import { UNIQUE_ID_KEY } from "../kernels/identifierAllocator.js";
import { preserveOrdering } from "../ordering.js";

/** @typedef {import("../block.js").Block} Block */
/** @typedef {{block: Block, read: ReturnType<typeof bindField>}} BinInput */

// Beyond this index the floating-point spacing can be wider than a bin.
const MAX_GRID_INDEX = 2 ** 52;

/** @param {readonly BinInput[]} blocks @returns {[number, number] | undefined} */
function readExtent(blocks) {
    let min = Infinity;
    let max = -Infinity;
    for (const { block, read } of blocks) {
        for (let i = 0, count = rowCount(block); i < count; i++) {
            const value = read(physicalIndex(block, i));
            if (Number.isFinite(value)) {
                if (value < min) min = value;
                if (value > max) max = value;
            }
        }
    }
    return min === Infinity ? undefined : [min, max];
}

/** @param {number} span @param {number} maxbins */
function chooseStep(span, maxbins) {
    const level = Math.ceil(Math.log10(maxbins));
    let step = Math.max(
        Number.MIN_VALUE,
        Math.pow(10, Math.round(Math.log10(span)) - level)
    );
    while (Math.ceil(span / step) > maxbins) step *= 10;

    for (const divisor of [5, 2]) {
        const candidate = step / divisor;
        if (span / candidate <= maxbins) step = candidate;
    }
    return step;
}

/** @param {number} value @param {number} step */
function gridPosition(value, step) {
    const position = value / step;
    const nearest = Math.round(position);
    // Decimal steps can put an exact boundary slightly to either side of an integer.
    const tolerance = Math.min(0.125, Math.abs(position) * Number.EPSILON);
    return Math.abs(position - nearest) <= tolerance ? nearest : position;
}

/** @param {readonly [number, number]} extent @param {number | undefined} step @param {number} maxbins */
function createGrid([min, max], step, maxbins) {
    const span = max - min || Math.abs(min) || 1;
    if (step === undefined) {
        if (!Number.isFinite(span))
            throw new Error('Bin "extent" is too wide to infer a step.');
        step = chooseStep(span, maxbins);
    }

    const first = Math.floor(gridPosition(min, step));
    const stop = Math.max(first + 1, Math.ceil(gridPosition(max, step)));
    if (
        first < -MAX_GRID_INDEX ||
        stop > MAX_GRID_INDEX ||
        !Number.isFinite(first * step) ||
        !Number.isFinite(stop * step)
    ) {
        throw new Error(
            'Bin "step" cannot represent bin edges for this extent.'
        );
    }
    return { first, stop, step };
}

/**
 * @param {Omit<import("../../../spec/transform.js").BinParams, "type">} spec
 * @param {import("../fields.js").LocateField} [locate]
 * @returns {import("../graph.js").Operator}
 */
export function createBin(
    { field, extent, step, maxbins = 20, as = ["bin0", "bin1"] },
    locate = fieldPath
) {
    if (typeof field !== "string" || !field.length)
        throw new Error('Bin requires a "field".');
    if (
        extent !== undefined &&
        (!Array.isArray(extent) ||
            extent.length !== 2 ||
            !Number.isFinite(extent[0]) ||
            !Number.isFinite(extent[1]) ||
            extent[0] > extent[1])
    ) {
        throw new Error(
            'Bin "extent" must contain two ordered finite numbers.'
        );
    }
    if (step !== undefined && (!Number.isFinite(step) || step <= 0))
        throw new Error('Bin "step" must be a positive finite number.');
    if (!Number.isSafeInteger(maxbins) || maxbins < 1)
        throw new Error('Bin "maxbins" must be a positive safe integer.');
    if (
        !Array.isArray(as) ||
        as.length !== 2 ||
        as.some(
            (name) =>
                typeof name !== "string" || !name || name === UNIQUE_ID_KEY
        ) ||
        as[0] === as[1]
    ) {
        throw new Error(
            'Bin "as" requires two distinct, non-reserved field names.'
        );
    }

    const path = locate(field, "field");
    const [lower, upper] = as;
    const fixedGrid = extent && createGrid(extent, step, maxbins);
    const changes = { writtenFields: as };

    /**
     * @param {BinInput} input
     * @param {ReturnType<typeof createGrid> | undefined} grid
     * @returns {Block}
     */
    function writeEdges({ block, read }, grid) {
        const starts = new Array(block.length);
        const ends = new Array(block.length);
        for (let i = 0, count = rowCount(block); i < count; i++) {
            const row = physicalIndex(block, i);
            const value = grid ? read(row) : null;
            if (grid && Number.isFinite(value)) {
                const position = gridPosition(value, grid.step);
                if (position >= grid.first && position <= grid.stop) {
                    const index = Math.min(grid.stop - 1, Math.floor(position));
                    starts[row] = index * grid.step;
                    ends[row] = (index + 1) * grid.step;
                    continue;
                }
            }
            starts[row] = null;
            ends[row] = null;
        }

        if (!block.selection) {
            markDenseColumn(starts);
            markDenseColumn(ends);
        }
        return {
            ...block,
            columns: { ...block.columns, [lower]: starts, [upper]: ends },
        };
    }

    return {
        name: "bin",
        outputFields: as,
        traceDictionaryInput: (name) =>
            name === lower || name === upper ? undefined : name,
        run(input) {
            const output = input.map((facet) => {
                const blocks = facet.blocks.map((block) => ({
                    block,
                    read: bindField(block, path),
                }));
                const observed = fixedGrid ? undefined : readExtent(blocks);
                const grid =
                    fixedGrid ??
                    (observed && createGrid(observed, step, maxbins));
                return {
                    ...facet,
                    blocks: blocks.map((block) => writeEdges(block, grid)),
                };
            });
            return preserveOrdering(input, output, changes);
        },
    };
}

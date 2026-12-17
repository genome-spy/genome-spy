/*
 * Step selection adapted from Vega's binning algorithm (BSD-3-Clause).
 * https://github.com/vega/vega/blob/1f8b73961d7b80fb36d4653b4396b7fba3a5deb5/packages/vega-statistics/src/bin.js
 * Copyright (c) 2015-2023, University of Washington Interactive Data Lab.
 * See docs/license.md for the full notice.
 */

import { physicalIndex, rowCount } from "../block.js";
import { dictionaryColumn } from "../dictionaryColumn.js";
import { bindScalar } from "../expressions/scalar.js";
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

/** @param {number} min @param {number} max @param {number} maxbins */
function chooseStep(min, max, maxbins) {
    const span = max - min || Math.abs(min) || 1;
    if (!Number.isFinite(span))
        throw new Error('Bin "extent" is too wide to infer a step.');

    const minStep = Math.max(Math.abs(min), Math.abs(max)) * Number.EPSILON;
    const target = Math.max(span / maxbins, minStep, Number.MIN_VALUE);
    const decade = 10 ** Math.ceil(Math.log10(target));
    return (
        [decade / 5, decade / 2, decade].find((width) => width >= target) ??
        decade
    );
}

/** @param {number} step @param {number} maxIndex */
function createEdge(step, maxIndex) {
    const [significand, exponent] = step.toExponential().split("e");
    const digits = significand.replace(".", "");
    const places = digits.length - 1 - Number(exponent);
    const units = Number(digits);
    // Scale decimal steps through exact integers when the grid permits it.
    // For example, the third edge at step 0.1 is 3 / 10.
    if (places > 0 && places <= 22 && Number.isSafeInteger(maxIndex * units)) {
        const scale = 10 ** places;
        return (/** @type {number} */ index) => (index * units) / scale;
    }
    return (/** @type {number} */ index) => index * step;
}

/** @param {readonly [number, number]} extent @param {number | undefined} step @param {number} maxbins */
function createGrid([min, max], step, maxbins) {
    const width = step ?? chooseStep(min, max, maxbins);
    const maxIndex =
        Math.ceil(Math.max(Math.abs(min), Math.abs(max)) / width) + 1;
    const edge = createEdge(width, maxIndex);

    /** @param {number} value */
    function indexOf(value) {
        // Both signs of zero denote the same grid edge.
        const index = Math.floor(value / width) + 0;
        // Division can round across an edge. Compare with the published edges.
        if (value < edge(index)) return index - 1;
        return value >= edge(index + 1) ? index + 1 : index;
    }

    const first = indexOf(min);
    const last = indexOf(max);
    const stop = Math.max(first + 1, max === edge(last) ? last : last + 1);
    const start = edge(first);
    const end = edge(stop);
    if (
        first < -MAX_GRID_INDEX ||
        stop > MAX_GRID_INDEX ||
        !Number.isFinite(start) ||
        !Number.isFinite(end)
    ) {
        throw new Error(
            'Bin "step" cannot represent bin edges for this extent.'
        );
    }
    return { start, end, first, stop, edge, indexOf };
}

/**
 * @param {Omit<import("../../../spec/transform.js").BinParams, "type">} spec
 * @param {import("../expressions/scalar.js").ExpressionCompiler} [compile]
 * @param {import("../fields.js").LocateField} [locate]
 * @param {(field: string) => number | undefined} [dictionaryHint]
 * @returns {import("../graph.js").Operator}
 */
export function createBin(
    { field, extent, step, maxbins = 20, as = ["bin0", "bin1"] },
    compile,
    locate = fieldPath,
    dictionaryHint
) {
    if (typeof field !== "string" || !field.length)
        throw new Error('Bin requires a "field".');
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
    const changes = { writtenFields: as };
    const bounds = bindScalar(extent, compile);
    const width = bindScalar(step, compile);
    const limit = bindScalar(maxbins, compile);
    const parameters = [
        ...new Set([
            ...bounds.parameters,
            ...width.parameters,
            ...limit.parameters,
        ]),
    ];

    /** @param {import("../graph.js").Values} values */
    function readGridOptions(values) {
        const extent = bounds.read(values);
        const step = width.read(values);
        const maxbins = limit.read(values);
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

        return {
            fixedGrid: extent && createGrid(extent, step, maxbins),
            step,
            maxbins,
        };
    }

    const hasExpressions = [extent, step, maxbins].some(
        (value) => value && typeof value === "object" && "expr" in value
    );
    const staticOptions = hasExpressions ? undefined : readGridOptions({});

    /**
     * @param {BinInput} input
     * @param {ReturnType<typeof createGrid> | undefined} grid
     * @param {boolean} compact
     * @returns {Block}
     */
    function writeEdges({ block, read }, grid, compact) {
        const count = rowCount(block);
        // One byte per physical row, with zero reserved for null edges.
        const levels = compact && grid ? grid.stop - grid.first + 1 : 0;
        const codes =
            levels && levels <= Math.min(256, count)
                ? new Uint8Array(block.length)
                : undefined;
        const starts = new Array(codes ? levels : block.length);
        const ends = new Array(starts.length);

        for (let i = 0; i < count; i++) {
            const row = physicalIndex(block, i);
            const value = grid ? read(row) : null;
            if (
                grid &&
                Number.isFinite(value) &&
                value >= grid.start &&
                value <= grid.end
            ) {
                const index = Math.min(grid.stop - 1, grid.indexOf(value));
                if (codes) {
                    codes[row] = index - grid.first + 1;
                } else {
                    starts[row] = grid.edge(index);
                    ends[row] = grid.edge(index + 1);
                }
            } else if (!codes) {
                starts[row] = null;
                ends[row] = null;
            }
        }

        if (codes) {
            starts[0] = ends[0] = null;
            for (let code = 1; code < levels; code++) {
                starts[code] = grid.edge(grid.first + code - 1);
                ends[code] = grid.edge(grid.first + code);
            }
        } else {
            markDenseColumn(starts, block.selection);
            markDenseColumn(ends, block.selection);
        }
        return {
            ...block,
            columns: {
                ...block.columns,
                [lower]: codes ? dictionaryColumn(codes, starts) : starts,
                [upper]: codes ? dictionaryColumn(codes, ends) : ends,
            },
        };
    }

    return {
        name: "bin",
        parameters,
        outputFields: as,
        dictionaryOutputs: as,
        traceDictionaryInput: (name) =>
            name === lower || name === upper ? undefined : name,
        run(input, values) {
            const { fixedGrid, step, maxbins } =
                staticOptions ?? readGridOptions(values);
            const compact = as.every((field) => dictionaryHint?.(field) !== 0);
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
                    blocks: blocks.map((block) =>
                        writeEdges(block, grid, compact && blocks.length === 1)
                    ),
                };
            });
            return preserveOrdering(input, output, changes);
        },
    };
}

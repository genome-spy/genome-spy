import { bindField, fieldPath } from "../fields.js";
import { markerRankScale, markerRuns } from "../kernels/markerRank.js";
import { expandBlock } from "./expandBlock.js";

/** @typedef {import("../kernels/markerRank.js").MarkerRun} Run */
/** @typedef {Record<string, ArrayLike<number>>} Matrix */
/** @typedef {Map<string, ReturnType<typeof slice>>} Slices */

/**
 * Gather a row-major rectangular tile from symmetric packed columns.
 * @param {Matrix} matrix
 * @param {Run} column
 * @param {Run} row
 * @param {Uint32Array} cell
 */
function slice(matrix, column, row, cell) {
    const fields = Object.entries(matrix).map(([name, source]) => {
        const output =
            source instanceof Uint32Array
                ? new Uint32Array(cell.length)
                : new Float32Array(cell.length);
        let at = 0;
        for (let j = row.first; j < row.first + row.dimension.count; j++) {
            for (
                let i = column.first;
                i < column.first + column.dimension.count;
                i++
            ) {
                const hi = Math.max(i, j);
                const value = source[(hi * (hi + 1)) / 2 + Math.min(i, j)];
                output[at++] = Number.isFinite(value) ? value : NaN;
            }
        }
        return [name, output];
    });
    return { ...Object.fromEntries(fields), cell };
}

/**
 * @param {number[]} positions
 * @param {number} start
 * @param {number} end
 * @param {Matrix} matrix
 */
function prepare(positions, start, end, matrix) {
    if (
        !Number.isSafeInteger(start) ||
        !Number.isSafeInteger(end) ||
        start >= end ||
        positions.some(
            (p, i) =>
                !Number.isSafeInteger(p) ||
                p < start ||
                p >= end ||
                p < positions[i - 1]
        )
    )
        throw new Error(
            "Ranked matrix requires sorted integer positions within [start, end)."
        );
    const length = (positions.length * (positions.length + 1)) / 2;
    if (
        !matrix ||
        typeof matrix !== "object" ||
        Object.hasOwn(matrix, "cell") ||
        !Object.keys(matrix).length ||
        Object.values(matrix).some(
            (field) =>
                (!Array.isArray(field) && !ArrayBuffer.isView(field)) ||
                field.length !== length
        )
    )
        throw new Error(
            "Expected packed lower-triangle fields. The name 'cell' is reserved."
        );
    return {
        positions,
        start,
        end,
        rank: markerRankScale(positions, start, end),
        slices: /** @type {Slices} */ (new Map()),
    };
}

/**
 * @param {import("../../../spec/transform.js").RankedMatrixParams} spec
 * @param {string} [domain]
 * @param {import("../fields.js").LocateField} [locate]
 * @returns {import("../graph.js").Operator}
 */
export function createRankedMatrix(
    { field, labels, copy = [] },
    domain = "domain",
    locate = fieldPath
) {
    const matrixPath = locate(field, "field");
    const labelPath = locate(labels, "labels");
    /** @type {WeakMap<Matrix, ReturnType<typeof prepare>>} */
    const cache = new WeakMap();
    let cells = new Uint32Array(0);

    /**
     * @param {ReturnType<typeof prepare>} layout
     * @param {Matrix} matrix
     * @param {string[]} names
     * @param {number[]} domain
     * @param {(...values: unknown[]) => void} emit
     */
    function project(layout, matrix, names, [lo, hi], emit) {
        const { start, end, positions } = layout;
        const left = Math.max(lo, start);
        const right = Math.min(hi, end);
        if (right <= left) return;
        const runs = markerRuns(
            left,
            right,
            layout.rank(left),
            layout.rank(right)
        );
        const axes = runs.map(({ first, dimension }) => ({
            first,
            dimension,
            names: names.slice(first, first + dimension.count),
            positions: positions.slice(first, first + dimension.count),
        }));
        // Retain only slices used by the latest projection of this matrix.
        const next = new Map();
        for (const [j, row] of axes.entries()) {
            for (let i = 0; i <= j; i++) {
                const column = axes[i];
                const size = column.dimension.count;
                const key = [
                    column.first,
                    size,
                    row.first,
                    row.dimension.count,
                ].join(",");
                let fields = layout.slices.get(key);
                if (!fields) {
                    const length = size * row.dimension.count;
                    if (length > cells.length)
                        cells = Uint32Array.from({ length }, (_, i) => i);
                    fields = slice(
                        matrix,
                        column,
                        row,
                        cells.subarray(0, length)
                    );
                }
                next.set(key, fields);
                emit(
                    i === j,
                    column.names,
                    column.positions,
                    row.names,
                    size,
                    {
                        column: column.dimension,
                        row: row.dimension,
                    },
                    fields
                );
            }
        }
        layout.slices = next;
    }

    return {
        name: "rankedMatrix",
        parameters: [domain],
        run(input, values, sides) {
            const extent = /** @type {number[]} */ (values[domain]);
            return expandBlock(
                "rankedMatrix",
                [
                    "diagonal",
                    "names",
                    "positions",
                    "rowNames",
                    "size",
                    "dimensions",
                    "fields",
                ],
                (block) => {
                    const readMatrix = bindField(block, matrixPath);
                    const readLabels = bindField(block, labelPath);
                    const readPositions = bindField(block, ["positions"]);
                    const readStart = bindField(block, ["start"]);
                    const readEnd = bindField(block, ["end"]);
                    return (index, emit) => {
                        const matrix = readMatrix(index);
                        const names = readLabels(index);
                        const positions = readPositions(index);
                        const start = readStart(index);
                        const end = readEnd(index);
                        if (
                            !Array.isArray(names) ||
                            !Array.isArray(positions) ||
                            names.length !== positions.length
                        )
                            throw new Error(
                                "Expected one label per matrix position."
                            );
                        let layout = cache.get(matrix);
                        if (
                            !layout ||
                            layout.positions !== positions ||
                            layout.start !== start ||
                            layout.end !== end
                        ) {
                            layout = prepare(positions, start, end, matrix);
                            cache.set(matrix, layout);
                        }
                        project(layout, matrix, names, extent, emit);
                    };
                },
                { copyFields: copy }
            ).run(input, values, sides);
        },
    };
}

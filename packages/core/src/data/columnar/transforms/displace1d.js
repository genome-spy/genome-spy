import { physicalIndex, rowCount, separateRepeatedRows } from "../block.js";
import { bindField, fieldPath, markDenseColumn } from "../fields.js";
import { bindScalar } from "../expressions/scalar.js";
import {
    scalePlacementExtent,
    solveDisplacement,
    validatePlacementParameters,
} from "../kernels/displace1dSolver.js";

/**
 * @param {readonly import("../block.js").Block[]} blocks
 * @param {number} count
 * @param {readonly string[]} path
 * @param {number} [factor]
 */
function readPlacementValues(blocks, count, path, factor = 1) {
    const values = new Float64Array(count);
    let offset = 0;
    for (const block of blocks) {
        const read = bindField(block, path);
        for (let i = 0, length = rowCount(block); i < length; i++) {
            values[offset++] = read(physicalIndex(block, i)) * factor;
        }
    }
    return values;
}

/** @param {import("../../../spec/transform.js").Displace1DParams} spec @param {import("../expressions/scalar.js").ExpressionCompiler} [compile] @param {import("../fields.js").LocateField} [locate] @returns {import("../graph.js").Operator} */
export function createDisplace1D(
    { pos, length, positionFactor = 1, extent, as = "displacement" },
    compile,
    locate = fieldPath
) {
    const position = locate(pos, "pos");
    const lengthField =
        typeof length === "string" ? locate(length, "length") : undefined;
    const lengthValue = bindScalar(
        typeof length === "string" ? 0 : length,
        compile
    );
    const factor = bindScalar(positionFactor, compile);
    const bounds = bindScalar(extent, compile);
    return {
        name: "displace1d",
        parameters: [
            ...new Set([
                ...lengthValue.parameters,
                ...factor.parameters,
                ...bounds.parameters,
            ]),
        ],
        run(table, values) {
            const size = lengthValue.read(values);
            const multiplier = factor.read(values);
            const extent = bounds.read(values);
            validatePlacementParameters(size, multiplier, extent);
            return table.map((facet) => {
                const source = facet.blocks.map(separateRepeatedRows);
                const count = source.reduce(
                    (sum, block) => sum + rowCount(block),
                    0
                );
                const positions = readPlacementValues(
                    source,
                    count,
                    position,
                    multiplier
                );
                const lengths = lengthField
                    ? readPlacementValues(source, count, lengthField)
                    : size;
                const offsets = solveDisplacement(
                    positions,
                    lengths,
                    scalePlacementExtent(extent, multiplier),
                    new Float64Array(positions.length)
                );

                let offset = 0;
                const blocks = source.map((block) => {
                    const next = offset + rowCount(block);
                    let column;
                    if (block.selection) {
                        column = new Array(block.length);
                        for (let i = 0; i < block.selection.length; i++)
                            column[block.selection[i]] = offsets[offset + i];
                    } else {
                        column = offsets.subarray(offset, next);
                        markDenseColumn(column);
                    }
                    offset = next;
                    return {
                        ...block,
                        columns: { ...block.columns, [as]: column },
                    };
                });
                return { ...facet, blocks };
            });
        },
    };
}

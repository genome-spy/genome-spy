import { bindBlockRowField } from "../blockRows.js";
import { fieldPath } from "../fields.js";
import { bindScalar } from "../expressions/scalar.js";
import {
    scalePlacementExtent,
    solveDisplacement,
    validatePlacementParameters,
} from "../kernels/displace1dSolver.js";
import { layoutRows } from "./layoutRows.js";

/** @param {import("../../../spec/transform.js").Displace1DParams} spec @param {import("../expressions/scalar.js").ExpressionCompiler} [compile] @param {import("../fields.js").LocateField} [locate] @returns {import("../graph.js").Operator} */
export function createDisplace1D(
    { pos, length, positionFactor = 1, extent, as = "displacement" },
    compile,
    locate = fieldPath
) {
    const position = bindBlockRowField(locate(pos, "pos"));
    const lengthField =
        typeof length === "string"
            ? bindBlockRowField(locate(length, "length"))
            : undefined;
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
                const layout = layoutRows(facet.blocks, [as]);
                const positions = Float64Array.from(
                    layout.rows,
                    (row) => position(row) * multiplier
                );
                const lengths = lengthField
                    ? Float64Array.from(layout.rows, lengthField)
                    : size;
                const offsets = solveDisplacement(
                    positions,
                    lengths,
                    scalePlacementExtent(extent, multiplier),
                    new Float64Array(positions.length)
                );
                for (let i = 0; i < layout.rows.length; i++)
                    layout.write(layout.rows[i], 0, offsets[i]);
                return { ...facet, blocks: layout.blocks() };
            });
        },
    };
}

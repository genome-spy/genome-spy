import { toCoordinate } from "../../../utils/coordinate.js";
import { mapFacetColumns } from "../facetColumns.js";
import { fieldPath } from "../fields.js";
import { bindScalar } from "../expressions/scalar.js";
import {
    scalePlacementExtent,
    solveDisplacement,
    validatePlacementParameters,
} from "../kernels/displace1dSolver.js";

/** @param {import("../../../spec/transform.js").Displace1DParams} spec @param {import("../expressions/scalar.js").ExpressionCompiler} [compile] @param {import("../fields.js").LocateField} [locate] @returns {import("../operator.js").Operator} */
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
            const scaledExtent = scalePlacementExtent(extent, multiplier);
            return mapFacetColumns(table, (count, numeric) => ({
                [as]: solveDisplacement(
                    numeric(
                        position,
                        (value) => toCoordinate(value) * multiplier
                    ),
                    lengthField ? numeric(lengthField, toCoordinate) : size,
                    scaledExtent,
                    new Float64Array(count)
                ),
            }));
        },
    };
}

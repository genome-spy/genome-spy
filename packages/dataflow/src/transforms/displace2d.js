import { bindBlockRowField } from "../blockRows.js";
import { fieldPath } from "../fields.js";
import { bindScalar } from "../expressions/scalar.js";
import { Displace2DConstraintSolver } from "../kernels/displace2dConstraintSolver.js";
import {
    createDisplace2DViewport,
    validateAnimationHalfLife,
    validateDisplace2DKey,
} from "../kernels/displace2dGeometry.js";
import { layoutRows } from "./layoutRows.js";

/** @typedef {import("../expressions/scalar.js").ExpressionCompiler} ExpressionCompiler */
/** @typedef {import("../blockRows.js").BlockRow} BlockRow */

/** @param {string | number | {expr: string}} value @param {ExpressionCompiler} [compile] */
function dimension(value, compile) {
    if (typeof value === "string") {
        const read = bindBlockRowField(fieldPath(value));
        return { parameters: /** @type {string[]} */ ([]), bind: () => read };
    }
    const scalar = bindScalar(value, compile);
    return {
        parameters: scalar.parameters,
        bind: (/** @type {import("../graph.js").Values} */ values) => {
            const size = scalar.read(values);
            return (/** @type {BlockRow} */ _row) => size;
        },
    };
}

/** @param {import("../../../core/src/spec/transform.js").Displace2DParams} spec @param {ExpressionCompiler} [compile] @param {string} [viewportInput] @returns {import("../graph.js").Operator} */
export function createDisplace2D(
    {
        x,
        y,
        key,
        width,
        height,
        anchorWidth = 0,
        anchorHeight = 0,
        animationHalfLife = 120,
        as = ["xDisplacement", "yDisplacement"],
    },
    compile,
    viewportInput = "viewport"
) {
    if (key && as.includes(key))
        throw new Error("displace2d output must preserve the key.");
    const readX = bindBlockRowField(fieldPath(x));
    const readY = bindBlockRowField(fieldPath(y));
    const readKey = key && bindBlockRowField(fieldPath(key));
    const animation = bindScalar(animationHalfLife, compile);
    const sizes = [width, height, anchorWidth, anchorHeight].map((value) =>
        dimension(value, compile)
    );
    return {
        name: "displace2d",
        parameters: Array.from(
            new Set([
                viewportInput,
                ...animation.parameters,
                ...sizes.flatMap(({ parameters }) => parameters),
            ])
        ),
        run(table, values) {
            validateAnimationHalfLife(animation.read(values));
            const viewport =
                /** @type {import("../kernels/displace2dGeometry.js").DisplaceViewport | undefined} */ (
                    values[viewportInput]
                );
            const geometry =
                viewport?.xAxisLength && viewport.yAxisLength
                    ? createDisplace2DViewport(viewport)
                    : undefined;
            const [width, height, anchorWidth, anchorHeight] = sizes.map(
                (size) => size.bind(values)
            );
            return table.map((facet) => {
                const layout = layoutRows(facet.blocks, as);
                const seen = new Set();
                /** @type {(import("../kernels/displace2dConstraintSolver.js").ConstraintItem & {row: BlockRow})[]} */
                const items = [];
                for (const row of layout.rows) {
                    layout.write(row, 0, 0);
                    layout.write(row, 1, 0);
                    if (!geometry) continue;
                    if (readKey) {
                        const key = readKey(row);
                        validateDisplace2DKey(key);
                        if (seen.has(key))
                            throw new Error(
                                `displace2d key must be unique: ${key}`
                            );
                        seen.add(key);
                    }
                    const x = geometry.x(readX(row));
                    const y = geometry.y(readY(row));
                    if (geometry.contains(x, y))
                        items.push({
                            row,
                            x,
                            y,
                            anchorX: x,
                            anchorY: y,
                            width: width(row),
                            height: height(row),
                            anchorWidth: anchorWidth(row),
                            anchorHeight: anchorHeight(row),
                            priority: items.length,
                        });
                }
                if (items.length)
                    new Displace2DConstraintSolver(
                        items,
                        [0, viewport.xAxisLength],
                        [0, viewport.yAxisLength]
                    ).solve();
                for (const item of items) {
                    layout.write(item.row, 0, item.x - item.anchorX);
                    layout.write(item.row, 1, item.y - item.anchorY);
                }
                return { ...facet, blocks: layout.blocks() };
            });
        },
    };
}

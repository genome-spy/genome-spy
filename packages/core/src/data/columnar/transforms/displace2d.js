import { bindBlockRowField, blockRows } from "../blockRows.js";
import { fieldPath } from "../fields.js";
import { bindScalar } from "../expressions/scalar.js";
import {
    advanceDisplace2DFrame,
    DEFAULT_ANIMATION_HALF_LIFE,
    displace2DFrameInterval,
    prepareDisplace2DItem,
    prepareDisplace2DSolver,
} from "../kernels/displace2dMotion.js";
import {
    createDisplace2DViewport,
    validateAnimationHalfLife,
    validateDisplace2DKey,
} from "../kernels/displace2dGeometry.js";
import { layoutRows } from "./layoutRows.js";

/** @typedef {import("../expressions/scalar.js").ExpressionCompiler} ExpressionCompiler */
/** @typedef {import("../blockRows.js").BlockRow} BlockRow */
/** @typedef {import("../block.js").Table} Table */
/** @typedef {import("../graph.js").Values} Values */
/** @typedef {import("../kernels/displace2dGeometry.js").DisplaceViewport} Viewport */
/** @typedef {import("../kernels/displace2dMotion.js").PlacementItem & { index: number }} Item */
/** @typedef {import("../kernels/displace2dConstraintSolver.js").Displace2DConstraintSolver<Item>} Solver */

/** @param {string | number | {expr: string}} value @param {string} property @param {import("../fields.js").LocateField} locate @param {ExpressionCompiler} [compile] */
function dimension(value, property, locate, compile) {
    if (typeof value === "string") {
        const read = bindBlockRowField(locate(value, property));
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

/**
 * @param {import("../../../spec/transform.js").Displace2DParams} spec
 * @param {ExpressionCompiler} [compile]
 * @param {string} [viewportInput]
 * @param {string} [frameInput] Host revision submitted after advancing a frame.
 * @param {import("../fields.js").LocateField} [locate]
 * @returns {import("../graph.js").Operator & {advance: (timestamp: number) => boolean, needsFrame: () => boolean}}
 */
export function createDisplace2D(
    {
        x,
        y,
        key,
        width,
        height,
        anchorWidth = 0,
        anchorHeight = 0,
        animationHalfLife = DEFAULT_ANIMATION_HALF_LIFE,
        as = ["xDisplacement", "yDisplacement"],
    },
    compile,
    viewportInput = "viewport",
    frameInput,
    locate = fieldPath
) {
    if (key && as.includes(key))
        throw new Error("displace2d output must preserve the key.");
    const readX = bindBlockRowField(locate(x, "x"));
    const readY = bindBlockRowField(locate(y, "y"));
    const readKey = key && bindBlockRowField(locate(key, "key"));
    const animation = bindScalar(animationHalfLife, compile);
    const sizes = Object.entries({
        width,
        height,
        anchorWidth,
        anchorHeight,
    }).map(([property, value]) => dimension(value, property, locate, compile));
    const positionInputs = Array.from(
        new Set([
            viewportInput,
            ...sizes.flatMap(({ parameters }) => parameters),
        ])
    );
    const parameters = Array.from(
        new Set([
            ...positionInputs,
            ...animation.parameters,
            ...(frameInput ? [frameInput] : []),
        ])
    );
    const progressive = !!frameInput;

    /** @type {Table | undefined} */
    let previousInput;
    /** @type {unknown[]} */
    let previousGeometry = [];
    /** @type {unknown} */
    let previousFrame;
    /** @type {Table | undefined} */
    let output;
    /** @type {Map<string | number, Item | undefined>} */
    let states = new Map();
    /** @type {Item[][]} */
    let placements = [];
    /** @type {Solver[]} */
    let solvers = [];
    let halfLife = DEFAULT_ANIMATION_HALF_LIFE;
    let pending = false;
    /** @type {number | undefined} */
    let previousTimestamp;

    /** @param {Table} table @param {Values} values */
    function prepare(table, values) {
        const viewport = /** @type {Viewport | undefined} */ (
            values[viewportInput]
        );
        if (!viewport?.xAxisLength || !viewport.yAxisLength) {
            placements = [];
            solvers = [];
            pending = false;
            return;
        }

        const geometry = createDisplace2DViewport(viewport);
        const [width, height, anchorWidth, anchorHeight] = sizes.map((size) =>
            size.bind(values)
        );
        const retain = progressive && (readKey || table === previousInput);
        /** @type {Map<string | number, Item | undefined>} */
        const nextStates = new Map();
        /** @type {Solver[]} */
        const nextSolvers = [];
        let logicalIndex = 0;
        const nextPlacements = table.map((facet) => {
            /** @type {Item[]} */
            const items = [];
            let index = 0;
            let initialized = false;
            let retained = false;
            for (const row of blockRows(facet.blocks)) {
                const rowIndex = index++;
                const id = readKey ? readKey(row) : logicalIndex;
                logicalIndex++;
                if (readKey) {
                    validateDisplace2DKey(id);
                    if (nextStates.has(id))
                        throw new Error(`displace2d key must be unique: ${id}`);
                }
                const previous = retain ? states.get(id) : undefined;
                if (readKey) nextStates.set(id, previous);
                const x = readX(row);
                const y = readY(row);
                const anchorX = geometry.x(x, y);
                const anchorY = geometry.y(x, y);
                if (!geometry.contains(anchorX, anchorY)) continue;

                retained ||= !!previous;
                initialized ||= !previous;
                const item = prepareDisplace2DItem(
                    {
                        index: rowIndex,
                        anchorX,
                        anchorY,
                        width: width(row),
                        height: height(row),
                        anchorWidth: anchorWidth(row),
                        anchorHeight: anchorHeight(row),
                        priority: items.length,
                    },
                    previous
                );
                if (progressive) nextStates.set(id, item);
                items.push(item);
            }
            if (items.length) {
                const solver = prepareDisplace2DSolver(
                    items,
                    viewport.xAxisLength,
                    viewport.yAxisLength,
                    progressive,
                    retained,
                    initialized
                );
                if (progressive) nextSolvers.push(solver);
            }
            return items;
        });
        states = nextStates;
        placements = nextPlacements;
        solvers = nextSolvers;
        pending = solvers.length > 0;
        if (!pending) previousTimestamp = undefined;
    }

    return {
        name: "displace2d",
        parameters,
        needsFrame: () => pending,
        advance(timestamp) {
            if (!pending) return false;
            const elapsed = displace2DFrameInterval(
                timestamp,
                previousTimestamp
            );
            const frame = advanceDisplace2DFrame(solvers, elapsed, halfLife);
            pending = frame.pending;
            previousTimestamp = pending ? timestamp : undefined;
            return frame.changed;
        },
        run(table, values) {
            halfLife = validateAnimationHalfLife(animation.read(values));
            const frame = frameInput && values[frameInput];
            if (
                table !== previousInput ||
                positionInputs.some(
                    (name, i) => !Object.is(values[name], previousGeometry[i])
                )
            ) {
                prepare(table, values);
                previousInput = table;
                previousGeometry = positionInputs.map((name) => values[name]);
            } else if (output && frame === previousFrame) {
                return output;
            }

            previousFrame = frame;
            output = table.map((facet, index) => {
                const layout = layoutRows(facet.blocks, as);
                for (const row of layout.rows) {
                    layout.write(row, 0, 0);
                    layout.write(row, 1, 0);
                }
                for (const item of placements[index] ?? []) {
                    const row = layout.rows[item.index];
                    layout.write(
                        row,
                        0,
                        (progressive ? item.displayX : item.x) - item.anchorX
                    );
                    layout.write(
                        row,
                        1,
                        (progressive ? item.displayY : item.y) - item.anchorY
                    );
                }
                return { ...facet, blocks: layout.blocks() };
            });
            return output;
        },
    };
}

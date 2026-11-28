import { Displace2DConstraintSolver } from "./displace2dConstraintSolver.js";
import { validateAnimationHalfLife } from "./displace2dGeometry.js";

const FRAME_BUDGET = 4;
const INITIAL_STEPS = 2;
const MAX_STEPS_PER_FRAME = 64;
const MAX_DISPLAY_SPEED = 600;
const DISPLAY_EPSILON = 0.05;
const DEFAULT_FRAME_INTERVAL = 1000 / 60;
export const DEFAULT_ANIMATION_HALF_LIFE = 120;

/** @typedef {import("./displace2dConstraintSolver.js").ConstraintItem & {displayX: number, displayY: number}} PlacementItem */

/**
 * @template {Omit<import("./displace2dConstraintSolver.js").ConstraintItem, "x" | "y">} Geometry
 * @param {Geometry} geometry
 * @param {PlacementItem | undefined} previous
 */
export function prepareDisplace2DItem(geometry, previous) {
    const { anchorX, anchorY } = geometry;
    if (!previous) {
        return {
            ...geometry,
            x: anchorX,
            y: anchorY,
            displayX: anchorX,
            displayY: anchorY,
        };
    }
    const dx = anchorX - previous.anchorX;
    const dy = anchorY - previous.anchorY;
    return {
        ...geometry,
        x: previous.x + dx,
        y: previous.y + dy,
        displayX: previous.displayX + dx,
        displayY: previous.displayY + dy,
    };
}

/**
 * @template {PlacementItem} Item
 * @param {Item[]} items
 * @param {number} width
 * @param {number} height
 * @param {boolean} progressive
 * @param {boolean} retained
 * @param {boolean} initialized
 */
export function prepareDisplace2DSolver(
    items,
    width,
    height,
    progressive,
    retained,
    initialized
) {
    const solver = new Displace2DConstraintSolver(
        items,
        [0, width],
        [0, height]
    );
    if (progressive) {
        if (retained) solver.compactTowardAnchors();
        if (initialized) {
            for (let i = 0; i < INITIAL_STEPS; i++) solver.step();
        }
    } else {
        solver.solve();
    }
    return solver;
}

/** @param {number} timestamp @param {number | undefined} previous */
export function displace2DFrameInterval(timestamp, previous) {
    return Math.min(
        50,
        Math.max(
            1,
            previous === undefined
                ? DEFAULT_FRAME_INTERVAL
                : timestamp - previous
        )
    );
}

/**
 * @param {readonly Displace2DConstraintSolver<PlacementItem>[]} solvers
 * @param {number} elapsed
 * @param {number} halfLife
 */
export function advanceDisplace2DFrame(solvers, elapsed, halfLife) {
    const start = performance.now();
    let active = false;
    for (let i = 0; i < MAX_STEPS_PER_FRAME; i++) {
        active = false;
        for (const solver of solvers) {
            if (solver.active) solver.step();
            active ||= solver.active;
        }
        if (!active || performance.now() - start >= FRAME_BUDGET) break;
    }

    const alpha = 1 - 2 ** (-elapsed / validateAnimationHalfLife(halfLife));
    const maxStep = (MAX_DISPLAY_SPEED * elapsed) / 1000;
    let changed = false;
    let pending = false;
    for (const { items } of solvers) {
        for (const item of items) {
            const dx = item.x - item.displayX;
            const dy = item.y - item.displayY;
            if (dx !== 0) item.displayX += displayStep(dx, alpha, maxStep);
            if (dy !== 0) item.displayY += displayStep(dy, alpha, maxStep);
            changed ||= dx !== 0 || dy !== 0;
            pending ||=
                Math.abs(item.x - item.displayX) > DISPLAY_EPSILON ||
                Math.abs(item.y - item.displayY) > DISPLAY_EPSILON;
        }
    }
    return { changed, pending: active || pending };
}

/** @param {number} distance @param {number} alpha @param {number} maxStep */
function displayStep(distance, alpha, maxStep) {
    return Math.abs(distance) <= DISPLAY_EPSILON
        ? distance
        : Math.max(-maxStep, Math.min(maxStep, distance * alpha));
}

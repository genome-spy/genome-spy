import Rectangle from "./rectangle.js";

/** @typedef {import("../../rendering/canvasLayout.js").SettledCanvasLayout} LayoutPass */
/** @typedef {import("./layoutResult.js").default} LayoutResult */
/** @typedef {import("../view.js").default | import("../../marks/mark.js").default} Owner */
/** @typedef {{ weight: number, start?: number }} Clock */
/** @typedef {{ rect: Rectangle, kind?: number, displayed: Rectangle }} Slot */
/**
 * @typedef {{
 *   slots: Slot[],
 *   valid: boolean,
 *   wrappers: Map<Rectangle, {from: Rectangle, wrapper: Rectangle}>
 * }} Match
 */

const DURATION = 220;

/** Presents materialized screen bounds between completed layouts. */
export default class LayoutMotion {
    requested = false;

    /** @type {LayoutPass | undefined} */
    #painted;

    /** @type {Clock | undefined} */
    #clock;

    /** @type {MediaQueryList | undefined} */
    #reducedMotion;

    /** @param {import("../../utils/animator.js").default} animator */
    constructor(animator) {
        this.animator = animator;
    }

    get active() {
        return !!this.#clock;
    }

    get minimumCanvasHeight() {
        return (this.requested || this.#clock?.weight > 0) &&
            this.#enabled &&
            this.#painted?.canvasSize.contentHeight !== undefined
            ? this.#painted.canvasSize.height
            : 0;
    }

    /** @param {LayoutPass | undefined} pass */
    painted(pass) {
        this.#painted = pass;
        if (!this.#clock) return;
        if (!this.#clock.weight) this.#clock = undefined;
    }

    /** Sample the previous placement before arrangement replaces App inputs. */
    beginLayout() {
        if (!this.requested && !this.active) return;
        const previous = this.#painted;
        const requested = this.requested;
        this.requested = false;
        const clock = this.#clock;
        const before =
            previous &&
            this.#enabled &&
            previous.layoutResult.present(() =>
                collectBounds(previous.layoutResult)
            );

        /** @param {LayoutPass} pass */
        return (pass) => {
            this.#clock = undefined;
            const contentSized =
                previous?.canvasSize.contentHeight !== undefined &&
                pass.canvasSize.contentHeight !== undefined;
            if (
                !before ||
                previous.screenDpr !== pass.screenDpr ||
                previous.canvasSize.width !== pass.canvasSize.width ||
                (!contentSized &&
                    (previous.canvasSize.height !== pass.canvasSize.height ||
                        previous.devicePixelRatio !== pass.devicePixelRatio))
            )
                return;

            const next = { weight: clock?.weight ?? 1, start: clock?.start };
            if (!next.weight) return;
            let initialWeight = next.weight;
            let targetChanged = false;
            pass.layoutResult.present(() =>
                pass.layoutResult.mapMotionBounds((owner, rect, kind) => {
                    const match = before.get(owner);
                    const slot = match?.slots.pop();
                    if (!slot || slot.kind !== kind) {
                        if (match) match.valid = false;
                        targetChanged = true;
                        return rect;
                    }
                    targetChanged ||= !slot.rect.equals(rect);
                    const target = rect.presented();
                    const from = slot.displayed;
                    if (from.equals(target)) return rect;
                    const cached = match.wrappers.get(rect);
                    if (cached?.from.equals(from)) return cached.wrapper;

                    const x = from.x - target.x;
                    const y = from.y - target.y;
                    const width = from.width - target.width;
                    const height = from.height - target.height;
                    const wrapper = Rectangle.fromPresentation((out) => {
                        const base = rect.presented();
                        const weight = match.valid
                            ? next.weight / initialWeight
                            : 0;
                        out.x = base.x + x * weight;
                        out.y = base.y + y * weight;
                        out.width = base.width + width * weight;
                        out.height = base.height + height * weight;
                    }, rect);
                    match.wrappers.set(rect, { from, wrapper });
                    return wrapper;
                }, true)
            );
            for (const match of before.values()) {
                if (match.slots.length) {
                    match.valid = false;
                    targetChanged = true;
                }
                if (match.valid && match.wrappers.size) this.#clock = next;
                match.wrappers.clear();
            }
            if (requested && targetChanged) {
                next.start = undefined;
                next.weight = initialWeight = 1;
            }
            if (this.#clock) this.animator.requestRender();
        };
    }

    get #enabled() {
        this.#reducedMotion ??= globalThis.matchMedia?.(
            "(prefers-reduced-motion: reduce)"
        );
        return (
            this.animator.transitionsEnabled && !this.#reducedMotion?.matches
        );
    }

    /**
     * @param {number | undefined} timestamp
     * @returns {boolean} Whether the reserved canvas can shrink before paint.
     */
    advance(timestamp) {
        const clock = this.#clock;
        if (!clock || timestamp === undefined) return false;
        clock.start ??= timestamp;
        clock.weight = this.#enabled
            ? Math.max(0, 1 - (timestamp - clock.start) / DURATION) ** 3
            : 0;
        if (clock.weight) this.animator.requestRender();
        const canvasSize = this.#painted?.canvasSize;
        return !clock.weight && canvasSize?.height > canvasSize?.contentHeight;
    }
}

/** @param {LayoutResult} result */
function collectBounds(result) {
    /** @type {Map<Owner, Match>} */
    const matches = new Map();
    result.mapMotionBounds((owner, rect, kind) => {
        let match = matches.get(owner);
        if (!match) {
            match = { slots: [], valid: true, wrappers: new Map() };
            matches.set(owner, match);
        }
        match.slots.push({ rect, kind, displayed: rect.snapshot() });
        return rect;
    });
    for (const match of matches.values()) match.slots.reverse();
    return matches;
}

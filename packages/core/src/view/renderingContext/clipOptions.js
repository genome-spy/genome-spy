/** @type {WeakMap<import("../../types/rendering.js").ClipOptions, import("../../types/rendering.js").ClipOptions>} */
const presentedClips = new WeakMap();

/**
 * Resolves the rectangle of a clip for immediate consumption.
 * @param {import("../../types/rendering.js").ClipOptions | undefined} clip
 */
export function presentClip(clip) {
    if (!clip) return;
    const rect = clip.rect.presented();
    if (rect === clip.rect) return clip;
    let presented = presentedClips.get(clip);
    if (!presented) {
        presented = { ...clip, rect };
        presentedClips.set(clip, presented);
    }
    return presented;
}

/**
 * @param {import("../../types/rendering.js").RenderingOptions} options
 * @returns {import("../../types/rendering.js").ClipOptions | undefined}
 */
export function normalizeClipOptions(options) {
    if (options.clip) {
        return options.clip;
    } else if (options.clipRect) {
        return {
            rect: options.clipRect,
            clipX: true,
            clipY: true,
        };
    } else {
        return undefined;
    }
}

/**
 * @param {import("../../types/rendering.js").ClipOptions | undefined} a
 * @param {import("../../types/rendering.js").ClipOptions | undefined} b
 * @returns {boolean}
 */
export function clipOptionsEqual(a, b) {
    if (a === b) {
        return true;
    } else if (!a || !b) {
        return false;
    } else {
        return (
            a.clipX === b.clipX &&
            a.clipY === b.clipY &&
            a.rect.sharesPresentation(b.rect)
        );
    }
}

/**
 * @param {import("../layout/rectangle.js").default} rect
 * @param {boolean} clipX
 * @param {boolean} clipY
 * @returns {import("../../types/rendering.js").ClipOptions | undefined}
 */
export function createClipOptions(rect, clipX, clipY) {
    return clipX || clipY ? { rect, clipX, clipY } : undefined;
}

/**
 * @param {import("../layout/rectangle.js").default} coords
 * @param {import("../../types/rendering.js").ClipOptions | undefined} clip
 * @returns {import("../layout/rectangle.js").default}
 */
export function clipCoords(coords, clip) {
    if (!clip) {
        return coords;
    } else if (clip.clipX && clip.clipY) {
        return coords.intersect(clip.rect);
    } else if (clip.clipX) {
        return coords.intersectX(clip.rect);
    } else if (clip.clipY) {
        return coords.intersectY(clip.rect);
    } else {
        return coords;
    }
}

/**
 * Retain the unclipped placement for bounds queries during motion.
 * @type {WeakMap<import("../layout/rectangle.js").default, {coords: import("../layout/rectangle.js").default, clip: import("../../types/rendering.js").ClipOptions}>}
 */
export const viewBoundsSources = new WeakMap();

/**
 * @param {import("../layout/rectangle.js").default} coords
 * @param {import("../../types/rendering.js").ClipOptions | undefined} clip
 */
export function clipViewBounds(coords, clip) {
    const bounds = clipCoords(coords, clip);
    if (bounds !== coords) viewBoundsSources.set(bounds, { coords, clip });
    return bounds;
}

/**
 * @param {import("../../types/rendering.js").ClipOptions | undefined} current
 * @param {import("../../types/rendering.js").ClipOptions | undefined} next
 * @param {boolean} [trackIntersection]
 * @returns {import("../../types/rendering.js").ClipOptions | undefined}
 */
export function combineClipOptions(current, next, trackIntersection = true) {
    if (!current) {
        return next;
    } else if (!next) {
        return current;
    }

    const clipX = current.clipX || next.clipX;
    const clipY = current.clipY || next.clipY;
    const xRect =
        current.clipX && next.clipX
            ? current.rect.intersectX(next.rect)
            : next.clipX
              ? next.rect
              : current.rect;
    const yRect =
        current.clipY && next.clipY
            ? current.rect.intersectY(next.rect)
            : next.clipY
              ? next.rect
              : current.rect;

    return {
        rect: xRect.withVerticalSpan(yRect),
        clipX,
        clipY,
        ...(trackIntersection && { intersection: [current, next] }),
    };
}

/**
 * Map the operands of an intersection while keeping the ordinary clip shape.
 * @param {import("../../types/rendering.js").ClipOptions} clip
 * @param {(clip: import("../../types/rendering.js").ClipOptions) => import("../../view/layout/rectangle.js").default} map
 * @returns {import("../../types/rendering.js").ClipOptions}
 */
export function mapClipBounds(clip, map) {
    if (clip.intersection) {
        const [a, b] = clip.intersection;
        const left = mapClipBounds(a, map);
        const right = mapClipBounds(b, map);
        return left === a && right === b
            ? clip
            : combineClipOptions(left, right);
    }
    const rect = map(clip);
    return rect === clip.rect ? clip : { ...clip, rect };
}

/**
 * @param {import("../../spec/mark.js").MarkProps["clip"]} clip
 * @param {import("../layout/rectangle.js").default} coords
 * @returns {import("../../types/rendering.js").ClipOptions | undefined}
 */
export function createSelfClipOptions(clip, coords) {
    if (clip === true) {
        return createClipOptions(coords, true, true);
    } else if (clip === "x") {
        return createClipOptions(coords, true, false);
    } else if (clip === "y") {
        return createClipOptions(coords, false, true);
    } else {
        return undefined;
    }
}

/**
 * Summarizes explicit mark clipping: guaranteed directions, whether all marks
 * clip both directions, and whether any mark clips either direction. Empty
 * views guarantee no direction, with `all: true` and `any: false`.
 *
 * @param {import("../view.js").default} view
 */
export function getViewClipFlags(view) {
    let hasMarks = false;
    let clipX = true;
    let clipY = true;
    let any = false;
    view.visit((descendant) => {
        const mark =
            /** @type {{mark?: import("../../marks/mark.js").default}} */ (
                descendant
            ).mark;
        if (mark) {
            hasMarks = true;
            const clip = mark.properties.clip;
            clipX &&= clip === true || clip === "x";
            clipY &&= clip === true || clip === "y";
            any ||= clip === true || clip === "x" || clip === "y";
        }
    });

    return {
        clipX: hasMarks && clipX,
        clipY: hasMarks && clipY,
        all: clipX && clipY,
        any,
    };
}

/**
 * @param {import("../../types/rendering.js").ClipOptions | undefined} inheritedClip
 * @param {import("../../spec/mark.js").MarkProps["clip"]} markClip
 * @param {import("../layout/rectangle.js").default} coords
 * @returns {import("../../types/rendering.js").ClipOptions | undefined}
 */
export function prepareMarkClipOptionsFromClip(
    inheritedClip,
    markClip,
    coords
) {
    if (markClip === "never") {
        return undefined;
    } else {
        return combineClipOptions(
            inheritedClip,
            createSelfClipOptions(markClip, coords),
            false
        );
    }
}

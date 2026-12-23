/**
 * @param {import("../types/selectionTypes.js").Selection} selection
 * @returns {selection is import("../types/selectionTypes.js").IntervalSelection}
 */
export function isIntervalSelection(selection) {
    return selection.type === "interval";
}

/**
 * @param {import("../types/selectionTypes.js").Selection} selection
 * @returns {selection is import("../types/selectionTypes.js").SinglePointSelection}
 */
export function isSinglePointSelection(selection) {
    return selection.type === "single";
}

/**
 * @param {import("../types/selectionTypes.js").Selection} selection
 * @returns {selection is import("../types/selectionTypes.js").MultiPointSelection}
 */
export function isMultiPointSelection(selection) {
    return selection.type === "multi";
}

/**
 * @param {import("../types/selectionTypes.js").Selection} selection
 * @returns {selection is import("../types/selectionTypes.js").CategoryPointSelection}
 */
export function isCategorySelection(selection) {
    return selection.type === "categories";
}

/**
 * Internal records in membership order for snapshots and key serialization.
 * @param {import("../types/selectionTypes.js").SinglePointSelection | import("../types/selectionTypes.js").MultiPointSelection} selection
 */
export function pointSelectionRecords(selection) {
    if (isMultiPointSelection(selection)) return selection.data.values();
    if (isSinglePointSelection(selection))
        return selection.datum ? [selection.datum] : [];
    throw new Error("Expected a record point selection.");
}

/**
 * Returns whether a selection contributes membership to a union. This is
 * deliberately based on selection state, avoiding a row scan when all members
 * are empty.
 *
 * @param {import("../types/selectionTypes.js").Selection} selection
 * @returns {boolean}
 */
export function isSelectionActive(selection) {
    if (isSinglePointSelection(selection)) {
        return selection.uniqueId != null;
    }
    if (isMultiPointSelection(selection)) {
        return selection.data.size > 0;
    }
    if (isCategorySelection(selection)) {
        return selection.values.size > 0;
    }
    if (isIntervalSelection(selection)) {
        return isActiveIntervalSelection(selection);
    }
    throw new Error("Unsupported selection value.");
}

/**
 * @param {import("../types/selectionTypes.js").IntervalSelection} selection
 */
export function isActiveIntervalSelection(selection) {
    return Object.values(selection.intervals).some(
        (interval) => interval && interval.length === 2
    );
}

/** @param {string} channel @returns {channel is import("../spec/parameter.js").GradientSelectionChannel} */
export function isGradientSelectionChannel(channel) {
    return channel === "color" || channel === "fill" || channel === "stroke";
}

import { isSelectionParameter } from "../paramRuntime/paramUtils.js";
import {
    asSelectionConfig,
    isIntervalSelection,
    isIntervalSelectionConfig,
} from "../selection/selection.js";

/** @typedef {import("./domainPlanner.js").SelectionDomainLinkInfo} SelectionDomainLink */

/**
 * Returns an interval selection when the value exists and is of the correct
 * type. Missing values are treated as empty so selection-linked domains can
 * initialize before a pushed outer selection has been seeded.
 *
 * @param {import("../paramRuntime/viewParamRuntime.js").default} runtime
 * @param {string} paramName
 * @returns {import("../types/selectionTypes.js").IntervalSelection | undefined}
 */
export function readIntervalSelection(runtime, paramName) {
    const selection = runtime.getValue(paramName);
    if (!selection) {
        return;
    }

    if (!isIntervalSelection(selection)) {
        throw new Error(
            `Selection domain parameter "${paramName}" must be an interval selection.`
        );
    }

    return selection;
}

/** @param {SelectionDomainLink} [link] */
export function readLinkedSelection(link) {
    return link && readIntervalSelection(link.runtime, link.param);
}

/**
 * @param {import("../view/view.js").default} view
 * @param {SelectionDomainLink} link
 */
function getMatchingIntervalSelection(view, link) {
    const config = view.paramRuntime.paramConfigs.get(link.param);
    if (!config || !isSelectionParameter(config)) return;

    const select = asSelectionConfig(config.select);
    if (
        isIntervalSelectionConfig(select) &&
        select.encodings?.includes(link.encoding) &&
        view.paramRuntime.findRuntimeForParam(link.param) === link.runtime
    ) {
        return config;
    }
}

/**
 * @param {import("../view/view.js").default} root
 * @param {SelectionDomainLink} link
 */
export function hasPersistentIntervalSelection(root, link) {
    let persist = false;
    root.visit((view) => {
        const config = getMatchingIntervalSelection(view, link);
        if (config && config.persist !== false) persist = true;
    });
    return persist;
}

/**
 * @param {import("../view/view.js").default} view
 * @param {SelectionDomainLink} link
 */
export function hasIntervalSelectionBindingInScope(view, link) {
    const ancestors = new Set([
        ...view.getLayoutAncestors(),
        ...view.getDataAncestors(),
    ]);
    return ancestors
        .values()
        .some((ancestor) => getMatchingIntervalSelection(ancestor, link));
}

/**
 * @param {number[]} interval
 * @param {number[]} zoomExtent
 * @param {{ roundToIntegers?: boolean }} [options]
 * @returns {[number, number] | undefined}
 */
export function normalizeIntervalForSelection(
    interval,
    zoomExtent,
    options = {}
) {
    if (!interval || interval.length !== 2) {
        return;
    }

    const a = Number(interval[0]);
    const b = Number(interval[1]);
    if (!Number.isFinite(a) || !Number.isFinite(b)) {
        return;
    }

    let min = Math.min(a, b);
    let max = Math.max(a, b);

    min = Math.max(zoomExtent[0], min);
    max = Math.min(zoomExtent[1], max);

    if (min > max) {
        return;
    }

    if (options.roundToIntegers) {
        // Half-integer band centers are the threshold for snapping each edge.
        min = Math.round(min);
        max = Math.round(max);
        min = Math.max(zoomExtent[0], min);
        max = Math.min(zoomExtent[1], max);
        if (min > max) {
            return;
        }
    }

    return [min, max];
}

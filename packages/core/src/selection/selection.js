import { splitAccessPath } from "vega-util";
import { UNIQUE_ID_KEY } from "../data/columnar/kernels/identifierAllocator.js";
import {
    getSecondaryChannel,
    isPrimaryPositionalChannel,
    isRibbonEndChannel,
} from "../encoder/channels.js";
import { validateParameterName } from "../paramRuntime/parameterName.js";
import { field } from "../utils/field.js";
import { asEventConfig } from "../utils/asEventConfig.js";
import {
    isIntervalSelection,
    pointSelectionRecords,
    isSinglePointSelection,
    isMultiPointSelection,
    isCategorySelection,
    isSelectionActive,
    isGradientSelectionChannel,
} from "./selectionState.js";
import {
    createCategorySelection,
    testCategorySelection,
} from "./categorySelection.js";

/**
 * @param {import("../data/dataReadout.js").Datum} datum
 * @returns {import("../types/selectionTypes.js").SinglePointSelection}
 */
export function createSinglePointSelection(datum) {
    return {
        type: "single",
        datum,
        uniqueId: datum?.[UNIQUE_ID_KEY],
    };
}

/**
 * @param {import("../data/dataReadout.js").Datum[]} [data]
 * @returns {import("../types/selectionTypes.js").MultiPointSelection}
 */
export function createMultiPointSelection(data) {
    data ??= [];
    return {
        type: "multi",
        data: new Map(data.map((d) => [d[UNIQUE_ID_KEY], d])),
    };
}

/**
 * Returns key tuples for a point selection.
 *
 * @param {import("../types/selectionTypes.js").SinglePointSelection | import("../types/selectionTypes.js").MultiPointSelection} selection
 * @param {string[]} keyFields
 * @returns {import("../spec/channel.js").Scalar[][] | undefined}
 */
export function getPointSelectionKeyTuples(selection, keyFields) {
    if (!keyFields || keyFields.length === 0) {
        return;
    }

    const accessors = keyFields.map((fieldName) => field(fieldName));
    return Array.from(pointSelectionRecords(selection), (datum) =>
        accessors.map((accessor) => accessor(datum))
    );
}

/**
 * Resolves key tuples to a point selection value object without modifying them.
 *
 * @template {readonly import("../spec/channel.js").Scalar[]} T
 *
 * @param {"single" | "multi"} type
 * @param {string[]} keyFields
 * @param {readonly T[]} keyTuples
 * @param {(keyFields: string[], keyTuple: T) => import("../data/dataReadout.js").Datum | undefined} resolveDatum
 * @returns {{ selection: import("../types/selectionTypes.js").SinglePointSelection | import("../types/selectionTypes.js").MultiPointSelection, unresolved: T[] } | undefined}
 */
export function resolvePointSelectionFromKeyTuples(
    type,
    keyFields,
    keyTuples,
    resolveDatum
) {
    if (!keyFields || keyFields.length === 0) {
        return;
    }

    if (type === "single" && keyTuples.length > 1) {
        throw new Error(
            "Single point selections expect at most one key tuple."
        );
    }

    /** @type {import("../data/dataReadout.js").Datum[]} */
    const datums = [];
    /** @type {T[]} */
    const unresolved = [];

    for (const tuple of keyTuples) {
        const datum = resolveDatum(keyFields, tuple);
        if (datum) {
            datums.push(datum);
        } else {
            unresolved.push(tuple);
        }
    }

    const selection =
        type === "single"
            ? createSinglePointSelection(datums[0] ?? null)
            : createMultiPointSelection(datums);

    return { selection, unresolved };
}

/**
 *
 * @param {import("../spec/channel.js").ChannelWithScale[]} channels
 * @returns {import("../types/selectionTypes.js").IntervalSelection}
 */
export function createIntervalSelection(channels) {
    return {
        type: "interval",
        intervals: Object.fromEntries(
            channels.map((c) => [c, /** @type {number[]} */ (null)])
        ),
    };
}

/**
 * Updates the backing data and returns a new instance of the selection object.
 * A new instance is required to trigger reactivity in parameters.
 *
 * @param {import("../types/selectionTypes.js").MultiPointSelection} selection
 * @param {Partial<Record<"add" | "remove" | "toggle", Iterable<import("../data/dataReadout.js").Datum>>>} update
 * @returns {import("../types/selectionTypes.js").MultiPointSelection}
 */
export function updateMultiPointSelection(selection, { add, remove, toggle }) {
    const data = selection.data;

    for (const d of add ?? []) {
        data.set(d[UNIQUE_ID_KEY], d);
    }

    for (const d of remove ?? []) {
        data.delete(d[UNIQUE_ID_KEY]);
    }

    for (const d of toggle ?? []) {
        const id = d[UNIQUE_ID_KEY];
        if (data.has(id)) {
            data.delete(id);
        } else {
            data.set(id, d);
        }
    }

    return {
        type: "multi",
        // Note, the data map is reused for performance reasons.
        data,
    };
}

/** @typedef {Exclude<import("../types/selectionTypes.js").Selection, import("../types/selectionTypes.js").CategoryPointSelection>} ExpressionSelection */

/**
 * Use the initial selection for its shape only. The bounds and active state
 * come from the current parameter value on every evaluation.
 * @param {import("../spec/transform.js").SelectionFilterParams} spec
 * @param {ExpressionSelection} selection
 */
export function selectionFilterOptions(spec, selection) {
    const { param, empty = true, fields = {} } = spec;
    // The typed shortcut indexes columns by literal name.
    const positionalInterval =
        isIntervalSelection(selection) &&
        Object.values(fields).every((field) => {
            if (field == null) return true;
            const path = splitAccessPath(field);
            return path.length === 1 && path[0] === field;
        }) &&
        Object.keys(selection.intervals).every(
            (axis) => (axis === "x" || axis === "y") && fields[axis] != null
        );
    return {
        expr: makeSelectionTestExpression(spec, selection),
        interval: positionalInterval ? spec : undefined,
        acceptsAllRows: empty
            ? (/** @type {Readonly<Record<string, unknown>>} */ values) =>
                  !isSelectionActive(
                      /** @type {ExpressionSelection} */ (values[param])
                  )
            : undefined,
    };
}

/**
 * @param {import("../spec/transform.js").SelectionFilterParams} params
 * @param {ExpressionSelection} selection
 */
function makeSelectionTestExpression(params, selection) {
    const empty = !!(params.empty ?? true);
    const paramName = validateParameterName(params.param);
    const fields = params.fields ?? {};

    if (isSinglePointSelection(selection)) {
        return `${paramName}.uniqueId == null ? ${empty} : ${paramName}.uniqueId === datum[${JSON.stringify(
            UNIQUE_ID_KEY
        )}]`;
    } else if (isMultiPointSelection(selection)) {
        return `${paramName}.data.size == 0 ? ${empty} : mapHasKey(${paramName}.data, datum[${JSON.stringify(
            UNIQUE_ID_KEY
        )}])`;
    } else if (isIntervalSelection(selection)) {
        const channelsInSelection =
            /** @type {import("../spec/channel.js").PrimaryPositionalChannel[]} */ (
                Object.keys(selection.intervals)
            );
        const access = (/** @type {string} */ field) =>
            "datum" +
            splitAccessPath(field)
                .map((part) => "[" + JSON.stringify(part) + "]")
                .join("");
        if (channelsInSelection.some(isGradientSelectionChannel)) {
            const component = channelsInSelection[0];
            if (Object.keys(fields).length !== 1 || !fields[component])
                throw new Error(
                    `Numeric filter fields must map "${component}".`
                );
            const input = access(fields[component]);
            const bounds = `${paramName}.intervals.${component}`;
            return `${bounds} ? (isNumber(${input}) && isFinite(${input}) && ${bounds}[0] < ${bounds}[1] && ${bounds}[0] <= ${input} && ${input} < ${bounds}[1]) : ${empty}`;
        }

        const channels = Object.keys(fields);
        if (channels.some(isRibbonEndChannel)) {
            throw new Error(
                "Interval filter fields can only map x, x2, y and y2."
            );
        }
        const primaryChannelsInConfig = channels.filter(
            isPrimaryPositionalChannel
        );

        if (primaryChannelsInConfig.length === 0) {
            throw new Error(
                "Filtering using interval selections requires at least one primary positional channel in the config! " +
                    JSON.stringify(params)
            );
        }

        if (
            primaryChannelsInConfig.some(
                (c) => !channelsInSelection.includes(c)
            )
        ) {
            throw new Error(
                `Selection channels (${channelsInSelection.join(", ")}) do not match the fields: ${JSON.stringify(params)}!`
            );
        }

        const conditions = channelsInSelection
            .map((channel) => {
                const start = access(fields[channel]);
                const end = access(
                    fields[getSecondaryChannel(channel)] ?? fields[channel]
                );
                const bounds = `${paramName}.intervals.${channel}`;
                // Relational comparisons coerce null and empty strings to zero.
                const valid = (/** @type {string} */ input) =>
                    `${input} != null && ${input} !== ''`;
                const present =
                    start === end
                        ? valid(start)
                        : `${valid(start)} && ${valid(end)}`;
                const overlaps = `${bounds}[0] <= ${end} && ${start} <= ${bounds}[1]`;
                return `(${bounds} ? (${bounds}[0] < ${bounds}[1] && ${overlaps} && ${present}) : ${empty})`;
            })
            .join(" && ");
        return conditions;
    } else {
        throw new Error(
            `Unrecognized selection type : ${JSON.stringify(selection)}`
        );
    }
}

/**
 * @typedef {import("./selectionPredicateTree.js").SelectionPredicateTree} SelectionPredicateInfo
 */

/**
 * @param {Record<string, import("../types/encoder.js").Encoder>} encoders
 * @returns {import("./selectionPredicateTree.js").ResolvedSelectionPredicate[]}
 */
export function collectAppearanceSelections(encoders) {
    const roots = Object.values(encoders).flatMap((encoder) =>
        encoder.branches.flatMap(({ predicate }) =>
            predicate.selection ? [predicate.selection] : []
        )
    );
    const seen = new Set();
    return roots.filter((root) => {
        const key = JSON.stringify(root);
        if (seen.has(key)) {
            return false;
        }
        seen.add(key);
        return true;
    });
}

/** @param {import("../spec/parameter.js").PointSelectionConfig} select */
export function clearPointSelection(select) {
    return select.encodings
        ? createCategorySelection(select.encodings[0])
        : select.toggle
          ? createMultiPointSelection()
          : createSinglePointSelection(null);
}

/**
 * @param {import("../types/selectionTypes.js").Selection} selection
 * @param {string} component
 */
export function selectionValues(selection, component) {
    if (!isCategorySelection(selection)) {
        throw new Error("selectionValues requires a category point selection.");
    }
    if (selection.component !== component) {
        throw new Error(`Undeclared selection component "${component}".`);
    }
    return Array.from(selection.values);
}

/**
 * Tests raw category membership without materializing the selected values.
 *
 * @param {import("../types/selectionTypes.js").Selection} selection
 * @param {string} component
 * @param {unknown} value
 * @returns {boolean}
 */
export function selectionContains(selection, component, value) {
    if (!isCategorySelection(selection)) {
        throw new Error(
            "selectionContains requires a category point selection."
        );
    }
    if (selection.component !== component) {
        throw new Error(`Undeclared selection component "${component}".`);
    }
    return testCategorySelection(selection, value, false);
}

/**
 * @param {import("../types/selectionTypes.js").Selection} selection
 * @param {string} component
 */
export function selectionBounds(selection, component) {
    if (!isIntervalSelection(selection)) {
        throw new Error("selectionBounds requires an interval selection.");
    }
    if (!Object.hasOwn(selection.intervals, component)) {
        throw new Error(`Undeclared selection component "${component}".`);
    }
    const bounds =
        selection.intervals[
            /** @type {import("../spec/parameter.js").IntervalSelectionChannel} */ (
                component
            )
        ];
    return bounds ? bounds.slice() : null;
}

/**
 * @param {import("../spec/parameter.js").SelectionTypeOrConfig} typeOrConfig
 * @param {"legend"} [bind]
 * @returns {import("../spec/parameter.js").SelectionConfig}
 */
export function asSelectionConfig(typeOrConfig, bind) {
    /** @type {import("../spec/parameter.js").SelectionConfig} */
    const config =
        typeof typeOrConfig === "string"
            ? { type: typeOrConfig }
            : { ...typeOrConfig };

    config.on = config.on
        ? asEventConfig(config.on)
        : isPointSelectionConfig(config)
          ? { type: "click" }
          : undefined;

    config.clear =
        config.clear === false ||
        (bind === "legend" && config.type === "point" && config.clear == null)
            ? undefined
            : config.clear === true || config.clear == null
              ? { type: "dblclick" }
              : asEventConfig(config.clear);

    // Set some default
    if (
        isPointSelectionConfig(config) &&
        config.on.type === "click" &&
        config.toggle === undefined
    ) {
        config.toggle = true;
    }

    return config;
}

/**
 * @param {import("../spec/parameter.js").SelectionConfig} config
 * @returns {config is import("../spec/parameter.js").PointSelectionConfig}
 */
export function isPointSelectionConfig(config) {
    return config && config.type == "point";
}

/**
 *
 * @param {import("../spec/parameter.js").SelectionConfig} config
 * @returns {config is import("../spec/parameter.js").IntervalSelectionConfig}
 */
export function isIntervalSelectionConfig(config) {
    return config && config.type == "interval";
}

/**
 * @typedef {import("../types/selectionTypes.js").IntervalSelection} IntervalSelection
 * @typedef {Partial<Record<keyof IntervalSelection["intervals"], number>>} IntervalPoint
 * @param {IntervalSelection} selection
 * @param {IntervalPoint} point
 */
export function selectionContainsPoint(selection, point) {
    return Object.entries(selection.intervals).every(
        ([channel, interval]) =>
            (channel == "x" || channel == "y") &&
            interval &&
            interval[0] < interval[1] &&
            interval[0] <= point[channel] &&
            interval[1] >= point[channel]
    );
}

/** Decode the numeric legend initializer/bookmark boundary, never row values.
 * @param {Record<string, any>} intervals
 */
export function decodeGradientIntervals(intervals) {
    return Object.fromEntries(
        Object.entries(intervals).map(([channel, bounds]) => [
            channel,
            bounds &&
            isGradientSelectionChannel(channel) &&
            bounds[1] === "Infinity"
                ? [bounds[0], Infinity]
                : bounds,
        ])
    );
}

/** Validate logical numeric bounds at API and persistence boundaries.
 * @param {Record<string, any>} intervals
 * @param {import("../spec/parameter.js").GradientSelectionChannel} component
 */
export function validateGradientIntervals(intervals, component) {
    const bounds = intervals?.[component];
    if (
        !intervals ||
        Object.keys(intervals).length !== 1 ||
        bounds === undefined ||
        (bounds !== null &&
            (!Array.isArray(bounds) ||
                bounds.length !== 2 ||
                !Number.isFinite(bounds[0]) ||
                !(Number.isFinite(bounds[1]) || bounds[1] === Infinity) ||
                bounds[0] > bounds[1]))
    ) {
        throw new Error(
            `Interval requires a finite lower and finite or unbounded upper endpoint for "${component}".`
        );
    }
}

export * from "./selectionState.js";
export {
    normalizeSelectionPredicate,
    getSelectionPredicateParams,
} from "./selectionPredicateTree.js";

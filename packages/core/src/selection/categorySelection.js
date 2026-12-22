import { findChannelDefWithScale, isFieldDef } from "../encoder/channelDef.js";
import createIndexer from "../utils/indexer.js";

/** @param {unknown} value @returns {value is import("../spec/channel.js").Scalar} */
export function isCategoryValue(value) {
    return (
        typeof value === "string" ||
        typeof value === "boolean" ||
        (typeof value === "number" && Number.isFinite(value))
    );
}

export function createCategoryIndexer() {
    const index = createIndexer();
    return (/** @type {unknown} */ value) =>
        index(isCategoryValue(value) ? value : null);
}

/**
 * Validates and detaches complete membership before it can be published.
 *
 * @param {import("../spec/parameter.js").CategorySelectionChannel} component
 * @param {Iterable<import("../spec/channel.js").Scalar>} [values]
 * @param {boolean} [multiple]
 * @returns {import("../types/selectionTypes.js").CategoryPointSelection}
 */
export function createCategorySelection(
    component,
    values = [],
    multiple = true
) {
    const membership = new Set(values);
    if (!Array.from(membership).every(isCategoryValue)) {
        throw new Error("Category selections require finite scalar values.");
    }
    if (!multiple && membership.size > 1) {
        throw new Error(
            "Single category selections accept at most one distinct value."
        );
    }
    return { type: "categories", component, values: membership };
}

/**
 * @param {import("../spec/parameter.js").PointSelectionConfig} select
 * @param {readonly (readonly import("../spec/channel.js").Scalar[])[]} tuples
 */
export function categorySelectionFromTuples(select, tuples) {
    if (
        !Array.isArray(tuples) ||
        tuples.some((tuple) => !Array.isArray(tuple) || tuple.length !== 1)
    ) {
        throw new Error(
            "Category tuples must contain exactly one finite scalar value."
        );
    }
    return createCategorySelection(
        select.encodings[0],
        tuples.map((tuple) => tuple[0]),
        !!select.toggle
    );
}

/**
 * @param {import("../types/selectionTypes.js").CategoryPointSelection} selection
 * @param {unknown} value
 * @param {boolean} toggle
 * @returns {import("../types/selectionTypes.js").CategoryPointSelection | undefined}
 */
export function updateCategorySelection(selection, value, toggle) {
    if (!isCategoryValue(value)) {
        return toggle
            ? undefined
            : createCategorySelection(selection.component);
    }
    const values = toggle ? new Set(selection.values) : new Set();
    if (toggle && values.has(value)) {
        values.delete(value);
    } else {
        values.add(value);
    }
    return { ...selection, values };
}

/**
 * @param {import("../types/selectionTypes.js").CategoryPointSelection} selection
 * @param {unknown} value
 * @param {boolean} empty
 */
export function testCategorySelection(selection, value, empty) {
    return selection.values.size === 0
        ? empty
        : isCategoryValue(value) && selection.values.has(value);
}

/**
 * Resolve logical channels through the mark's existing normalization metadata.
 * No rendered color, shape code, or domain position participates in membership.
 *
 * @param {import("../spec/channel.js").Encoding} encoding
 * @param {import("../spec/parameter.js").CategorySelectionChannel} component
 * @param {(channel: import("../spec/channel.js").ChannelWithScale) => import("../types/encoder.js").VegaScale} getScale
 */
export function resolveCategoryInput(encoding, component, getScale) {
    const entries = Object.entries(
        /** @type {Record<string, import("../spec/channel.js").ChannelDef>} */ (
            encoding
        )
    ).map(
        ([input, definition]) =>
            /** @type {const} */ ([input, findChannelDefWithScale(definition)])
    );
    const [input, definition] =
        entries.find(([input]) => input === component) ??
        entries.find(
            ([, definition]) => definition?.resolutionChannel === component
        ) ??
        [];
    if (!isFieldDef(definition)) {
        throw new Error(
            `Category selection input "${component}" must encode a field.`
        );
    }
    const scaleChannel = definition.resolutionChannel ?? component;
    const scale = getScale(scaleChannel);

    // Mirror vega-scale's isDiscrete for built-in scales. This includes
    // bin-ordinal, which is also discretizing. Importing the registry here
    // would pull it into the dataflow worker through selection expressions.
    if (
        !["nominal", "ordinal"].includes(definition.type) ||
        !scale ||
        !["ordinal", "band", "point", "bin-ordinal"].includes(scale.type)
    ) {
        throw new Error(
            `Category selection input "${component}" requires a nominal or ordinal field with a discrete scale.`
        );
    }
    return { input, field: definition.field };
}

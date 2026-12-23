import { getEncodingKeyFields } from "@genome-spy/core/encoder/metadataChannels.js";
import {
    asSelectionConfig,
    isPointSelectionConfig,
} from "@genome-spy/core/selection/selection.js";
import { field } from "@genome-spy/core/utils/field.js";
import {
    getParamSelector,
    getViewSelector,
    resolveParamSelector,
} from "@genome-spy/core/view/viewSelectors.js";

export const MULTIPLE_POINT_SELECTION_PARAMS_REASON =
    "multiplePointSelectionParams";

/**
 * @typedef {import("@genome-spy/core/view/unitView.js").default} UnitView
 * @typedef {import("@genome-spy/core/view/view.js").default} View
 * @typedef {import("@genome-spy/core/view/viewSelectors.js").ParamSelector} ParamSelector
 * @typedef {import("@genome-spy/core/view/viewSelectors.js").ViewSelector} ViewSelector
 * @typedef {import("@genome-spy/core/data/dataReadout.js").Datum} Datum
 * @typedef {import("@genome-spy/core/spec/channel.js").Scalar} Scalar
 * @typedef {import("./paramProvenanceTypes.d.ts").ExpandPointSelectionActionPayload} ExpandPointSelectionActionPayload
 *
 * @typedef {{ mark?: { unitView?: UnitView }, datum?: Datum }} SelectionExpansionHover
 *
 * @typedef {{
 *   hoveredView: UnitView,
 *   hoveredDatum: Datum,
 *   selector: ParamSelector,
 *   originViewSelector: ViewSelector,
 *   originKeyFields: string[],
 *   originKeyTuple: Scalar[],
 *   defaultPartitionBy: string[] | undefined,
 *   defaultScopeLabel: string
 * }} SelectionExpansionContext
 *
 * @typedef {{ label: string, payload: ExpandPointSelectionActionPayload }} SelectionExpansionOperationOption
 * @typedef {{ fieldName: string, valueLabel: string, operations: SelectionExpansionOperationOption[] }} SelectionExpansionFieldOption
 * @typedef {{ status: "available", context: SelectionExpansionContext } | { status: "disabled", reason: "multiplePointSelectionParams" } | { status: "unavailable" }} SelectionExpansionContextResolution
 */

/**
 * @param {View} rootView
 * @param {SelectionExpansionHover | undefined} hover
 * @returns {SelectionExpansionContextResolution}
 */
export function resolveSelectionExpansionContext(rootView, hover) {
    if (!hover || !hover.datum || !hover.mark?.unitView) {
        return { status: "unavailable" };
    }

    const hoveredView = hover.mark.unitView;
    const hoveredDatum = hover.datum;

    /** @type {string[]} */
    const pointParamNames = [];
    for (const [name, param] of hoveredView.paramRuntime.paramConfigs) {
        if (!("select" in param) || param.persist === false) {
            continue;
        }

        const select = asSelectionConfig(param.select);
        if (
            isPointSelectionConfig(select) &&
            !select.encodings &&
            select.toggle
        ) {
            pointParamNames.push(name);
        }
    }

    if (pointParamNames.length === 0) {
        return { status: "unavailable" };
    }

    if (pointParamNames.length > 1) {
        return {
            status: "disabled",
            reason: MULTIPLE_POINT_SELECTION_PARAMS_REASON,
        };
    }

    let keyFields;
    try {
        keyFields = getEncodingKeyFields(hoveredView.getEncoding());
    } catch {
        return { status: "unavailable" };
    }

    if (!keyFields || keyFields.length === 0) {
        return { status: "unavailable" };
    }

    const originKeyTuple = keyFields.map((keyField) =>
        field(keyField)(hoveredDatum)
    );
    if (originKeyTuple.some((value) => value == null)) {
        return { status: "unavailable" };
    }

    const paramName = pointParamNames[0];
    const selector = getParamSelector(hoveredView, paramName);

    try {
        resolveParamSelector(rootView, selector);
    } catch {
        return { status: "unavailable" };
    }

    let originViewSelector;
    try {
        originViewSelector = getViewSelector(hoveredView);
    } catch {
        return { status: "unavailable" };
    }

    /** @type {string[] | undefined} */
    let defaultPartitionBy;
    let defaultScopeLabel = "this scope";
    const sampleDef = hoveredView.getEncoding().sample;
    if (
        sampleDef &&
        !Array.isArray(sampleDef) &&
        typeof sampleDef.field === "string"
    ) {
        defaultPartitionBy = [sampleDef.field];
        defaultScopeLabel = "this sample";
    }

    return {
        status: "available",
        context: {
            hoveredView,
            hoveredDatum,
            selector,
            originViewSelector,
            originKeyFields: keyFields,
            originKeyTuple,
            defaultPartitionBy,
            defaultScopeLabel,
        },
    };
}

/**
 * @param {SelectionExpansionContext} context
 * @returns {SelectionExpansionFieldOption[]}
 */
export function createSelectionExpansionFieldOptions(context) {
    const {
        hoveredView,
        hoveredDatum,
        selector,
        originViewSelector,
        originKeyFields,
        originKeyTuple,
        defaultPartitionBy,
        defaultScopeLabel,
    } = context;

    const excludedFields = new Set([
        ...originKeyFields,
        ...(defaultPartitionBy ?? []),
    ]);

    const scalarValueFields = getSelectionExpansionFields(
        hoveredView,
        hoveredDatum,
        excludedFields
    );

    /** @type {SelectionExpansionFieldOption[]} */
    const options = [];
    for (const fieldName of scalarValueFields) {
        const value = hoveredDatum[fieldName];
        const valueLabel = formatSelectionExpansionValue(value);
        const currentScopeLabel = formatCurrentScopeLabel(defaultScopeLabel);
        const acrossAllLabel = formatAcrossAllLabel(defaultScopeLabel);
        /** @type {SelectionExpansionOperationOption[]} */
        const operationOptions = [];
        // TODO(app): Add "add"/"remove"/"toggle" options once runtime support
        // is implemented in ParamProvenanceBridge.
        operationOptions.push({
            label: "In " + currentScopeLabel,
            payload: {
                selector,
                operation: "replace",
                rule: {
                    kind: "sameFieldValue",
                    field: fieldName,
                },
                partitionBy: defaultPartitionBy,
                origin: {
                    view: originViewSelector,
                    keyTuple: originKeyTuple,
                },
            },
        });

        if (defaultPartitionBy?.length) {
            operationOptions.push({
                label:
                    acrossAllLabel.charAt(0).toUpperCase() +
                    acrossAllLabel.slice(1),
                payload: {
                    selector,
                    operation: "replace",
                    rule: {
                        kind: "sameFieldValue",
                        field: fieldName,
                    },
                    origin: {
                        view: originViewSelector,
                        keyTuple: originKeyTuple,
                    },
                },
            });
        }

        options.push({
            fieldName,
            valueLabel,
            operations: operationOptions,
        });
    }

    return options;
}

/**
 * Prefer categorical encodings, then offer other scalar datum fields in
 * record order. Retention alone does not give a field a visual role.
 * @param {UnitView} hoveredView
 * @param {Datum} hoveredDatum
 * @param {Set<string>} excludedFields
 */
function getSelectionExpansionFields(
    hoveredView,
    hoveredDatum,
    excludedFields
) {
    const encoded = new Set();
    /** @type {Set<string>} */
    const preferred = new Set();

    /** @param {unknown} def */
    function collect(def) {
        if (!def || typeof def !== "object" || Array.isArray(def)) return;

        if ("field" in def && typeof def.field === "string") {
            encoded.add(def.field);
            if (
                "type" in def &&
                (def.type === "nominal" || def.type === "ordinal")
            )
                preferred.add(def.field);
        }
        if ("chrom" in def) encoded.add(def.chrom);
        if ("pos" in def) encoded.add(def.pos);

        if ("condition" in def) {
            for (const condition of [def.condition].flat()) collect(condition);
        }
    }

    for (const [channel, def] of Object.entries(hoveredView.getEncoding())) {
        if (channel !== "retain") collect(def);
    }

    const additional = Object.keys(hoveredDatum).filter(
        (name) => !encoded.has(name)
    );
    return [...preferred, ...additional].filter((name) =>
        isUsableSelectionExpansionField(name, hoveredDatum, excludedFields)
    );
}

/**
 * @param {string} fieldName
 * @param {Datum} hoveredDatum
 * @param {Set<string>} excludedFields
 * @returns {boolean}
 */
function isUsableSelectionExpansionField(
    fieldName,
    hoveredDatum,
    excludedFields
) {
    if (excludedFields.has(fieldName) || fieldName.startsWith("_")) {
        return false;
    }

    const value = hoveredDatum[fieldName];
    if (typeof value === "boolean") {
        return true;
    } else if (typeof value === "string") {
        return value.trim().length > 0;
    } else {
        return false;
    }
}

/**
 * @param {unknown} value
 * @returns {string}
 */
function formatSelectionExpansionValue(value) {
    const text = String(value);
    if (text.length > 20) {
        return text.slice(0, 17) + "...";
    }

    return text;
}

/**
 * @param {string} defaultScopeLabel
 * @returns {string}
 */
function formatCurrentScopeLabel(defaultScopeLabel) {
    if (defaultScopeLabel.startsWith("this ")) {
        return "current " + defaultScopeLabel.slice(5);
    }

    return defaultScopeLabel;
}

/**
 * @param {string} defaultScopeLabel
 * @returns {string}
 */
function formatAcrossAllLabel(defaultScopeLabel) {
    if (defaultScopeLabel === "this sample") {
        return "across all samples";
    }

    if (defaultScopeLabel === "this patient") {
        return "across all patients";
    }

    if (defaultScopeLabel === "this scope") {
        return "across all scopes";
    }

    return "across all";
}

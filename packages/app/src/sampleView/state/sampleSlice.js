import {
    createSelector,
    createSlice,
    freeze,
    original,
} from "@reduxjs/toolkit";
import { peek } from "@genome-spy/core/utils/arrayUtils.js";
import {
    groupSamplesByAccessor,
    groupSamplesByQuartiles,
    groupSamplesByThresholds,
    makeCustomGroupAccessor,
    removeGroup,
    retainGroupsByRank,
    retainGroupsBySize,
    ungroup as ungroupGroups,
} from "./groupOperations.js";
import {
    filterNominal,
    filterQuantitative,
    filterUndefined,
    getCategoriesWithMatchingSamples,
    getMatchedValues,
    retainFirstNCategories,
    retainFirstOfEachCategory,
    sort,
    wrapAccessorForComparison,
} from "./sampleOperations.js";
import { AUGMENTED_KEY } from "../../state/provenanceReducerBuilder.js";
import {
    applyGroupToAttributeDefs,
    applyGroupToColumnarMetadata,
    combineSampleMetadata,
    computeAttributeDefs,
    METADATA_PATH_SEPARATOR,
} from "../metadata/metadataUtils.js";
import {
    resolveDataType,
    resolveDerivedMetadataScale,
} from "../metadata/deriveMetadataUtils.js";
import { columnsToRows } from "../../utils/dataLayout.js";
import emptyToUndefined from "../../utils/emptyToUndefined.js";

/**
 * @typedef {import("./sampleState.js").SampleHierarchy} SampleHierarchy
 * @typedef {import("./sampleState.js").Group} Group
 * @typedef {import("./sampleState.js").SampleGroup} SampleGroup
 * @typedef {import("./sampleState.js").GroupGroup} GroupGroup
 *
 * @typedef {import("./payloadTypes.js").PayloadWithAttribute} PayloadWithAttribute
 */

/**
 * @template P
 * @typedef {import("@reduxjs/toolkit").PayloadAction<P>} PayloadAction
 */

export const SAMPLE_SLICE_NAME = "sampleView";

/**
 * @returns {SampleHierarchy}
 */
function createInitialState() {
    return {
        sampleData: undefined,
        sampleMetadata: {
            entities: {},
            attributeNames: [],
        },
        groupMetadata: [],
        rootGroup: {
            name: "ROOT",
            title: "Root",
            samples: [],
        },
    };
}

/**
 * @param {PayloadAction<PayloadWithAttribute>} action
 * @returns {function(string):any}
 */
function createObjectAccessor(action) {
    // Attribute-related reducers require accessed values from the augmenter.
    const obj = action.payload[AUGMENTED_KEY]?.values;
    if (!obj) {
        throw new Error(
            "No accessed values provided. Did you remember to use SampleView.dispatchAttributeAction()?"
        );
    }
    return (sampleId) => obj[sampleId];
}

/**
 * @param {PayloadAction<import("./payloadTypes.js").RetainCategoriesByAttribute>} action
 * @returns {{
 *   categoryAccessor: function(string):any,
 *   conditionAccessor: function(string):any,
 * }}
 */
function createRetainCategoriesAccessors(action) {
    const augmented = action.payload[AUGMENTED_KEY];
    const values = augmented?.values;
    const conditionValues = augmented?.conditionValues;
    if (!values || !conditionValues) {
        throw new Error(
            "No accessed category and condition values provided. Did you remember to use SampleView.dispatchAttributeAction()?"
        );
    }

    return {
        categoryAccessor: (sampleId) => values[sampleId],
        conditionAccessor: (sampleId) => conditionValues[sampleId],
    };
}

/**
 * Converts user-facing one-based grouping levels to internal zero-based levels.
 *
 * @param {number} level
 * @returns {number}
 */
function toInternalGroupLevel(level) {
    if (!Number.isInteger(level) || level < 1) {
        throw new Error("Grouping level must be a positive integer.");
    }

    return level - 1;
}

/**
 * @param {SampleHierarchy} sampleHierarchy
 * @param {function(string):any} accessor
 * @returns {Record<string, any>}
 */
function collectSampleGroupValues(sampleHierarchy, accessor) {
    /** @type {Record<string, any>} */
    const values = {};

    for (const group of getSampleGroups(sampleHierarchy)) {
        for (const sampleId of group.samples) {
            values[sampleId] = accessor(sampleId);
        }
    }

    return values;
}

/**
 * @param {SampleHierarchy} state
 * @param {import("./payloadTypes.js").SetMetadata} payload
 */
function applyMetadataPayload(state, payload) {
    if (!state.sampleData) {
        throw new Error("Samples must be set before setting metadata!");
    }

    const columnarMetadata = payload.columnarMetadata;

    const attributeNames =
        /** @type {import("./payloadTypes.js").AttributeName[]} */ (
            Object.keys(columnarMetadata).filter((k) => k !== "sample")
        );

    const entities = Object.fromEntries(
        columnsToRows(columnarMetadata).map((record) => {
            const { sample, ...rest } = record;
            return [String(sample), rest];
        })
    );

    /** @type {import("./sampleState.js").SampleMetadata} */
    const sampleMetadata = { entities, attributeNames };

    // Complete attribute definitions by inferring missing fields.
    const completedAttributeDefs = computeAttributeDefs(
        sampleMetadata,
        payload.attributeDefs,
        METADATA_PATH_SEPARATOR
    );

    const newMetadata = {
        ...sampleMetadata,
        attributeDefs: completedAttributeDefs,
    };

    const baseSampleMetadata =
        original(state.sampleMetadata) ?? state.sampleMetadata;
    const combinedMetadata = payload.replace
        ? newMetadata
        : combineSampleMetadata(baseSampleMetadata, newMetadata);

    state.sampleMetadata = payload.replace
        ? freeze(newMetadata)
        : freeze(combinedMetadata);
}

/**
 * @typedef {keyof typeof sampleSlice.actions} SampleActionType
 */
export const sampleSlice = createSlice({
    name: SAMPLE_SLICE_NAME,
    initialState: createInitialState(),
    reducers: {
        /**
         * Install the initial sample collection for this view.
         *
         * Use this when samples are first loaded or the entire collection is
         * replaced.
         *
         * @agent.payloadType SetSamples
         * @agent.category initialization
         * @agent.ignore true
         */
        setSamples: (
            state,
            /** @type {PayloadAction<import("./payloadTypes.js").SetSamples>} */ action
        ) => {
            const samples = action.payload.samples;

            if (state.sampleData) {
                throw new Error("Samples have already been set!");
            }

            if (
                samples.some(
                    (sample) => sample.id === undefined || sample.id === null
                )
            ) {
                throw new Error(
                    'The sample data contains missing sample ids or the "sample" column is missing!'
                );
            }

            if (
                new Set(samples.map((sample) => sample.id)).size !=
                samples.length
            ) {
                throw new Error(
                    "The sample data contains duplicate sample ids!"
                );
            }

            const samplesWithIndices = samples.map((sample, index) => ({
                ...sample,
                indexNumber: index,
            }));

            state.sampleData = {
                ids: samplesWithIndices.map((sample) => sample.id),
                entities: Object.fromEntries(
                    samplesWithIndices.map((sample) => [sample.id, sample])
                ),
            };

            state.rootGroup = {
                name: "ROOT",
                title: "Root",
                samples: state.sampleData.ids,
            };
        },

        /**
         * Add sample metadata columns from a columnar payload.
         *
         * Use this to attach new metadata columns to the current samples or
         * replace the current metadata set with uploaded values.
         *
         * @agent.payloadType SetMetadata
         * @agent.category metadata
         * @agent.ignore true
         * @example
         * {
         *   "columnarMetadata": {
         *     "sample": ["s1", "s2"],
         *     "diagnosis": ["AML", "ALL"]
         *   }
         * }
         */
        addMetadata: (
            state,
            /** @type {PayloadAction<import("./payloadTypes.js").SetMetadata>} */ action
        ) => {
            applyMetadataPayload(state, action.payload);
        },

        /**
         * Add a derived metadata column by copying sample attributes or
         * aggregating features from a genomic interval.
         *
         * Use this action to derive one per-sample value aggregated from
         * features in an active interval selection. If the user names a gene,
         * locus, or interval and no matching selection aggregation candidate
         * exists yet, proactively create or update the interval selection using
         * the `paramChange` action and wait for a refreshed context,
         * which reveals selection aggregation candidates.
         * Then use the matching `SELECTION_AGGREGATION` candidate from
         * `selectionAggregation.fields`. To aggregate only specific features,
         * e.g., deleterious variants, use `AttributeIdentifier.featureFilter`.
         * This action does not import from a source.
         *
         * @agent.payloadType DeriveMetadata
         * @agent.category metadata
         * @agent.requiresAttribute true
         * @example
         * {
         *   "attribute": { "type": "SAMPLE_ATTRIBUTE", "specifier": "purity" },
         *   "name": "purity_copy"
         * }
         * @example
         * {
         *   "attribute": {
         *     "type": "SELECTION_AGGREGATION",
         *     "candidateId": "genomeSelection@variants:VAF",
         *     "aggregation": "count",
         *     "featureFilter": {
         *       "field": "CADD_phred",
         *       "operator": "gt",
         *       "value": 28.5
         *     }
         *   },
         *   "name": "highCADDVariants"
         * }
         */
        // NOTE: SELECTION_AGGREGATION is an agent-only attribute type.
        deriveMetadata: (
            state,
            /** @type {PayloadAction<import("./payloadTypes.js").DeriveMetadata>} */ action
        ) => {
            const metadata = action.payload[AUGMENTED_KEY]?.metadata;
            if (!metadata) {
                throw new Error(
                    "Derived metadata payload is missing. Did you remember to use IntentExecutor.dispatch()?"
                );
            }

            applyMetadataPayload(state, metadata);
        },

        /**
         * Import (missing) metadata columns from a metadata source.
         *
         * Use this to dynamically add new metadata columns from a configured source.
         *
         * @agent.payloadType AddMetadataFromSource
         * @agent.category metadata
         * @example
         * {
         *   "columnIds": ["diagnosis", "stage", "MYC"]
         * }
         */
        addMetadataFromSource: (
            state,
            /** @type {PayloadAction<import("./payloadTypes.js").AddMetadataFromSource>} */ action
        ) => {
            const metadata = action.payload[AUGMENTED_KEY]?.metadata;
            if (!metadata) {
                throw new Error(
                    "Metadata source payload is missing. Did you remember to use IntentExecutor.dispatch()?"
                );
            }

            applyMetadataPayload(state, metadata);
        },

        /**
         * Sort samples by a selected attribute.
         *
         * Use this when samples should be ranked by one quantitative or
         * ordinal attribute before further filtering or grouping. The
         * attribute may be metadata or a selection-derived aggregation
         * candidate from `selectionAggregation.fields`. Sorting is stable,
         * so ties preserve current sample order. The default order is
         * descending.
         *
         * @agent.payloadType SortBy
         * @agent.category sorting
         * @agent.requiresAttribute true
         * @agent.attributeKinds quantitative,ordinal
         * @example
         * {
         *   "attribute": { "type": "SAMPLE_ATTRIBUTE", "specifier": "age" },
         *   "order": "descending"
         * }
         */
        sortBy: (
            state,
            /** @type {PayloadAction<import("./payloadTypes.js").SortBy>} */ action
        ) => {
            applyToSamples(state, (samples) =>
                sort(
                    samples,
                    createObjectAccessor(action),
                    resolveSortDescending(action.payload.order)
                )
            );
        },

        /**
         * Retain representative samples by keeping the first sample for each
         * distinct value of a selected attribute.
         *
         * Use this to reduce to one sample per category value, for example one
         * sample per patient. Workflow: first sort by ranking attribute(s) if
         * desired, then use this action to keep the top-ranked sample for
         * each category value, e.g., patient or subjectId.
         *
         * @agent.payloadType RetainFirstOfEach
         * @agent.category grouping
         * @agent.requiresAttribute true
         * @agent.attributeKinds nominal,ordinal
         * @example
         * {
         *   "attribute": { "type": "SAMPLE_ATTRIBUTE", "specifier": "patient_id" }
         * }
         */
        retainFirstOfEach: (
            state,
            /** @type {PayloadAction<import("./payloadTypes.js").RetainFirstOfEach>} */
            action
        ) => {
            applyToSamples(state, (samples) =>
                retainFirstOfEachCategory(samples, createObjectAccessor(action))
            );
        },

        /**
         * Retain categories by first occurrence in the current sample order;
         * do not use for top-k category sizes.
         *
         * Iterate over samples in current order, pick first n distinct values,
         * and filter by those values.
         *
         * Use this after first ordering samples by a ranking attribute, for
         * example to keep all samples from the first n patients after sorting
         * by mutational burden. Do not use category order from
         * `getAttributeSummary`; it is not the current sample order. For
         * top-k groups by size, use `retainGroupsByRank`. For group-size
         * thresholds, use `retainGroupsBySize`.
         *
         * @agent.payloadType RetainFirstNCategories
         * @agent.category grouping
         * @agent.requiresAttribute true
         * @agent.attributeKinds nominal,ordinal
         * @example
         * {
         *   "attribute": { "type": "SAMPLE_ATTRIBUTE", "specifier": "patient_id" },
         *   "n": 5
         * }
         */
        retainFirstNCategories: (
            state,
            /** @type {PayloadAction<import("./payloadTypes.js").RetainFirstNCategories>} */
            action
        ) => {
            applyToSamples(state, (samples) =>
                retainFirstNCategories(
                    samples,
                    createObjectAccessor(action),
                    action.payload.n
                )
            );
        },

        /**
         * Retain samples whose selected quantitative value satisfies a threshold comparison.
         *
         * Use this for numeric filters such as values greater than, less than,
         * or equal to a chosen threshold. The attribute may be metadata or a
         * selection-derived aggregation candidate from
         * `selectionAggregation.fields`.
         *
         * Only matching samples remain. To keep all samples from category
         * values that match a condition on another attribute, use
         * `retainCategoriesByAttribute`.
         *
         * @agent.payloadType FilterByQuantitative
         * @agent.category filtering
         * @agent.requiresAttribute true
         * @agent.attributeKinds quantitative
         * @example
         * {
         *   "attribute": { "type": "SAMPLE_ATTRIBUTE", "specifier": "purity" },
         *   "operator": "gte",
         *   "operand": 0.6
         * }
         */
        filterByQuantitative: (
            state,
            /** @type {PayloadAction<import("./payloadTypes.js").FilterByQuantitative>} */
            action
        ) => {
            applyToSamples(state, (samples) =>
                filterQuantitative(
                    samples,
                    createObjectAccessor(action),
                    action.payload.operator,
                    action.payload.operand
                )
            );
        },

        /**
         * Retain all samples from category values that have matching samples according to a condition on another attribute.
         *
         * Use this when a categorical attribute links related samples, such as
         * multiple samples from the same patient, and the whole category should
         * be retained if related samples match a quantitative or categorical
         * condition. This is like
         * `WHERE patient_id IN (SELECT patient_id FROM samples WHERE TP53_mutation_count > 0)`.
         * If the condition depends on filtering raw features inside a
         * selection, first use `deriveMetadata` to create that filtered
         * per-sample attribute. Then use this action only if all samples from
         * matching category values should be retained.
         *
         * Quantitative conditions compare the condition attribute to a numeric
         * operand. Categorical conditions use `operator: "in"` with `values`.
         * With categorical conditions, `required: "any"` keeps categories with
         * at least one selected condition value and `required: "all"` requires
         * every selected condition value to occur in the category.
         *
         * @agent.payloadType RetainCategoriesByAttribute
         * @agent.category filtering
         * @agent.attributeKinds nominal,ordinal
         * @example
         * {
         *   "attribute": { "type": "SAMPLE_ATTRIBUTE", "specifier": "patient_id" },
         *   "condition": {
         *     "attribute": { "type": "SAMPLE_ATTRIBUTE", "specifier": "TP53_mutation_count" },
         *     "operator": "gt",
         *     "operand": 0
         *   }
         * }
         * @example
         * {
         *   "attribute": { "type": "SAMPLE_ATTRIBUTE", "specifier": "patient_id" },
         *   "condition": {
         *     "attribute": { "type": "SAMPLE_ATTRIBUTE", "specifier": "diagnosis" },
         *     "operator": "in",
         *     "values": ["AML", "MDS"],
         *     "required": "all"
         *   }
         * }
         */
        retainCategoriesByAttribute: (
            state,
            /** @type {PayloadAction<import("./payloadTypes.js").RetainCategoriesByAttribute>} */
            action
        ) => {
            const { categoryAccessor, conditionAccessor } =
                createRetainCategoriesAccessors(action);
            const retainedCategories = getCategoriesWithMatchingSamples(
                getSampleGroups(state).flatMap((group) => group.samples),
                categoryAccessor,
                conditionAccessor,
                action.payload.condition
            );
            applyToSamples(state, (samples) =>
                samples.filter((sample) =>
                    retainedCategories.has(categoryAccessor(sample))
                )
            );
        },

        /**
         * Retain or remove samples whose selected attribute matches any of the provided values.
         *
         * Use this for exact-match filtering on categorical or ordinal
         * attributes. Set `remove` to `true` to exclude matching samples
         * instead of keeping them.
         *
         * Only matching samples remain. To keep all samples from category
         * values that match a condition on another attribute, use
         * `retainCategoriesByAttribute`.
         *
         * @agent.payloadType FilterByNominal
         * @agent.category filtering
         * @agent.requiresAttribute true
         * @agent.attributeKinds nominal,ordinal
         * @example
         * {
         *   "attribute": { "type": "SAMPLE_ATTRIBUTE", "specifier": "diagnosis" },
         *   "values": ["AML"]
         * }
         */
        filterByNominal: (
            state,
            /** @type {PayloadAction<import("./payloadTypes.js").FilterByNominal>} */
            action
        ) => {
            applyToSamples(state, (samples) =>
                filterNominal(
                    samples,
                    createObjectAccessor(action),
                    action.payload.remove ? "remove" : "retain",
                    action.payload.values
                )
            );
        },

        /**
         * Remove samples whose selected attribute value is missing.
         *
         * Use this before later analysis steps when samples with `undefined`
         * or `null` values should be excluded. The attribute may be metadata or
         * a selection-derived aggregation candidate from
         * `selectionAggregation.fields`.
         *
         * @agent.payloadType RemoveUndefined
         * @agent.category filtering
         * @agent.requiresAttribute true
         * @example
         * {
         *   "attribute": { "type": "SAMPLE_ATTRIBUTE", "specifier": "purity" }
         * }
         */
        removeUndefined: (
            state,
            /** @type {PayloadAction<import("./payloadTypes.js").RemoveUndefined>} */
            action
        ) => {
            applyToSamples(state, (samples) =>
                filterUndefined(samples, createObjectAccessor(action))
            );
        },

        /**
         * Add a grouping level to the sample hierarchy using named groups and explicit
         * mapping of attribute values.
         *
         * Use this when specific attribute values should be merged into custom
         * named groups. Samples whose value is not listed in `groups` are not
         * kept in the grouped result.
         *
         * @agent.payloadType GroupCustom
         * @agent.category grouping
         * @agent.requiresAttribute true
         * @agent.attributeKinds nominal,ordinal
         * @example
         * {
         *   "attribute": { "type": "SAMPLE_ATTRIBUTE", "specifier": "diagnosis" },
         *   "groups": {
         *     "Myeloid": ["AML", "MDS"],
         *     "Lymphoid": ["ALL", "CLL"]
         *   }
         * }
         */
        groupCustomCategories: (
            state,
            /** @type {PayloadAction<import("./payloadTypes.js").GroupCustom>} */
            action
        ) => {
            const accessor = makeCustomGroupAccessor(
                createObjectAccessor(action),
                action.payload.groups
            );
            applyToGroups(state, (sampleGroup) =>
                groupSamplesByAccessor(
                    sampleGroup,
                    accessor,
                    Object.keys(action.payload.groups)
                )
            );

            state.groupMetadata.push({
                attribute: action.payload.attribute,
            });
        },

        /**
         * Add a grouping level to the sample hierarchy using a categorical attribute.
         *
         * Creates one group per visible category. Group order follows the
         * resolved attribute domain, and categories with no samples are
         * omitted.
         *
         * @agent.payloadType GroupByNominal
         * @agent.category grouping
         * @agent.requiresAttribute true
         * @agent.attributeKinds nominal,ordinal
         * @example
         * {
         *   "attribute": { "type": "SAMPLE_ATTRIBUTE", "specifier": "diagnosis" }
         * }
         */
        groupByNominal: (
            state,
            /** @type {PayloadAction<import("./payloadTypes.js").GroupByNominal>} */
            action
        ) => {
            applyToGroups(state, (sampleGroup) =>
                groupSamplesByAccessor(
                    sampleGroup,
                    createObjectAccessor(action),
                    action.payload[AUGMENTED_KEY].domain
                )
            );
            state.groupMetadata.push({
                attribute: action.payload.attribute,
            });
        },

        /**
         * Add a grouping level to the sample hierarchy using quartile-based bins of a
         * quantitative attribute.
         *
         * Use this for a quick quantitative stratification. Quartiles are
         * computed from the current samples in each group using the R-7
         * method, and tied values may collapse adjacent quartiles. The
         * attribute may be metadata or a selection-derived aggregation
         * candidate from `selectionAggregation.fields`.
         *
         * @agent.payloadType GroupToQuartiles
         * @agent.category grouping
         * @agent.requiresAttribute true
         * @agent.attributeKinds quantitative
         * @example
         * {
         *   "attribute": { "type": "SAMPLE_ATTRIBUTE", "specifier": "purity" }
         * }
         */
        groupToQuartiles: (
            state,
            /** @type {PayloadAction<import("./payloadTypes.js").GroupToQuartiles>} */
            action
        ) => {
            applyToGroups(state, (sampleGroup) =>
                groupSamplesByQuartiles(
                    sampleGroup,
                    createObjectAccessor(action)
                )
            );
            state.groupMetadata.push({
                attribute: action.payload.attribute,
            });
        },

        /**
         * Add a grouping level to the sample hierarchy using threshold-defined numeric
         * intervals of a quantitative attribute.
         *
         * Use this when quantitative bins should follow explicit thresholds
         * instead of quartiles. The attribute may be metadata or a selection-derived
         * aggregation candidate from `selectionAggregation.fields`.
         * The number of resulting groups is thresholds + 1.
         *
         * @agent.payloadType GroupByThresholds
         * @agent.category grouping
         * @agent.requiresAttribute true
         * @agent.attributeKinds quantitative
         * @example
         * {
         *   "attribute": { "type": "SAMPLE_ATTRIBUTE", "specifier": "purity" },
         *   "thresholds": [
         *     { "operator": "lte", "operand": 0.2 },
         *     { "operator": "lt", "operand": 0.8 }
         *   ]
         * }
         */
        groupByThresholds: (
            state,
            /** @type {PayloadAction<import("./payloadTypes.js").GroupByThresholds>} */
            action
        ) => {
            applyToGroups(state, (sampleGroup) =>
                groupSamplesByThresholds(
                    sampleGroup,
                    createObjectAccessor(action),
                    action.payload.thresholds,
                    action.payload.groupTitles
                )
            );
            state.groupMetadata.push({
                attribute: action.payload.attribute,
            });
        },

        /**
         * Remove a previously created sample group by path.
         *
         * Use this to delete one visible group from the current grouping
         * hierarchy. The path is relative to the implicit root group. This
         * action cannot remove grouping levels; jump back in provenance instead.
         *
         * @agent.payloadType RemoveGroup
         * @agent.category grouping
         * @example
         * {
         *   "path": ["Group 1"]
         * }
         */
        removeGroup: (
            state,
            /** @type {PayloadAction<import("./payloadTypes.js").RemoveGroup>} */
            action
        ) => {
            const root = state.rootGroup;
            if (isGroupGroup(root)) {
                removeGroup(root, action.payload.path);
            } else {
                throw new Error("Cannot remove sample groups before grouping.");
            }
        },

        /**
         * Retain top-k or bottom-k groups by size at a grouping level.
         *
         * Use this for requests such as "keep the five most abundant groups",
         * "retain the top 5 cancer types", or "keep the 10 smallest groups".
         * Set `limit` to k. Set `order: "descending"` for top-k, highest
         * values, largest groups by size, or most abundant groups. Set
         * `order: "ascending"` for bottom-k, lowest values, smallest groups
         * by size, or least abundant groups.
         *
         * Ranked retention is applied separately within each ancestor
         * partition. For example, with `level: 2` and `limit: 3`, each
         * level-1 group keeps its own three largest or smallest child groups.
         * Use `level: 1` for top-level groups under ROOT.
         *
         * Only `measure: "size"` is currently supported. Size means the number
         * of descendant visible samples in the group. Ties preserve current
         * group order.
         *
         * @agent.payloadType RetainGroupsByRank
         * @agent.category grouping
         * @example
         * {
         *   "level": 1,
         *   "measure": "size",
         *   "limit": 5,
         *   "order": "descending"
         * }
         * @example
         * {
         *   "level": 2,
         *   "measure": "size",
         *   "limit": 3,
         *   "order": "descending"
         * }
         */
        retainGroupsByRank: (
            state,
            /** @type {PayloadAction<import("./payloadTypes.js").RetainGroupsByRank>} */
            action
        ) => {
            const root = state.rootGroup;
            if (isGroupGroup(root)) {
                retainGroupsByRank(
                    root,
                    toInternalGroupLevel(action.payload.level),
                    action.payload.measure,
                    action.payload.limit,
                    action.payload.order
                );
            } else {
                throw new Error("Cannot retain sample groups before grouping.");
            }
        },

        /**
         * Retain groups at a grouping level by size threshold.
         *
         * Use this for threshold requests such as "retain groups with at least
         * 10 samples". This is different from top-k retention: it keeps every
         * group at the selected level whose size satisfies `operator` and
         * `operand`, regardless of rank. Use `level: 1` for top-level groups
         * under ROOT.
         *
         * Only `measure: "size"` is currently supported. Size means the number
         * of descendant visible samples in the group.
         *
         * @agent.payloadType RetainGroupsBySize
         * @agent.category grouping
         * @example
         * {
         *   "level": 1,
         *   "measure": "size",
         *   "operator": "gte",
         *   "operand": 10
         * }
         */
        retainGroupsBySize: (
            state,
            /** @type {PayloadAction<import("./payloadTypes.js").RetainGroupsBySize>} */
            action
        ) => {
            const root = state.rootGroup;
            if (isGroupGroup(root)) {
                retainGroupsBySize(
                    root,
                    toInternalGroupLevel(action.payload.level),
                    action.payload.measure,
                    action.payload.operator,
                    action.payload.operand
                );
            } else {
                throw new Error("Cannot retain sample groups before grouping.");
            }
        },

        /**
         * Collapse a grouping level and all deeper levels.
         *
         * Use this after group-retention actions when the user wants to keep
         * the retained samples but remove grouping structure. This keeps only
         * samples currently present in the hierarchy; it does not restore
         * samples removed by previous actions. If the user only wants to
         * reverse a previous grouping action and restore the prior state, use
         * provenance/undo instead.
         *
         * Use `level: 1` to collapse top-level groups under ROOT into one flat
         * sample list. Use `level: 2` to keep level-1 groups but collapse
         * their children and all deeper levels into sample lists.
         *
         * @agent.payloadType Ungroup
         * @agent.category grouping
         * @example
         * {
         *   "level": 1
         * }
         */
        ungroup: (
            state,
            /** @type {PayloadAction<import("./payloadTypes.js").Ungroup>} */
            action
        ) => {
            const root = state.rootGroup;
            if (isGroupGroup(root)) {
                const level = toInternalGroupLevel(action.payload.level);
                ungroupGroups(root, level);
                state.groupMetadata.splice(level);
            } else {
                throw new Error("Cannot ungroup samples before grouping.");
            }
        },

        /**
         * Retain samples whose selected value appears in every current non-empty group.
         *
         * Use this for intersection-style cohort refinement after samples have
         * already been split into groups. A value is kept only if it appears
         * in every current non-empty group.
         *
         * @agent.payloadType RetainMatched
         * @agent.category grouping
         * @agent.requiresAttribute true
         * @agent.attributeKinds nominal,ordinal
         * @example
         * {
         *   "attribute": { "type": "SAMPLE_ATTRIBUTE", "specifier": "patient_id" }
         * }
         */
        retainMatched: (
            state,
            /** @type {PayloadAction<import("./payloadTypes.js").RetainMatched>} */
            action
        ) => {
            const accessor = createObjectAccessor(action);
            const intersectedValues = getMatchedValues(
                getSampleGroups(state).map((group) => group.samples),
                accessor
            );

            applyToSamples(state, (samples) =>
                filterNominal(samples, accessor, "retain", intersectedValues)
            );
        },
    },
});

/**
 * @param {import("./payloadTypes.js").SortBy["order"]} order
 * @returns {boolean}
 */
function resolveSortDescending(order) {
    const resolvedOrder = order ?? "descending";
    if (resolvedOrder === "ascending") {
        return false;
    } else if (resolvedOrder === "descending") {
        return true;
    } else {
        throw new Error("Invalid sort order: " + resolvedOrder);
    }
}

/**
 * Applies an operation to each group of samples.
 * @param {SampleHierarchy} sampleHierarchy
 * @param {function(string[]):string[]} operation What to do for each group.
 *      Takes an array of sample ids and returns a new filtered and/or permuted array.
 */
function applyToSamples(sampleHierarchy, operation) {
    for (const sampleGroup of getSampleGroups(sampleHierarchy)) {
        sampleGroup.samples = operation(sampleGroup.samples);
    }
}

/**
 * Applies an operation to all SampleGroups.
 * @param {SampleHierarchy} sampleHierarchy
 * @param {function(SampleGroup):void} operation What to do for each group.
 *      Operations modify the groups in place
 */
function applyToGroups(sampleHierarchy, operation) {
    for (const sampleGroup of getSampleGroups(sampleHierarchy)) {
        operation(sampleGroup);
    }
}

/**
 * @param {SampleHierarchy} [sampleHierarchy] State to use, defaults to the current state.
 *      Use for mutations!
 */
function getSampleGroups(sampleHierarchy) {
    return /** @type {SampleGroup[]} */ (
        getFlattenedGroupHierarchy(sampleHierarchy).map((path) => peek(path))
    );
}

/**
 * Returns a flattened group hierarchy. The result is an array of
 * flat hierarchies, i.e. each element is an array of groups and the
 * last group of each array is a SampleGroup which contains the samples.
 * This is the shared source of truth for group traversal in reducers.
 *
 * @param {SampleHierarchy} [sampleHierarchy] State to use, defaults to the current state.
 *      Use for mutations!
 */
export function getFlattenedGroupHierarchy(sampleHierarchy) {
    /** @type {Group[]} */
    const pathStack = [];

    /** @type {Group[][]} */
    const flattenedHierarchy = [];

    /** @param {Group} group */
    const recurse = (group) => {
        pathStack.push(group);
        if (isGroupGroup(group)) {
            for (const child of group.groups) {
                recurse(child);
            }
        } else {
            flattenedHierarchy.push([...pathStack]);
        }

        pathStack.pop();
    };

    recurse(sampleHierarchy.rootGroup);

    return flattenedHierarchy;
}

/** @param {SampleHierarchy} hierarchy */
export function getNonemptyGroupPaths(hierarchy) {
    return getFlattenedGroupHierarchy(hierarchy).filter((path) => {
        const leaf = /** @type {SampleGroup} */ (path.at(-1));
        return leaf.samples.length > 0;
    });
}

/**
 * @param {Group} group
 * @return {group is SampleGroup}
 */
export function isSampleGroup(group) {
    return "samples" in group;
}

/**
 * @param {Group} group
 * @return {group is GroupGroup}
 */
export function isGroupGroup(group) {
    return "groups" in group;
}

/**
 * Iterates the hierarchy, returning arrays that represent the path from
 * the root to the yielded node.
 *
 * @param {Group} group
 * @returns {Generator<Group[]>}
 */
export function* iterateGroupHierarchy(group) {
    yield [group];

    if (isGroupGroup(group)) {
        for (const child of group.groups) {
            for (const elem of iterateGroupHierarchy(child)) {
                yield [group, ...elem];
            }
        }
    }
}

/**
 * Returns the samples as a flat array
 */
export const sampleSelector = createSelector(
    (
        /** @type {import("./sampleState.js").SampleHierarchy} */ sampleHierarchy
    ) => sampleHierarchy.sampleData?.entities,
    (entities) => entities && Object.values(entities)
);

/**
 * Augments an attribute-related action by accessing and storing
 * the attribute values for current samples prior to dispatching the action.
 * This allows reducers to use the accessed values without needing to
 * access attribute info or accessors, which would be an impure approach.
 *
 * TODO: Make an async version for use cases when data must be fetched
 * before accessing attribute values, e.g. when using lazy loading.
 *
 * @param {PayloadAction<any>} action
 * @param {SampleHierarchy} sampleHierarchy
 * @param {import("../compositeAttributeInfoSource.js").AttributeInfoSource} getAttributeInfo
 */
export function augmentAttributeAction(
    action,
    sampleHierarchy,
    getAttributeInfo
) {
    if (!action.type.startsWith(SAMPLE_SLICE_NAME + "/")) {
        return action;
    }

    const actionType = /** @type {SampleActionType} */ (
        action.type.split("/")[1]
    );
    if (!(actionType in sampleSlice.actions)) {
        throw new Error(`Invalid action type: ${actionType}`);
    }

    if (!action.payload.attribute) {
        return action;
    }

    const attributeInfo = getAttributeInfo(action.payload.attribute);
    if (!attributeInfo) {
        throw new Error(
            `Attribute info for attribute "${action.payload.attribute}" not found`
        );
    }

    if (actionType === "deriveMetadata") {
        return augmentDerivedMetadataAction(
            /** @type {PayloadAction<import("./payloadTypes.js").DeriveMetadata>} */ (
                /** @type {unknown} */ (action)
            ),
            sampleHierarchy,
            attributeInfo
        );
    }

    const accessor = attributeInfo.accessor;

    const wrappedAccessor =
        actionType == "sortBy"
            ? wrapAccessorForComparison(
                  (sampleId) => accessor(sampleId, sampleHierarchy),
                  attributeInfo
              )
            : accessor;

    /** @type {import("./payloadTypes.js").AugmentedAttribute} */
    const accessed = {
        values: collectSampleGroupValues(sampleHierarchy, (sampleId) =>
            wrappedAccessor(sampleId, sampleHierarchy)
        ),
    };

    if (actionType == "groupByNominal") {
        accessed.domain = attributeInfo.scale?.domain();
    }

    if (actionType === "retainCategoriesByAttribute") {
        const retainAction =
            /** @type {PayloadAction<import("./payloadTypes.js").RetainCategoriesByAttribute>} */ (
                /** @type {unknown} */ (action)
            );
        const conditionAttributeInfo = getAttributeInfo(
            retainAction.payload.condition.attribute
        );
        accessed.conditionValues = collectSampleGroupValues(
            sampleHierarchy,
            (sampleId) =>
                conditionAttributeInfo.accessor(sampleId, sampleHierarchy)
        );
    }

    return {
        ...action,
        payload: {
            ...action.payload,
            [AUGMENTED_KEY]: accessed,
        },
    };
}

/**
 * @param {PayloadAction<import("./payloadTypes.js").DeriveMetadata>} action
 * @param {SampleHierarchy} sampleHierarchy
 * @param {import("../types.js").AttributeInfo} attributeInfo
 */
function augmentDerivedMetadataAction(action, sampleHierarchy, attributeInfo) {
    if (!sampleHierarchy.sampleData) {
        throw new Error("Sample data has not been initialized.");
    }

    const attributeName = action.payload.name.trim();
    if (attributeName.length === 0) {
        throw new Error("Derived metadata name is missing.");
    }

    const sampleIds = sampleHierarchy.sampleData.ids;
    const values = attributeInfo.valuesProvider({
        sampleIds,
        sampleHierarchy,
    });

    if (values.length !== sampleIds.length) {
        throw new Error(
            "Derived metadata values length does not match sample ids."
        );
    }

    /** @type {import("./payloadTypes.js").ColumnarMetadata} */
    const columnarMetadata = {
        sample: sampleIds,
        [attributeName]: values,
    };

    const resolvedType = resolveDataType(attributeInfo, { strict: false });
    const resolvedScale = resolveDerivedMetadataScale(
        action.payload,
        attributeInfo
    );

    /** @type {Record<string, import("@genome-spy/app/spec/sampleView.js").SampleAttributeDef>} */
    const attributeDefs = {
        [attributeName]: {
            type: emptyToUndefined(resolvedType),
            ...(resolvedScale ? { scale: resolvedScale } : {}),
        },
    };

    const groupPath = action.payload.groupPath?.trim() ?? "";
    const payload =
        groupPath.length > 0
            ? {
                  columnarMetadata: applyGroupToColumnarMetadata(
                      columnarMetadata,
                      groupPath,
                      METADATA_PATH_SEPARATOR
                  ),
                  attributeDefs: applyGroupToAttributeDefs(
                      attributeDefs,
                      groupPath,
                      METADATA_PATH_SEPARATOR
                  ),
              }
            : { columnarMetadata, attributeDefs };

    return {
        ...action,
        payload: {
            ...action.payload,
            [AUGMENTED_KEY]: {
                metadata: payload,
            },
        },
    };
}

/**
 * @param {import("../types.js").AttributeInfo | null} attributeInfo
 * @param {{ strict?: boolean }} [options]
 * @returns {import("@genome-spy/app/spec/sampleView.js").SampleAttributeType | null}
 */

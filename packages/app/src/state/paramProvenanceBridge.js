import { withSelectionSource } from "@genome-spy/core/selection/selectionRecords.js";
import { html } from "lit";
import { ActionCreators } from "redux-undo";
import {
    asSelectionConfig,
    createMultiPointSelection,
    createIntervalSelection,
    getPointSelectionKeyTuples,
    isActiveIntervalSelection,
    isIntervalSelection,
    isIntervalSelectionConfig,
    isMultiPointSelection,
    isPointSelectionConfig,
    isSinglePointSelection,
    isCategorySelection,
    resolvePointSelectionFromKeyTuples,
    decodeGradientIntervals,
    isGradientSelectionChannel,
    validateGradientIntervals,
} from "@genome-spy/core/selection/selection.js";
import { categorySelectionFromTuples } from "@genome-spy/core/selection/categorySelection.js";
import { getEncodingKeyFields } from "@genome-spy/core/encoder/metadataChannels.js";
import {
    getBookmarkableParams,
    makeParamSelectorKey,
    resolveViewSelector,
} from "@genome-spy/core/view/viewSelectors.js";
import {
    getDefaultParamValue,
    isSelectionParameter,
    isVariableParameter,
} from "@genome-spy/core/paramRuntime/paramUtils.js";
import { field } from "@genome-spy/core/utils/field.js";
import throttle from "@genome-spy/core/utils/throttle.js";
import { showMessageDialog } from "../components/generic/messageDialog.js";
import { subscribeTo, withMicrotask } from "./subscribeTo.js";
import { paramProvenanceSlice } from "./paramProvenanceSlice.js";
import {
    createSelectionExpansionPredicateFunction,
    normalizeSelectionExpansionMatcher,
    withPartitionBy,
} from "./selectionExpansion.js";
import { tryResolvePointExpandOriginDatum } from "./selectionExpansionOrigin.js";
import { serializeBookmarkableParamValue } from "./paramValueSerialization.js";

const THROTTLE_INTERVAL_MS = 150;

/**
 * @typedef {import("@genome-spy/core/view/viewSelectors.js").ParamSelector} ParamSelector
 * @typedef {import("./paramProvenanceTypes.d.ts").ParamValue} ParamValue
 * @typedef {import("./paramProvenanceTypes.d.ts").ParamOrigin} ParamOrigin
 * @typedef {import("./paramProvenanceTypes.d.ts").ParamProvenanceEntry} ParamProvenanceEntry
 * @typedef {import("./paramProvenanceTypes.d.ts").ParamValuePointExpand} ParamValuePointExpand
 * @typedef {import("@genome-spy/core/spec/parameter.js").Parameter} Parameter
 * @typedef {import("@genome-spy/core/view/view.js").default} View
 * @typedef {{ view: View, param: Parameter, selector: ParamSelector }} BookmarkableParamEntry
 */

export default class ParamProvenanceBridge {
    #disposed = false;
    /**
     * Bridges Core param state (param runtime) with App provenance.
     *
     * Rationale:
     * - Params live in the view hierarchy, not in Redux, so provenance needs a
     *   dedicated adapter to serialize param changes into actions and replay
     *   them back into the runtime.
     * - This keeps the Core lean while still allowing undo/redo and bookmarks
     *   to capture user-adjustable params (selection and bound inputs).
     * - Suppression is necessary to avoid feedback loops when replaying history.
     *
     * Constraints:
     * - Only bookmarkable params are tracked (selection + bound variable params).
     * - Record selections use stable data keys; categories retain raw values.
     * - If resolution fails (missing params/keys/data), warn and fall back to
     *   defaults so the visualization remains usable.
     */
    /** @type {View} */
    #root;

    /** @type {import("@reduxjs/toolkit").EnhancedStore<any>} */
    #store;

    /** @type {import("./intentExecutor.js").default<any>} */
    #intentExecutor;

    /** @type {BookmarkableParamEntry[]} */
    #entries = [];

    /** @type {Map<string, BookmarkableParamEntry>} */
    #entriesByKey = new Map();

    /** @type {boolean} */
    #suppressCapture = false;

    /** @type {(() => void)[]} */
    #disposers = [];

    /** @type {Set<string>} */
    #pendingPersistWarnings = new Set();

    /** @type {Set<string>} */
    #pendingRestoreWarnings = new Set();

    /** @type {Set<string>} */
    #persistWarningsSeen = new Set();

    /** @type {Set<string>} */
    #unpersistableKeys = new Set();

    #persistWarningsScheduled = false;

    #restoreWarningsScheduled = false;

    /** @type {WeakSet<object>} */
    #pendingReadouts = new WeakSet();

    /** @type {Map<string, ((entry: BookmarkableParamEntry, value: ParamValue) => void) & { cancel: () => void, flush: () => void }>} */
    #throttledDispatchers = new Map();

    /** @type {Promise<void>} */
    #lastApplyPromise = Promise.resolve();

    /**
     * @param {object} options
     * @param {View} options.root
     * @param {import("@reduxjs/toolkit").EnhancedStore<any>} options.store
     * @param {import("./intentExecutor.js").default<any>} options.intentExecutor
     */
    constructor({ root, store, intentExecutor }) {
        this.#root = root;
        this.#store = store;
        this.#intentExecutor = intentExecutor;

        this.#initEntries();
        this.#registerParamListeners();
        this.#subscribeToProvenance();

        const presentEntries = this.#getPresentEntries();
        if (Object.keys(presentEntries).length > 0) {
            this.#applyProvenanceEntries(presentEntries);
        }
    }

    dispose() {
        this.#disposed = true;
        for (const disposer of this.#disposers) {
            disposer();
        }
        this.#disposers.length = 0;
        this.#clearThrottledDispatchers();
    }

    /** Preserve the latest live input before a hierarchy change rebinds this bridge. */
    flushPendingChanges() {
        this.#root.paramRuntime.flushNow();
        for (const dispatcher of this.#throttledDispatchers.values())
            dispatcher.flush();
    }

    /**
     * Captures bookmarkable params and precomputes selector keys for lookups.
     */
    #initEntries() {
        this.#entries = getBookmarkableParams(this.#root);
        this.#entriesByKey.clear();
        this.#unpersistableKeys.clear();

        for (const entry of this.#entries) {
            const key = makeParamSelectorKey(entry.selector);
            this.#entriesByKey.set(key, entry);
            this.#markUnpersistable(entry, key);
        }
    }

    /**
     * Subscribes to param runtime changes and forwards them into provenance.
     */
    #registerParamListeners() {
        for (const entry of this.#entries) {
            const paramName = entry.selector.param;
            const runtime = entry.view.paramRuntime;
            const capture = () => this.#handleParamChange(entry);
            // Replaying an intermediate value would cancel the active brush.
            const unsubscribe =
                isSelectionParameter(entry.param) &&
                isIntervalSelectionConfig(asSelectionConfig(entry.param.select))
                    ? runtime
                          .getIntervalSelectionState(paramName)
                          .subscribeCommit(capture)
                    : runtime.subscribe(paramName, capture);
            this.#disposers.push(unsubscribe);
        }
    }

    #subscribeToProvenance() {
        const unsubscribe = subscribeTo(
            this.#store,
            (state) => state.provenance.present.paramProvenance.entries,
            withMicrotask((entries) => {
                this.#applyProvenanceEntries(entries);
            })
        );

        this.#disposers.push(unsubscribe);
    }

    /**
     * @returns {Record<string, ParamProvenanceEntry>}
     */
    #getPresentEntries() {
        return this.#store.getState().provenance.present.paramProvenance
            .entries;
    }

    /**
     * Serializes a param change into a provenance action unless suppressed.
     *
     * @param {BookmarkableParamEntry} entry
     */
    #handleParamChange(entry) {
        if (this.#disposed || this.#suppressCapture) {
            return;
        }

        const selectorKey = makeParamSelectorKey(entry.selector);
        if (this.#unpersistableKeys.has(selectorKey)) {
            return;
        }

        const value = this.#getCapturedParamValue(entry);
        if (value === undefined) {
            return;
        }

        // Skip redundant clear events: interaction handlers emit clears even
        // when selection is already empty, so if both live and stored selections
        // are empty, there is nothing to record in provenance.
        if (
            isSelectionParameter(entry.param) &&
            this.#isSelectionCleared(
                /** @type {import("@genome-spy/core/spec/parameter.js").SelectionParameter} */ (
                    entry.param
                ),
                value
            ) &&
            this.#isStoredSelectionCleared(
                entry,
                this.#getPresentEntries()[selectorKey]
            )
        ) {
            return;
        }

        const serialized = this.#serializeParamValue(entry, value);
        if (!serialized) {
            return;
        }

        if (this.#shouldUndoOnClear(entry, value, selectorKey)) {
            this.#cancelThrottledDispatch(selectorKey);
            this.#store.dispatch(ActionCreators.undo());
            return;
        }

        if (this.#shouldThrottle(entry.param)) {
            this.#getThrottledDispatch(selectorKey)(entry, serialized);
            return;
        }

        this.#dispatchParamChange(entry, serialized);
    }

    /**
     * Returns true when a clear should undo the last matching selection action.
     *
     * @param {BookmarkableParamEntry} entry
     * @param {any} value
     * @param {string} selectorKey
     * @returns {boolean}
     */
    #shouldUndoOnClear(entry, value, selectorKey) {
        if (!isSelectionParameter(entry.param)) {
            return false;
        }

        if (
            !this.#isSelectionCleared(
                /** @type {import("@genome-spy/core/spec/parameter.js").SelectionParameter} */ (
                    entry.param
                ),
                value
            )
        ) {
            return false;
        }

        const { past, present } = this.#store.getState().provenance;
        if (past.length === 0) {
            return false;
        }

        const lastAction = present.lastAction;
        if (!lastAction) {
            return false;
        }

        if (!paramProvenanceSlice.actions.paramChange.match(lastAction)) {
            return false;
        }

        const lastSelector = lastAction.payload.selector;

        if (makeParamSelectorKey(lastSelector) !== selectorKey) {
            return false;
        }

        const previous = past[past.length - 1];
        return this.#isStoredSelectionCleared(
            entry,
            previous.paramProvenance.entries[selectorKey]
        );
    }

    /**
     * @param {Parameter} param
     * @param {ParamValue | undefined} value
     * @returns {boolean}
     */
    #isSerializedSelectionCleared(param, value) {
        if (!value || !isSelectionParameter(param)) {
            return true;
        }

        if (value.type === "point") {
            return (
                (value.membership === "categories" ? value.values : value.keys)
                    .length === 0
            );
        }

        if (value.type === "pointExpand") {
            return false;
        }

        if (value.type === "interval") {
            const intervals = value.intervals ?? {};
            for (const interval of Object.values(intervals)) {
                if (interval && interval[0] != null && interval[1] != null) {
                    return false;
                }
            }
            return true;
        }

        return false;
    }

    /**
     * @param {BookmarkableParamEntry} entry
     * @param {ParamProvenanceEntry | undefined} stored
     * @returns {boolean}
     */
    #isStoredSelectionCleared(entry, stored) {
        // An absent history entry restores the declared default, which may be active.
        return stored
            ? this.#isSerializedSelectionCleared(entry.param, stored.value)
            : isSelectionParameter(entry.param) &&
                  this.#isSelectionCleared(
                      entry.param,
                      this.#getDefaultValue(entry)
                  );
    }

    /**
     * @param {Parameter} param
     * @returns {boolean}
     */
    #shouldThrottle(param) {
        if (isSelectionParameter(param)) {
            // Interval notifications already represent complete gestures.
            return !isIntervalSelectionConfig(asSelectionConfig(param.select));
        }

        return isVariableParameter(param) && Boolean(param.bind);
    }

    /**
     * @param {BookmarkableParamEntry} entry
     * @param {ParamValue} serialized
     */
    #dispatchParamChange(entry, serialized) {
        const action = paramProvenanceSlice.actions.paramChange({
            selector: entry.selector,
            value: serialized,
        });

        this.#intentExecutor.dispatch(action);
    }

    /**
     * @param {string} selectorKey
     * @returns {((entry: BookmarkableParamEntry, value: ParamValue) => void) & { cancel: () => void, flush: () => void }}
     */
    #getThrottledDispatch(selectorKey) {
        let throttled = this.#throttledDispatchers.get(selectorKey);
        if (!throttled) {
            /**
             * @param {BookmarkableParamEntry} entry
             * @param {ParamValue} value
             */
            const dispatchThrottled = (entry, value) => {
                if (this.#suppressCapture) {
                    return;
                }
                this.#dispatchParamChange(entry, value);
            };
            throttled = throttle(dispatchThrottled, THROTTLE_INTERVAL_MS);
            this.#throttledDispatchers.set(selectorKey, throttled);
        }
        return throttled;
    }

    /**
     * @param {string} selectorKey
     */
    #cancelThrottledDispatch(selectorKey) {
        const throttled = this.#throttledDispatchers.get(selectorKey);
        if (!throttled) {
            return;
        }
        throttled.cancel();
    }

    #clearThrottledDispatchers() {
        for (const throttled of this.#throttledDispatchers.values()) {
            throttled.cancel();
        }
        this.#throttledDispatchers.clear();
    }

    /**
     * @param {BookmarkableParamEntry} entry
     * @returns {any}
     */
    #getDefaultValue(entry) {
        return getDefaultParamValue(entry.param, entry.view.paramRuntime);
    }

    /**
     * @param {BookmarkableParamEntry} entry
     * @param {string} message
     * @returns {any}
     */
    #warnSelectionAndUseDefault(entry, message) {
        this.#warnSelection(entry.param, message);
        return this.#getDefaultValue(entry);
    }

    /**
     * @param {BookmarkableParamEntry} entry
     * @param {string} message
     * @returns {any}
     */
    #warnParamAndUseDefault(entry, message) {
        this.#warnParam(entry.param, message);
        return this.#getDefaultValue(entry);
    }

    /**
     * @param {BookmarkableParamEntry} entry
     * @param {"persist" | "restore"} purpose
     * @returns {string[] | undefined}
     */
    #getPointSelectionKeyFields(entry, purpose) {
        let keyFields;
        try {
            keyFields = getEncodingKeyFields(entry.view.getEncoding());
        } catch (error) {
            if (purpose === "persist") {
                this.#warnPersistSelection(
                    entry.param,
                    `will not be saved because encoding.key is invalid: ${error}`
                );
            } else {
                this.#warnSelection(
                    entry.param,
                    `cannot be restored because encoding.key is invalid: ${error}`
                );
            }
            return;
        }

        if (!keyFields) {
            if (purpose === "persist") {
                this.#warnPersistSelection(
                    entry.param,
                    "will not be saved to bookmarks because encoding.key is missing on the owning view."
                );
            } else {
                this.#warnSelection(
                    entry.param,
                    "cannot be restored because encoding.key is missing on the owning view."
                );
            }
            return;
        }

        return keyFields;
    }

    /**
     * Converts a live param value to a bookmark-friendly payload.
     *
     * @param {BookmarkableParamEntry} entry
     * @param {any} value
     * @returns {ParamValue | undefined}
     */
    #serializeParamValue(entry, value) {
        const param = entry.param;

        if (isSelectionParameter(param)) {
            const select = asSelectionConfig(param.select);

            if (isPointSelectionConfig(select)) {
                if (select.encodings) {
                    return {
                        type: "point",
                        membership: "categories",
                        encodings: [value.component],
                        values: Array.from(value.values, (category) => [
                            category,
                        ]),
                    };
                }

                const keyFields = this.#getPointSelectionKeyFields(
                    entry,
                    "persist"
                );
                if (!keyFields) {
                    return;
                }

                const keyTuples = getPointSelectionKeyTuples(value, keyFields);
                if (!keyTuples) {
                    return;
                }

                const readout = entry.view.getDataReadout();
                if (readout && readout.completed) {
                    try {
                        for (const keyTuple of keyTuples) {
                            readout.findDatumByKey(keyFields, keyTuple);
                        }
                    } catch (error) {
                        this.#warnPersistSelection(
                            param,
                            `will not be saved because encoding.key fields [${keyFields.join(
                                ", "
                            )}] are not unique in the current data: ${error}`
                        );
                        return;
                    }
                }

                return {
                    type: "point",
                    keyFields,
                    keys: keyTuples,
                };
            }

            if (isIntervalSelectionConfig(select)) {
                if (!isIntervalSelection(value)) {
                    this.#warnPersistSelection(
                        param,
                        "has no value yet and will not be saved."
                    );
                    return;
                }

                return serializeBookmarkableParamValue(
                    entry.view,
                    /** @type {ParamValue} */ (value)
                );
            }

            throw new Error(
                `Unsupported selection config for parameter "${param.name}".`
            );
        }

        if (isVariableParameter(param)) {
            return { type: "value", value };
        }

        return;
    }

    /**
     * Applies provenance entries to param runtime values, falling back to defaults.
     *
     * @param {Record<string, ParamProvenanceEntry>} entries
     */
    #applyProvenanceEntries(entries) {
        if (this.#disposed) return;
        this.#suppressCapture = true;
        try {
            const runtime = this.#root.paramRuntime;
            /** @type {(() => void)[]} */
            const records = [];
            runtime.runInTransaction(() => {
                const knownKeys = new Set(this.#entriesByKey.keys());
                const unusedKeys = new Set(Object.keys(entries));

                for (const entry of this.#entries) {
                    const selectorKey = makeParamSelectorKey(entry.selector);
                    unusedKeys.delete(selectorKey);
                    if (this.#unpersistableKeys.has(selectorKey)) {
                        continue;
                    }

                    const storedEntry = entries[selectorKey];
                    const apply = () => {
                        const value = storedEntry
                            ? this.#resolveStoredValue(entry, storedEntry)
                            : this.#getDefaultValue(entry);

                        if (this.#isLiveVariableTarget(entry, value)) {
                            return;
                        }

                        entry.view.paramRuntime.setValue(
                            entry.selector.param,
                            value,
                            {
                                animate: false,
                            }
                        );
                    };
                    const saved = storedEntry?.value;
                    if (
                        saved?.type === "pointExpand" ||
                        (saved?.type === "point" &&
                            saved.membership !== "categories")
                    ) {
                        records.push(apply);
                    } else apply();
                }

                for (const key of unusedKeys) {
                    if (!knownKeys.has(key)) {
                        const missing = entries[key];
                        const selector = missing.selector;
                        this.#warnMissingParamInScope(
                            selector.param,
                            selector.scope
                        );
                    }
                }
            });

            // Keep suppression active while deferred propagation is flushed.
            runtime.flushNow();
            // Resolve saved keys against the rows produced by the restored filters.
            if (records.length) {
                runtime.runInTransaction(() =>
                    records.forEach((apply) => apply())
                );
                runtime.flushNow();
            }
            this.#lastApplyPromise = runtime.whenPropagated();
        } finally {
            this.#suppressCapture = false;
        }
    }

    /**
     * @param {BookmarkableParamEntry} entry
     * @param {any} value
     * @returns {boolean}
     */
    #isLiveVariableTarget(entry, value) {
        return (
            isVariableParameter(entry.param) &&
            Object.is(
                entry.view.paramRuntime.getTargetValue(entry.selector.param),
                value
            )
        );
    }

    /**
     * @param {BookmarkableParamEntry} entry
     * @returns {any}
     */
    #getCapturedParamValue(entry) {
        const paramName = entry.selector.param;
        if (isVariableParameter(entry.param)) {
            return entry.view.paramRuntime.getTargetValue(paramName);
        }

        return entry.view.paramRuntime.getValue(paramName);
    }

    /**
     * Resolves after the latest provenance apply pass has run and param
     * propagation has settled.
     *
     * Sync barrier only: this does not wait for temporal/animation convergence.
     *
     * @param {{ signal?: AbortSignal, timeoutMs?: number }} [options]
     */
    async whenApplied(options) {
        // #applyProvenanceEntries is scheduled through queueMicrotask.
        await Promise.resolve();
        await this.#lastApplyPromise;
        return this.#root.paramRuntime.whenPropagated(options);
    }

    /**
     * Resolves a stored provenance entry to a runtime param value.
     *
     * @param {BookmarkableParamEntry} entry
     * @param {ParamProvenanceEntry} storedEntry
     * @returns {any}
     */
    #resolveStoredValue(entry, storedEntry) {
        const param = entry.param;
        const storedValue = storedEntry.value;

        if (isSelectionParameter(param)) {
            const select = asSelectionConfig(param.select);

            if (isPointSelectionConfig(select)) {
                if (select.encodings) {
                    if (
                        storedValue.type !== "point" ||
                        storedValue.membership !== "categories" ||
                        !Array.isArray(storedValue.encodings) ||
                        storedValue.encodings.length !== 1 ||
                        storedValue.encodings[0] !== select.encodings[0]
                    ) {
                        return this.#warnSelectionAndUseDefault(
                            entry,
                            "cannot be restored because the bookmark stored different categorical membership."
                        );
                    }
                    try {
                        return categorySelectionFromTuples(
                            select,
                            storedValue.values
                        );
                    } catch (error) {
                        return this.#warnSelectionAndUseDefault(
                            entry,
                            "cannot be restored: " + error
                        );
                    }
                }

                if (storedValue.type === "pointExpand") {
                    return this.#resolvePointExpansionSelection(
                        entry,
                        storedValue,
                        select
                    );
                }

                if (
                    storedValue.type !== "point" ||
                    storedValue.membership === "categories"
                ) {
                    return this.#warnSelectionAndUseDefault(
                        entry,
                        "cannot be restored because the bookmark stored a different selection type."
                    );
                }

                const keyFields = this.#getPointSelectionKeyFields(
                    entry,
                    "restore"
                );
                if (!keyFields) {
                    return this.#getDefaultValue(entry);
                }

                if (
                    !Array.isArray(storedValue.keyFields) ||
                    !Array.isArray(storedValue.keys) ||
                    storedValue.keys.some((tuple) => !Array.isArray(tuple))
                ) {
                    return this.#warnSelectionAndUseDefault(
                        entry,
                        "cannot be restored because the bookmark stores an invalid key tuple structure."
                    );
                }

                if (
                    storedValue.keyFields.length !== keyFields.length ||
                    storedValue.keyFields.some(
                        (fieldName, i) => fieldName !== keyFields[i]
                    )
                ) {
                    return this.#warnSelectionAndUseDefault(
                        entry,
                        `cannot be restored because the bookmark uses key fields [${storedValue.keyFields.join(
                            ", "
                        )}] but the view now uses [${keyFields.join(
                            ", "
                        )}]. Update encoding.key or recreate the bookmark.`
                    );
                }

                const keyTuples = storedValue.keys;
                const readout = entry.view.getDataReadout();
                if (!readout) {
                    return this.#warnSelectionAndUseDefault(
                        entry,
                        "cannot be restored because the view does not expose data for key lookup."
                    );
                }

                if (!readout.isPublicationReady()) {
                    this.#scheduleReapply(readout);
                    return this.#getDefaultValue(entry);
                }

                const selectionType = select.toggle ? "multi" : "single";
                let resolved;
                try {
                    resolved = resolvePointSelectionFromKeyTuples(
                        selectionType,
                        keyFields,
                        keyTuples,
                        (fields, tuple) => readout.findDatumByKey(fields, tuple)
                    );
                } catch (error) {
                    const message = String(error);
                    if (message.includes("Duplicate key detected")) {
                        this.#warnSelection(
                            param,
                            `cannot be restored because encoding.key fields [${keyFields.join(
                                ", "
                            )}] are not unique in the current data.`
                        );
                    } else {
                        this.#warnSelection(
                            param,
                            `cannot be restored due to an error: ${error}`
                        );
                    }
                    return this.#getDefaultValue(entry);
                }

                if (resolved.unresolved.length) {
                    this.#warnSelection(
                        param,
                        "has some points that could not be resolved. Ensure encoding.key is unique and present in the data."
                    );
                }

                return withSelectionSource(resolved.selection, entry.view);
            }

            if (isIntervalSelectionConfig(select)) {
                if (storedValue.type !== "interval") {
                    return this.#warnSelectionAndUseDefault(
                        entry,
                        "cannot be restored because the bookmark stored a different selection type."
                    );
                }

                const selection = /** @type {any} */ (
                    createIntervalSelection(select.encodings)
                );
                try {
                    const component = select.encodings?.find(
                        isGradientSelectionChannel
                    );
                    const intervals = decodeGradientIntervals(
                        storedValue.intervals
                    );
                    // Serialized cleared selections omit null components.
                    if (component)
                        validateGradientIntervals(
                            { ...selection.intervals, ...intervals },
                            component
                        );
                    this.#applyIntervals(entry.view, selection, intervals);
                    const originIntervals = this.#resolveOriginIntervals(
                        storedEntry.origin
                    );
                    if (originIntervals)
                        this.#applyIntervals(
                            entry.view,
                            selection,
                            originIntervals
                        );
                    if (component)
                        validateGradientIntervals(
                            selection.intervals,
                            component
                        );
                } catch (error) {
                    return this.#warnSelectionAndUseDefault(
                        entry,
                        `cannot be restored: ${error.message}`
                    );
                }

                return selection;
            }

            return this.#getDefaultValue(entry);
        }

        if (isVariableParameter(param)) {
            if (storedValue.type !== "value") {
                return this.#warnParamAndUseDefault(
                    entry,
                    "cannot be restored because the bookmark stored a different value type."
                );
            }
            return storedValue.value;
        }

        return this.#getDefaultValue(entry);
    }

    /**
     * @param {BookmarkableParamEntry} entry
     * @param {ParamValuePointExpand} storedValue
     * @param {import("@genome-spy/core/spec/parameter.js").PointSelectionConfig} select
     */
    #resolvePointExpansionSelection(entry, storedValue, select) {
        if (!select.toggle || select.encodings) {
            this.#warnSelection(
                entry.param,
                "cannot apply expansion because the target selection is not multi-point."
            );
            return this.#getDefaultValue(entry);
        }

        if (storedValue.operation !== "replace") {
            // TODO(app): Implement add/remove/toggle semantics for pointExpand.
            this.#warnSelection(
                entry.param,
                `uses unsupported operation "${storedValue.operation}". Only "replace" is supported in this version.`
            );
            return this.#getDefaultValue(entry);
        }

        if (!this.#getPointSelectionKeyFields(entry, "restore")) {
            return this.#getDefaultValue(entry);
        }

        const readout = entry.view.getDataReadout();
        if (!readout) {
            return this.#warnSelectionAndUseDefault(
                entry,
                "cannot apply expansion because the view does not expose data."
            );
        }

        if (!readout.isPublicationReady()) {
            this.#scheduleReapply(readout);
            return this.#getDefaultValue(entry);
        }

        const originDatum = this.#resolveExpansionOriginDatum(storedValue);
        if (!originDatum) {
            return this.#getDefaultValue(entry);
        }

        try {
            let predicate = normalizeSelectionExpansionMatcher(
                getPointExpandMatcher(storedValue),
                originDatum
            );
            predicate = withPartitionBy(
                predicate,
                storedValue.partitionBy,
                originDatum
            );
            const test = createSelectionExpansionPredicateFunction(predicate);

            /** @type {import("@genome-spy/core/data/dataReadout.js").Datum[]} */
            const matched = [];
            readout.visitData((datum) => {
                if (test(datum)) {
                    matched.push(datum);
                }
            });

            return withSelectionSource(
                createMultiPointSelection(matched),
                entry.view
            );
        } catch (error) {
            this.#warnSelection(
                entry.param,
                `cannot apply expansion due to an error: ${error}`
            );
            return this.#getDefaultValue(entry);
        }
    }

    /**
     * @param {ParamValuePointExpand} storedValue
     * @returns {import("@genome-spy/core/data/dataReadout.js").Datum | undefined}
     */
    #resolveExpansionOriginDatum(storedValue) {
        const origin = storedValue.origin;

        const originView = resolveViewSelector(this.#root, origin.view);
        if (!originView) {
            this.#warnOrigin(
                "the expansion origin view is missing in the current import scope."
            );
            return;
        }

        const originResolution = tryResolvePointExpandOriginDatum(
            originView,
            origin
        );
        switch (originResolution.reason) {
            case "ok":
                if (!originResolution.datum) {
                    this.#warnOrigin(
                        "the expansion origin datum is missing in current data."
                    );
                    return;
                }
                return originResolution.datum;
            case "missingReadout":
                this.#warnOrigin(
                    "the expansion origin view does not expose data."
                );
                return;
            case "readoutNotCompleted":
                this.#scheduleReapply(originResolution.readout);
                return;
            case "invalidOriginKeyTuple":
                this.#warnOrigin("the expansion origin key tuple is invalid.");
                return;
            case "missingEncodingKey":
                this.#warnOrigin(
                    "the expansion origin view does not define encoding.key."
                );
                return;
            case "incompatibleOriginKeyTuple":
                this.#warnOrigin(
                    "the expansion origin key tuple is incompatible with current encoding.key."
                );
                return;
            case "legacyKeyFieldsMismatch":
                this.#warnOrigin(
                    `the expansion origin key fields [${originResolution.legacyKeyFields.join(
                        ", "
                    )}] differ from current encoding.key [${originResolution.keyFields.join(
                        ", "
                    )}].`
                );
                return;
            case "lookupError":
                this.#warnOrigin(
                    "failed to resolve expansion origin datum: " +
                        String(originResolution.error)
                );
                return;
            default:
                throw new Error(
                    "Unknown origin resolution status: " +
                        JSON.stringify(originResolution)
                );
        }
    }

    /**
     * Re-applies provenance once data collection completes.
     *
     * @param {import("@genome-spy/core/data/dataReadout.js").DataReadout} readout
     */
    #scheduleReapply(readout) {
        if (this.#pendingReadouts.has(readout)) {
            return;
        }

        this.#pendingReadouts.add(readout);
        const unsubscribe = readout.observeOutcome(() => {
            if (!readout.isPublicationReady()) return;
            this.#pendingReadouts.delete(readout);
            unsubscribe();
            this.#applyProvenanceEntries(this.#getPresentEntries());
        });
        this.#disposers.push(unsubscribe);
    }

    /**
     * Applies interval values to a selection object.
     *
     * @param {View} view
     * @param {{ intervals: Record<string, [any, any] | null> }} selection
     * @param {Partial<Record<string, [any, any]>>} intervals
     */
    #applyIntervals(view, selection, intervals) {
        for (const [channel, interval] of Object.entries(intervals)) {
            if (interval) {
                const channelWithScale =
                    /** @type {import("@genome-spy/core/spec/channel.js").ChannelWithScale} */ (
                        channel
                    );
                const resolution = isGradientSelectionChannel(channel)
                    ? undefined
                    : view.getScaleResolution(channelWithScale);
                selection.intervals[channel] = [
                    resolution?.fromComplex
                        ? resolution.fromComplex(interval[0])
                        : interval[0],
                    resolution?.fromComplex
                        ? resolution.fromComplex(interval[1])
                        : interval[1],
                ];
            }
        }
    }

    /**
     * Rehydrates interval selections using an origin datum when available.
     *
     * @param {ParamOrigin | undefined} origin
     * @returns {Partial<Record<string, [any, any]>> | undefined}
     */
    #resolveOriginIntervals(origin) {
        if (!origin || origin.type !== "datum" || !origin.intervalSources) {
            return;
        }

        const originView = resolveViewSelector(this.#root, origin.view);
        if (!originView) {
            this.#warnOrigin(
                "the source view is missing. Using stored coordinates instead."
            );
            return;
        }

        const readout = originView.getDataReadout();
        if (!readout) {
            this.#warnOrigin(
                "the source view does not expose data. Using stored coordinates instead."
            );
            return;
        }

        if (!readout.isPublicationReady()) {
            this.#scheduleReapply(readout);
            return;
        }

        let datum;
        try {
            datum = readout.findDatumByKey([origin.keyField], [origin.key]);
        } catch (error) {
            this.#warnOrigin(`an error occurred: ${error}`);
            return;
        }

        if (!datum) {
            this.#warnOrigin(
                "the origin datum is missing. Using stored coordinates instead."
            );
            return;
        }

        /** @type {Partial<Record<string, [any, any]>>} */
        const intervals = {};

        for (const [channel, sources] of Object.entries(
            origin.intervalSources
        )) {
            const startField = sources.start;
            const endField = sources.end ?? sources.start;

            if (!startField || !endField) {
                continue;
            }

            const startAccessor = field(startField);
            const endAccessor = field(endField);
            intervals[channel] = [startAccessor(datum), endAccessor(datum)];
        }

        return intervals;
    }

    /**
     * Returns a short label for an import scope.
     *
     * @param {string[] | undefined} scope
     * @returns {string}
     */
    #formatScope(scope) {
        return JSON.stringify(scope ?? []);
    }

    /**
     * Queues a warning message for a parameter.
     *
     * @param {Parameter} param
     * @param {string} message
     */
    #warnParam(param, message) {
        this.#queueRestoreWarning(`Parameter "${param.name}" ${message}`);
    }

    /**
     * Queues a warning message for a selection parameter during restore.
     *
     * @param {Parameter} param
     * @param {string} message
     */
    #warnSelection(param, message) {
        this.#queueRestoreWarning(`Selection "${param.name}" ${message}`);
    }

    /**
     * Queues a warning message for a selection parameter during persistence.
     *
     * @param {Parameter} param
     * @param {string} message
     */
    #warnPersistSelection(param, message) {
        this.#queuePersistWarning(`Selection "${param.name}" ${message}`);
    }

    /**
     * Queues a warning message for selection origins.
     *
     * @param {string} message
     */
    #warnOrigin(message) {
        this.#queueRestoreWarning(
            `Cannot resolve selection origin: ${message}`
        );
    }

    /**
     * Queues a warning for missing parameters in the current import scope.
     *
     * @param {string} paramName
     * @param {string[] | undefined} scope
     */
    #warnMissingParamInScope(paramName, scope) {
        this.#queueRestoreWarning(
            `Cannot restore parameter "${paramName}" in import scope ${this.#formatScope(
                scope
            )}. The parameter is missing or no longer unique in that scope. Check import names and parameter names.`
        );
    }

    /**
     * Marks a parameter as unpersistable and queues a warning when needed.
     *
     * @param {BookmarkableParamEntry} entry
     * @param {string} selectorKey
     */
    #markUnpersistable(entry, selectorKey) {
        const param = entry.param;
        if (!isSelectionParameter(param)) {
            return;
        }

        const select = asSelectionConfig(param.select);
        if (!isPointSelectionConfig(select) || select.encodings) {
            return;
        }

        const keyFields = this.#getPointSelectionKeyFields(entry, "persist");
        if (!keyFields) {
            this.#unpersistableKeys.add(selectorKey);
        }
    }

    /**
     * Checks whether a selection is cleared/empty.
     *
     * @param {import("@genome-spy/core/spec/parameter.js").SelectionParameter} param
     * @param {any} value
     * @returns {boolean}
     */
    #isSelectionCleared(param, value) {
        const select = asSelectionConfig(param.select);
        if (isPointSelectionConfig(select)) {
            if (isCategorySelection(value)) {
                return value.values.size === 0;
            }
            if (isSinglePointSelection(value)) {
                return !value.datum;
            }
            if (isMultiPointSelection(value)) {
                return value.data.size === 0;
            }
            return true;
        }

        if (isIntervalSelectionConfig(select)) {
            return !isActiveIntervalSelection(value);
        }

        return false;
    }

    /**
     * Coalesces warnings so restore errors show a single dialog.
     *
     * @param {string} message
     */
    #queuePersistWarning(message) {
        if (this.#persistWarningsSeen.has(message)) {
            return;
        }

        this.#persistWarningsSeen.add(message);
        this.#pendingPersistWarnings.add(message);
        if (this.#persistWarningsScheduled) {
            return;
        }

        this.#persistWarningsScheduled = true;
        queueMicrotask(() => {
            this.#persistWarningsScheduled = false;
            const messages = Array.from(this.#pendingPersistWarnings);
            this.#pendingPersistWarnings.clear();

            if (!messages.length) {
                return;
            }

            const items = messages.map((msg) => html`<li>${msg}</li>`);
            showMessageDialog(
                html`<p>
                        Some interactive parameters cannot be saved to bookmarks
                        or provenance. The visualization is still usable, but
                        those selections will not be preserved.
                    </p>
                    <p>
                        To fix this, add <code>encoding.key</code> or set
                        <code>persist: false</code> on ephemeral params.
                    </p>
                    <ul>
                        ${items}
                    </ul>`,
                {
                    title: "Bookmark persistence warnings",
                    type: "warning",
                }
            );
        });
    }

    /**
     * Coalesces restore warnings so failures show a single dialog.
     *
     * @param {string} message
     */
    #queueRestoreWarning(message) {
        this.#pendingRestoreWarnings.add(message);
        if (this.#restoreWarningsScheduled) {
            return;
        }

        this.#restoreWarningsScheduled = true;
        queueMicrotask(() => {
            this.#restoreWarningsScheduled = false;
            const messages = Array.from(this.#pendingRestoreWarnings);
            this.#pendingRestoreWarnings.clear();

            if (!messages.length) {
                return;
            }

            const items = messages.map((msg) => html`<li>${msg}</li>`);
            showMessageDialog(
                html`<p>
                        The visualization loaded, but some parameter state from
                        the bookmark could not be restored. Selections and bound
                        inputs may differ from the saved state.
                    </p>
                    <ul>
                        ${items}
                    </ul>`,
                {
                    title: "Parameter restore warnings",
                    type: "warning",
                }
            );
        });
    }
}

/**
 * @param {ParamValuePointExpand} value
 * @returns {import("./selectionExpansionTypes.d.ts").SelectionExpansionMatcher}
 */
function getPointExpandMatcher(value) {
    if ("rule" in value && value.rule) {
        return value.rule;
    }

    if ("predicate" in value && value.predicate) {
        return value.predicate;
    }

    throw new Error(
        "Point expansion payload must contain either 'rule' or 'predicate'."
    );
}

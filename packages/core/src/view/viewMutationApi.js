import { positionBounds } from "../encoder/positionBounds.js";
import { registerViewRuntime } from "./viewRuntime.js";
import {
    copyDatum,
    copyInteractionDatum,
    getPublicFields,
} from "../data/copyDatum.js";
import runDataTransforms from "../data/runDataTransforms.js";
import { matchesViewport } from "../data/viewportDomain.js";
import { createSelectionPredicate } from "../encoder/encoder.js";
import { isContinuous, isDiscrete } from "vega-scale";
import ConcatView from "./concatView.js";
import GridView from "./gridView/gridView.js";
import LayerView from "./layerView.js";
import UnitView from "./unitView.js";
import {
    isImportSpec,
    isLayerSpec,
    isMultiscaleSpec,
    isUnitSpec,
} from "./viewSpecGuards.js";
import {
    getImportScopeInfo,
    getViewScopeChain,
    getViewSelector,
    registerViewScope,
    resolveViewSelector,
} from "./viewSelectors.js";
import { getViewIdentityRegistry } from "./viewIdentityRegistry.js";
import { getTopLevelSpecView } from "./viewFactory.js";
import { readBinaryData } from "../data/formats/readBinary.js";
import { createEmbedParamNamespace } from "../paramRuntime/embedParamApi.js";
import { cloneWithSpecOrigin } from "../utils/specOrigin.js";
import { bindDisposer } from "../utils/bindDisposer.js";
import { NamedDataBinding } from "../data/namedDataScope.js";
import { borrowColumns } from "../data/columnar/fromColumns.js";
import { applyVisibilityUpdate } from "../genomeSpy/viewDataVisibility.js";

/**
 * Error thrown by the public view mutation API.
 */
export class ViewMutationError extends Error {
    /**
     * @param {string} code
     * @param {string} message
     * @param {ErrorOptions} [options]
     */
    constructor(code, message, options) {
        super(message, options);
        this.name = "ViewMutationError";

        /**
         * Stable error code for programmatic handling.
         */
        this.code = code;
    }
}

/**
 * Creates the dataset API for declarations on the top-level input
 * specification.
 *
 * @param {{ viewRoot: import("./view.js").default }} genomeSpy
 * @param {() => boolean} [isActive]
 * @returns {import("../types/embedApi.js").DatasetApi}
 */
export function createTopLevelDatasetApi(genomeSpy, isActive) {
    const getRootView = () => genomeSpy.viewRoot;
    return createViewDatasetApi(
        () => getTopLevelSpecView(getRootView()),
        getRootView,
        isActive
    );
}

/**
 * @param {() => import("./view.js").default} getOwnerView
 * @param {() => import("./view.js").default} getRootView
 * @param {() => boolean} [isActive]
 * @returns {import("../types/embedApi.js").DatasetApi}
 */
function createViewDatasetApi(
    getOwnerView,
    getRootView,
    isActive = () => true
) {
    return {
        set(name, data) {
            ensureDatasetApiIsActive(isActive);
            const owner = getOwnerView();
            const binding = getOwnedNamedDataBinding(owner, name, getRootView);
            updateNamedDataBinding(
                owner,
                binding,
                data === undefined ? undefined : { rows: data }
            );
        },

        setColumns(name, data) {
            ensureDatasetApiIsActive(isActive);
            const owner = getOwnerView();
            const binding = getOwnedNamedDataBinding(owner, name, getRootView);
            const block = borrowColumns(data);
            updateNamedDataBinding(owner, binding, {
                files: [{ file: { type: "file" }, block }],
            });
        },

        async load(name, data, format) {
            ensureDatasetApiIsActive(isActive);
            const owner = getOwnerView();
            const binding = getOwnedNamedDataBinding(owner, name, getRootView);
            const generation = binding.beginUpdate();
            const formatType = format?.type ?? "unknown";
            const checkCurrentLoad = () => {
                ensureDatasetApiIsActive(isActive);
                const currentBinding = getOwnedNamedDataBinding(
                    owner,
                    name,
                    getRootView
                );
                return (
                    currentBinding === binding &&
                    binding.isCurrentUpdate(generation)
                );
            };

            let decoded;
            try {
                decoded = await readBinaryData(data, format);
            } catch (error) {
                if (!checkCurrentLoad()) {
                    return;
                }
                throw new ViewMutationError(
                    "datasetLoadFailed",
                    `Cannot load named dataset "${name}" as ${formatType}: ${getErrorMessage(error)}`,
                    { cause: error }
                );
            }

            if (!checkCurrentLoad()) {
                return;
            }

            updateNamedDataBinding(owner, binding, decoded);
        },

        reset(name) {
            ensureDatasetApiIsActive(isActive);
            const owner = getOwnerView();
            const binding = getOwnedNamedDataBinding(owner, name, getRootView);
            updateNamedDataBinding(owner, binding);
        },
    };
}

/**
 * @param {() => boolean} isActive
 */
function ensureDatasetApiIsActive(isActive) {
    if (!isActive()) {
        throw new ViewMutationError(
            "staleEmbed",
            "Cannot update named data through a finalized embed."
        );
    }
}

/**
 * @param {unknown} error
 */
function getErrorMessage(error) {
    return error instanceof Error ? error.message : String(error);
}

/**
 * @param {import("./view.js").default} view
 * @param {() => import("./view.js").default} getRootView
 */
function isLiveView(view, getRootView) {
    const root = getRootView();
    return view === root || Boolean(root?.getDescendants?.().includes(view));
}

/**
 * @param {import("./view.js").default} view
 * @param {string} name
 * @param {() => import("./view.js").default} [getRootView]
 * @returns {import("../data/namedDataScope.js").NamedDataBinding}
 */
function getOwnedNamedDataBinding(view, name, getRootView) {
    if (getRootView && !isLiveView(view, getRootView)) {
        throw new ViewMutationError(
            "staleHandle",
            "Cannot update named data through a stale view handle."
        );
    }
    if (typeof name !== "string" || !name.length) {
        throw new ViewMutationError(
            "invalidNamedData",
            "Named dataset name must be a non-empty string."
        );
    }

    const local = view.namedDataScope.getLocalBinding(name);
    if (local instanceof NamedDataBinding) return local;
    if (local) {
        throw new ViewMutationError(
            "namedDataReadOnly",
            `Derived dataset "${name}" is read-only.`
        );
    }
    const inherited = view.namedDataScope.findDeclaredBinding(name);
    if (inherited) {
        throw new ViewMutationError(
            "namedDataOwnerMismatch",
            'Named dataset "' +
                name +
                "\" is declared by an ancestor view. Use the dataset owner's handle."
        );
    }

    throw new ViewMutationError(
        "namedDataNotDeclared",
        'View does not declare named dataset "' +
            name +
            "\". Add it to the view's datasets object before updating it."
    );
}

/**
 * Publish owner-local data from a generated view, including before activation.
 * @param {import("./view.js").default} view
 * @param {string} name
 * @param {import("../data/dataReadout.js").Datum[]} data
 */
export function updateViewDataset(view, name, data) {
    updateNamedDataBinding(view, getOwnedNamedDataBinding(view, name), {
        rows: data,
    });
}

/**
 * @param {import("./view.js").default} view
 * @param {import("../data/namedDataScope.js").NamedDataBinding} binding
 * @param {import("../data/namedDataScope.js").NamedDatasetInput} [data]
 */
function updateNamedDataBinding(view, binding, data) {
    view.context.dataFlow.updateNamedDataBinding(binding, data);
    view.context.animator.requestRender();
}

/**
 * @typedef {{
 *   depth: number,
 *   queue: Promise<void>,
 *   failed: boolean,
 *   error: unknown | undefined,
 *   requestedLayoutReflow: boolean,
 *   restoreLayoutReflow: () => void,
 *   requestMotion?: boolean
 * }} TransactionState
 * @typedef {<T>(operation: () => Promise<T>, removalRoot?: import("./view.js").default) => Promise<T>} RunViewMutation
 * @typedef {{
 *   getOverride: (view: import("./view.js").default) => boolean | undefined,
 *   setOverride: (view: import("./view.js").default, value: boolean | undefined) => void,
 * }} ViewVisibilityStore
 */

/** @type {ViewVisibilityStore} */
const localVisibility = {
    getOverride: (view) => view.visibilityOverride,
    setOverride(view, value) {
        view.visibilityOverride = value;
    },
};

/**
 * Creates the public view hierarchy API for a GenomeSpy instance.
 *
 * @param {{ viewRoot: import("./view.js").default } & Partial<import("../types/interactionApi.d.ts").InteractionApi>} genomeSpy
 * @param {() => boolean} [isActive]
 * @param {RunViewMutation} [runMutation] Internal host lifecycle boundary; receives the subtree root for removals and runs inside the mutation queue.
 * @param {ViewVisibilityStore} [visibilityStore] Internal host owner of manual choices.
 * @returns {import("../types/embedApi.js").ViewApi}
 */
export function createViewMutationApi(
    genomeSpy,
    isActive = () => true,
    runMutation = (operation) => operation(),
    visibilityStore = localVisibility
) {
    /**
     * @typedef {import("../types/embedApi.js").ViewAddress} ViewAddress
     * @typedef {import("../types/embedApi.js").ViewHandle} ViewHandle
     * @typedef {import("../view/viewUtilTypes.d.ts").ViewSelector} ViewSelector
     */

    /** @type {WeakMap<import("./view.js").default, import("../types/embedApi.js").ViewHandle>} */
    const handlesByView = new WeakMap();

    /** @type {WeakMap<import("../types/embedApi.js").ViewHandle, import("./view.js").default>} */
    const viewsByHandle = new WeakMap();

    const interactionApi =
        /** @type {import("../types/interactionApi.d.ts").InteractionApi} */ (
            /** @type {unknown} */ (genomeSpy)
        );

    let queue = Promise.resolve();

    /** @type {TransactionState | undefined} */
    let activeTransaction;

    /**
     * @returns {import("./view.js").default}
     */
    function getRootView() {
        return genomeSpy.viewRoot;
    }

    /**
     * @param {import("./view.js").default} view
     * @returns {import("../types/embedApi.js").ViewHandleType}
     */
    function getHandleType(view) {
        if (view instanceof ConcatView) {
            return "concat";
        } else if (view instanceof LayerView) {
            return "layer";
        } else if (view instanceof UnitView) {
            return "unit";
        } else if (view instanceof GridView) {
            return "grid";
        } else {
            return "unknown";
        }
    }

    /**
     * @param {import("./view.js").default} view
     * @returns {ViewSelector | undefined}
     */
    function getSelector(view) {
        if (!view.explicitName) {
            return undefined;
        }

        try {
            return getViewSelector(view);
        } catch {
            return undefined;
        }
    }

    /**
     * @param {import("./view.js").default} view
     * @returns {import("../types/embedApi.js").ViewHandle}
     */
    function getHandle(view) {
        let handle = handlesByView.get(view);
        if (handle) {
            return handle;
        }

        const id = getViewIdentityRegistry(getRootView()).getId(view);

        handle = {
            id,

            get name() {
                return view.explicitName;
            },

            get selector() {
                return getSelector(view);
            },

            get type() {
                return getHandleType(view);
            },

            isAlive: () => isActive() && isLiveView(view, getRootView),

            parent: () => {
                if (!handle.isAlive() || !view.layoutParent) {
                    return undefined;
                }

                return getHandle(view.layoutParent);
            },

            children: () => {
                const children = getLayoutChildren(view);
                if (!handle.isAlive() || !children) {
                    return [];
                }

                return children.map((child) => getHandle(child));
            },

            data: {
                read(options) {
                    ensureLiveHandle(view);
                    if (
                        !Number.isSafeInteger(options?.limit) ||
                        options.limit < 0
                    ) {
                        throw new Error(
                            "Data reads require a nonnegative safe integer limit."
                        );
                    }
                    if (!(view instanceof UnitView)) {
                        throw new Error("Data reads require a unit view.");
                    }
                    const readout = view.getDataReadout();
                    if (!readout?.isPublicationReady()) {
                        throw new Error("View data is not ready.");
                    }

                    const matches = createDataReadPredicate(
                        view,
                        options.scope
                    );
                    const fields = getPublicFields(view);
                    const rows = [];
                    for (const datum of readout.getData()) {
                        if (!matches(datum)) continue;
                        if (rows.length === options.limit)
                            return { rows, truncated: true };
                        rows.push(copyDatum(datum, fields));
                    }
                    return { rows, truncated: false };
                },

                transform(options) {
                    for (const name of /** @type {const} */ ([
                        "inputLimit",
                        "limit",
                    ])) {
                        if (
                            !Number.isSafeInteger(options?.[name]) ||
                            options[name] < 0
                        )
                            throw new Error(
                                name + " must be a nonnegative safe integer."
                            );
                    }
                    const input = handle.data.read({
                        scope: options.scope,
                        limit: options.inputLimit,
                    });
                    if (input.truncated)
                        throw new Error(
                            "Analysis input exceeds inputLimit. Narrow the scope or raise inputLimit."
                        );
                    return runDataTransforms(
                        input.rows,
                        options.transform,
                        options.limit
                    );
                },
            },

            datasets: createViewDatasetApi(() => view, getRootView, isActive),

            params: createEmbedParamNamespace(view, {
                isActive,
                isLive: () => isLiveView(view, getRootView),
                registerDisposer: (disposer) => view.registerDisposer(disposer),
            }),

            marks: createViewMarksApi(view),

            visibility: createViewVisibilityApi(view),
        };

        handlesByView.set(view, handle);
        viewsByHandle.set(handle, view);
        return handle;
    }

    /**
     * @param {import("./view.js").default} view
     * @returns {import("../types/embedApi.js").ViewVisibilityApi}
     */
    function createViewVisibilityApi(view) {
        return {
            get locallyVisible() {
                ensureLiveHandle(view);
                return view.isLocallyVisible();
            },
            get staticDefault() {
                ensureLiveHandle(view);
                return view.visibilityIsExpression
                    ? undefined
                    : view.isVisibleInSpec();
            },
            get override() {
                ensureLiveHandle(view);
                return visibilityStore.getOverride(view);
            },
            setOverride: (value) =>
                enqueue(async () => {
                    ensureLiveHandle(view);
                    if (view.visibilityIsExpression) {
                        throw new ViewMutationError(
                            "expressionControlledVisibility",
                            "View visibility is controlled by an expression."
                        );
                    }
                    if (value !== undefined && typeof value !== "boolean") {
                        throw new TypeError(
                            "Visibility override must be a boolean or undefined."
                        );
                    }
                    const previous = visibilityStore.getOverride(view);
                    const wasVisible = view.isVisible();
                    const root = getRootView();
                    try {
                        await applyVisibilityUpdate(root, view, () =>
                            visibilityStore.setOverride(view, value)
                        );
                    } catch (error) {
                        // An eager worker can reject its first result after
                        // binding has already marked the view initialized.
                        if (
                            !view.isDisposed &&
                            !wasVisible &&
                            view.isVisible()
                        ) {
                            await applyVisibilityUpdate(root, view, () =>
                                visibilityStore.setOverride(view, previous)
                            );
                        }
                        throw error;
                    }
                }),
        };
    }

    /**
     * @param {import("./view.js").default} view
     * @returns {import("../types/embedApi.js").MarksApi}
     */
    function createViewMarksApi(view) {
        return {
            subscribe(type, listener) {
                ensureLiveHandle(view);
                return bindDisposer(
                    (disposer) => view.registerDisposer(disposer),
                    interactionApi.subscribeMarkEvent(view, type, (event) =>
                        listener({
                            sourceEvent: event.sourceEvent,
                            point: toPublicPoint(event.point),
                            hit: toPublicMarkHit(event.hit),
                        })
                    )
                );
            },

            observeHover(listener) {
                ensureLiveHandle(view);
                return bindDisposer(
                    (disposer) => view.registerDisposer(disposer),
                    interactionApi.subscribeHover(view, (hit) =>
                        listener(hit ? toPublicMarkHit(hit) : undefined)
                    )
                );
            },

            pick(point) {
                ensureLiveHandle(view);
                return interactionApi.pick(point, view).then((result) =>
                    result.status === "hit"
                        ? {
                              status: "hit",
                              hit: toPublicMarkHit(result.hit),
                          }
                        : result
                );
            },
        };
    }

    /**
     * @param {import("../types/interactionApi.js").InternalMarkHit} hit
     * @returns {import("../types/embedApi.js").MarkHit}
     */
    function toPublicMarkHit(hit) {
        const datum = copyInteractionDatum(
            hit.datum,
            getPublicFields(hit.mark.unitView)
        );
        return {
            view: getHandle(hit.mark.unitView),
            uniqueId: hit.uniqueId,
            ...(hit.facetId === undefined
                ? {}
                : { facetId: hit.facetId.slice() }),
            datum,
        };
    }

    /**
     * @param {import("../view/layout/point.js").default} point
     * @returns {{ readonly x: number, readonly y: number }}
     */
    function toPublicPoint(point) {
        return Object.freeze({ x: point.x, y: point.y });
    }

    function ensureEmbedIsActive() {
        if (!isActive()) {
            throw new ViewMutationError(
                "staleEmbed",
                "Cannot use an API handle after the embed was finalized."
            );
        }
    }

    /** @param {import("./view.js").default} view */
    function ensureLiveHandle(view) {
        ensureEmbedIsActive();
        if (!isLiveView(view, getRootView)) {
            throw new ViewMutationError(
                "staleHandle",
                "Cannot use an API handle for a removed view."
            );
        }
    }

    /**
     * @param {import("./view.js").default} view
     * @returns {import("./view.js").default[] | undefined}
     */
    function getLayoutChildren(view) {
        const children = /** @type {{ children?: unknown }} */ (view).children;
        return Array.isArray(children)
            ? /** @type {import("./view.js").default[]} */ (children)
            : undefined;
    }

    /**
     * @param {ViewAddress} address
     * @returns {import("../types/embedApi.js").ViewHandle | undefined}
     */
    function resolve(address) {
        if (address === "root") {
            return getHandle(getRootView());
        } else if (isViewHandle(address)) {
            return viewsByHandle.has(address) && address.isAlive()
                ? address
                : undefined;
        } else if (isViewSelector(address)) {
            const view = resolveViewSelector(getRootView(), address);
            return view ? getHandle(view) : undefined;
        } else {
            throw new ViewMutationError(
                "invalidAddress",
                'View address must be a handle, selector, or "root".'
            );
        }
    }

    /**
     * @param {ViewAddress} address
     * @returns {import("../types/embedApi.js").ViewHandle}
     */
    function get(address) {
        const handle = resolve(address);
        if (handle) {
            return handle;
        }

        if (isViewHandle(address) && viewsByHandle.has(address)) {
            throw new ViewMutationError(
                "staleHandle",
                "Stale view handle no longer refers to a live view."
            );
        }

        throw new ViewMutationError(
            "unresolvedAddress",
            "View address did not resolve to a live view."
        );
    }

    /**
     * @param {ViewAddress} address
     * @returns {import("./view.js").default}
     */
    function getView(address) {
        const handle = get(address);
        const view = viewsByHandle.get(handle);
        if (!view) {
            throw new ViewMutationError(
                "invalidAddress",
                "View handle is not owned by this GenomeSpy instance."
            );
        }

        return view;
    }

    /**
     * @param {ViewAddress} address
     * @returns {import("../types/embedApi.js").ViewLayoutBounds | undefined}
     */
    function getLayoutBounds(address) {
        const handle = resolve(address);
        if (!handle) {
            return undefined;
        }

        const view = viewsByHandle.get(handle);
        const coords = view?.coords;
        if (!coords) {
            return undefined;
        }

        return {
            x: coords.x,
            y: coords.y,
            width: coords.width,
            height: coords.height,
        };
    }

    /**
     * @param {() => void} listener
     * @returns {() => void}
     */
    function subscribeToLayout(listener) {
        const context = getRootView().context;
        /** @type {Parameters<typeof context.addBroadcastListener>[1]} */
        const notify = ({ type }) => {
            if (type === "layoutPresented" || !context.layoutMotion?.active)
                listener();
        };
        context.addBroadcastListener("layoutComputed", notify);
        context.addBroadcastListener("layoutPresented", notify);

        return () => {
            context.removeBroadcastListener("layoutComputed", notify);
            context.removeBroadcastListener("layoutPresented", notify);
        };
    }

    /**
     * @template T
     * @param {() => T | Promise<T>} operation
     * @returns {Promise<T>}
     */
    function enqueue(operation) {
        if (activeTransaction) {
            return enqueueTransactionOperation(activeTransaction, operation);
        }

        return enqueueTopLevelOperation(operation);
    }

    /**
     * @template T
     * @param {() => T | Promise<T>} operation
     * @returns {Promise<T>}
     */
    function enqueueTopLevelOperation(operation) {
        const next = queue.then(operation, operation);
        queue = next.then(clearQueueValue, clearQueueValue);
        return next;
    }

    /**
     * @template T
     * @param {TransactionState} transaction
     * @param {() => T | Promise<T>} operation
     * @returns {Promise<T>}
     */
    function enqueueTransactionOperation(transaction, operation) {
        const next = transaction.queue.then(operation, operation);
        transaction.queue = next.then(clearQueueValue, (error) => {
            transaction.failed = true;
            transaction.error = error;
        });
        return next;
    }

    /**
     * @returns {void}
     */
    function clearQueueValue() {}

    /**
     * @returns {TransactionState}
     */
    function beginTransaction() {
        const transaction = activeTransaction;
        if (transaction) {
            transaction.depth++;
            return transaction;
        }

        const context = getRootView().context;
        const requestLayoutReflow = context.requestLayoutReflow;
        /** @type {TransactionState} */
        const topLevelTransaction = {
            depth: 1,
            queue: Promise.resolve(),
            failed: false,
            error: undefined,
            requestedLayoutReflow: false,
            restoreLayoutReflow: () => {
                context.requestLayoutReflow = requestLayoutReflow;
                if (topLevelTransaction.requestedLayoutReflow) {
                    requestLayoutReflow.call(context);
                }
            },
        };

        context.requestLayoutReflow = () => {
            topLevelTransaction.requestedLayoutReflow = true;
        };
        activeTransaction = topLevelTransaction;
        return topLevelTransaction;
    }

    /**
     * @param {TransactionState} transaction
     * @param {boolean} succeeded
     * @returns {void}
     */
    function endTransaction(transaction, succeeded) {
        if (!succeeded) transaction.requestMotion = false;
        transaction.depth--;

        if (transaction.depth === 0) {
            const motion = getRootView().context.layoutMotion;
            if (motion && transaction.requestMotion) motion.requested = true;
            transaction.restoreLayoutReflow();
            activeTransaction = undefined;
        }
    }

    /**
     * Mutations may enqueue more mutations from promise continuations. Keep
     * draining until the transaction queue stops changing.
     *
     * @param {TransactionState} transaction
     * @returns {Promise<void>}
     */
    async function waitForTransactionQueue(transaction) {
        let currentQueue;
        do {
            currentQueue = transaction.queue;
            await currentQueue;
        } while (transaction.queue !== currentQueue);
    }

    /**
     * @template T
     * @param {(views: import("../types/embedApi.js").ViewApi) => T | Promise<T>} callback
     * @returns {Promise<T>}
     */
    async function runTransaction(callback) {
        const transaction = beginTransaction();
        const previouslyFailed = transaction.failed;
        /** @type {T | undefined} */
        let result;
        /** @type {unknown} */
        let callbackError;
        let callbackFailed = false;

        try {
            result = await callback(api);
        } catch (error) {
            callbackError = error;
            callbackFailed = true;
        }

        await waitForTransactionQueue(transaction);

        try {
            if (callbackFailed) {
                throw callbackError;
            }

            if (transaction.failed && transaction.failed !== previouslyFailed) {
                throw transaction.error;
            }

            return /** @type {T} */ (result);
        } finally {
            endTransaction(transaction, !callbackFailed && !transaction.failed);
        }
    }

    /**
     * @param {ViewAddress} parentAddress
     * @param {import("../spec/view.js").ViewSpec | import("../spec/view.js").ImportSpec} spec
     * @param {import("../types/embedApi.js").InsertViewOptions} [options]
     * @returns {Promise<ViewHandle>}
     */
    function insert(parentAddress, spec, options = {}) {
        return enqueue(async () => {
            const parentView = getView(parentAddress);
            const childCount = getMutableContainerChildCount(parentView);
            const index = getInsertIndex(options.index, childCount);
            const scopeName = getInsertScopeName(spec, options);

            if (scopeName !== undefined && typeof scopeName === "string") {
                ensureScopeNameIsAvailable(parentView, scopeName);
            }

            return runMutation(async () => {
                const childView = await addChildToMutableContainer(
                    parentView,
                    parentView.context.getSpecOrigin
                        ? cloneWithSpecOrigin(spec)
                        : structuredClone(spec),
                    index
                );

                if (options.scope !== undefined) {
                    registerViewScope(childView, options.scope);
                }

                return getHandle(childView);
            });
        });
    }

    /**
     * @param {import("./view.js").default} parentView
     * @returns {number}
     */
    function getMutableContainerChildCount(parentView) {
        if (
            !(parentView instanceof ConcatView) &&
            !(parentView instanceof LayerView)
        ) {
            throw new ViewMutationError(
                "unsupportedContainer",
                "Only concat and layer views support child insertion."
            );
        }

        const children = getLayoutChildren(parentView);
        if (!children) {
            throw new ViewMutationError(
                "unsupportedContainer",
                "Mutable container does not expose layout children."
            );
        }

        return children.length;
    }

    /**
     * @param {import("./view.js").default} parentView
     * @param {import("../spec/view.js").ViewSpec | import("../spec/view.js").ImportSpec} childSpec
     * @param {number} index
     * @returns {Promise<import("./view.js").default>}
     */
    async function addChildToMutableContainer(parentView, childSpec, index) {
        if (parentView instanceof ConcatView) {
            return parentView.addChildSpec(childSpec, index);
        } else if (parentView instanceof LayerView) {
            if (!isLayerChildSpec(childSpec)) {
                throw new ViewMutationError(
                    "unsupportedChildSpec",
                    "Layer views accept only unit, layer, multiscale, or import specs as children."
                );
            }

            return parentView.addChildSpec(childSpec, index);
        }

        throw new ViewMutationError(
            "unsupportedContainer",
            "Only concat and layer views support child insertion."
        );
    }

    /**
     * @param {number | undefined} index
     * @param {number} childCount
     * @returns {number}
     */
    function getInsertIndex(index, childCount) {
        const insertIndex = index ?? childCount;

        if (!Number.isInteger(insertIndex)) {
            throw new ViewMutationError(
                "invalidIndex",
                "Insert index must be an integer."
            );
        }

        if (insertIndex < 0 || insertIndex > childCount) {
            throw new ViewMutationError(
                "invalidIndex",
                "Insert index must be between 0 and the current child count."
            );
        }

        return insertIndex;
    }

    /**
     * @param {import("../spec/view.js").ViewSpec | import("../spec/view.js").ImportSpec} spec
     * @param {import("../types/embedApi.js").InsertViewOptions} options
     * @returns {string | null | undefined}
     */
    function getInsertScopeName(spec, options) {
        const importScopeName =
            isImportSpec(spec) && "name" in spec ? spec.name : undefined;

        if (
            options.scope !== undefined &&
            importScopeName !== undefined &&
            options.scope !== importScopeName
        ) {
            throw new ViewMutationError(
                "scopeMismatch",
                "Insert scope must match the import instance name."
            );
        }

        return options.scope ?? importScopeName;
    }

    /**
     * @param {import("./view.js").default} parentView
     * @param {string} scopeName
     */
    function ensureScopeNameIsAvailable(parentView, scopeName) {
        const parentScope = getViewScopeChain(parentView);
        const targetScope = parentScope.concat(scopeName);

        getRootView().visit((view) => {
            const info = getImportScopeInfo(view);
            if (
                info &&
                info.name === scopeName &&
                scopesEqual(getViewScopeChain(view), targetScope)
            ) {
                throw new ViewMutationError(
                    "duplicateScope",
                    'Scope "' + scopeName + '" already exists.'
                );
            }
        });
    }

    /**
     * @param {string[]} a
     * @param {string[]} b
     * @returns {boolean}
     */
    function scopesEqual(a, b) {
        if (a.length !== b.length) {
            return false;
        }

        return a.every((value, index) => value === b[index]);
    }

    /**
     * @param {import("../spec/view.js").ViewSpec | import("../spec/view.js").ImportSpec} spec
     * @returns {spec is import("../spec/view.js").UnitSpec | import("../spec/view.js").LayerSpec | import("../spec/view.js").MultiscaleSpec | import("../spec/view.js").ImportSpec}
     */
    function isLayerChildSpec(spec) {
        if (isImportSpec(spec)) {
            return true;
        }

        const viewSpec = /** @type {import("../spec/view.js").ViewSpec} */ (
            spec
        );
        return (
            isUnitSpec(viewSpec) ||
            isLayerSpec(viewSpec) ||
            isMultiscaleSpec(viewSpec)
        );
    }

    /**
     * @param {ViewAddress} targetAddress
     * @returns {Promise<void>}
     */
    function remove(targetAddress) {
        return enqueue(async () => {
            const targetView = getView(targetAddress);
            if (targetView === getRootView() || !targetView.layoutParent) {
                throw new ViewMutationError(
                    "cannotRemoveRoot",
                    "Removing the root view is not supported."
                );
            }

            const parentView = targetView.layoutParent;
            const children = getLayoutChildren(parentView);
            if (!children) {
                throw new ViewMutationError(
                    "unsupportedContainer",
                    "Parent view does not expose layout children."
                );
            }

            const index = children.indexOf(targetView);
            if (index < 0) {
                throw new ViewMutationError(
                    "invalidHierarchy",
                    "Target view is not a child of its layout parent."
                );
            }

            getMutableContainerChildCount(parentView);
            targetView.assertCanDisposeSubtree();
            await runMutation(
                () => removeChildFromMutableContainer(parentView, index),
                targetView
            );
        });
    }

    /**
     * @param {import("./view.js").default} parentView
     * @param {number} index
     */
    async function removeChildFromMutableContainer(parentView, index) {
        if (parentView instanceof ConcatView) {
            await parentView.removeChildAt(index);
        } else if (parentView instanceof LayerView) {
            await parentView.removeChildAt(index);
        } else {
            throw new ViewMutationError(
                "unsupportedContainer",
                "Only concat and layer views support child removal."
            );
        }
    }

    /**
     * @param {ViewAddress} targetAddress
     * @param {import("../types/embedApi.js").MoveViewOptions} options
     * @returns {Promise<ViewHandle>}
     */
    function move(targetAddress, options) {
        return enqueue(async () => {
            const targetView = getView(targetAddress);
            if (targetView === getRootView() || !targetView.layoutParent) {
                throw new ViewMutationError(
                    "cannotMoveRoot",
                    "Moving the root view is not supported."
                );
            }

            const parentView = targetView.layoutParent;
            const children = getLayoutChildren(parentView);
            if (!children) {
                throw new ViewMutationError(
                    "unsupportedContainer",
                    "Parent view does not expose layout children."
                );
            }

            const fromIndex = children.indexOf(targetView);
            if (fromIndex < 0) {
                throw new ViewMutationError(
                    "invalidHierarchy",
                    "Target view is not a child of its layout parent."
                );
            }

            if (!options) {
                throw new ViewMutationError(
                    "invalidIndex",
                    "Move options with an index are required."
                );
            }

            const index = getMoveIndex(options.index, children.length - 1);
            getMutableContainerChildCount(parentView);
            return runMutation(async () => {
                await moveChildWithinMutableContainer(
                    parentView,
                    fromIndex,
                    index
                );
                const motion = parentView.context.layoutMotion;
                if (motion && fromIndex !== index) {
                    if (activeTransaction)
                        activeTransaction.requestMotion = true;
                    else motion.requested = true;
                }
                return getHandle(targetView);
            });
        });
    }

    /**
     * @param {number | undefined} index
     * @param {number} remainingChildCount
     * @returns {number}
     */
    function getMoveIndex(index, remainingChildCount) {
        if (!Number.isInteger(index)) {
            throw new ViewMutationError(
                "invalidIndex",
                "Move index must be an integer."
            );
        }

        if (index < 0 || index > remainingChildCount) {
            throw new ViewMutationError(
                "invalidIndex",
                "Move index must be between 0 and the remaining child count."
            );
        }

        return index;
    }

    /**
     * @param {import("./view.js").default} parentView
     * @param {number} fromIndex
     * @param {number} index
     */
    async function moveChildWithinMutableContainer(
        parentView,
        fromIndex,
        index
    ) {
        if (parentView instanceof ConcatView) {
            await parentView.moveChildAt(fromIndex, index);
        } else if (parentView instanceof LayerView) {
            parentView.moveChildAt(fromIndex, index);
        } else {
            throw new ViewMutationError(
                "unsupportedContainer",
                "Only concat and layer views support child reordering."
            );
        }
    }

    /** @type {import("../types/embedApi.js").ViewApi} */
    const api = {
        root: () => getHandle(getRootView()),

        resolve,

        get,

        getLayoutBounds,

        subscribeToLayout,

        insert,

        remove,

        move,

        transaction: (callback) =>
            activeTransaction
                ? runTransaction(callback)
                : enqueueTopLevelOperation(() =>
                      runMutation(() => runTransaction(callback))
                  ),
    };

    registerViewRuntime(api, {
        ensureActive: ensureEmbedIsActive,
        getRoot: getRootView,
        getView,
        getHandle,
    });
    return api;
}

/**
 * Reads data-space membership with the same predicates as existing selections
 * and viewport-derived domains. Indexing is deliberately outside this read path.
 * @param {UnitView} view
 * @param {"all" | "viewport" | {selection: string}} scope
 * @returns {(datum: import("../data/dataReadout.js").Datum) => boolean}
 */
function createDataReadPredicate(view, scope) {
    if (scope === "all") return () => true;

    if (
        scope &&
        typeof scope === "object" &&
        typeof scope.selection === "string"
    ) {
        const selection = view.paramRuntime.findSelectionCapability(
            scope.selection
        );
        if (selection?.type !== "interval") {
            throw new Error(
                "Brush reads require an interval selection. Read point records through getSelection().getValue().data."
            );
        }
        // Reject conditional positions instead of choosing one field branch.
        for (const { component } of selection.components) {
            getReadPositionAccessor(view, /** @type {"x" | "y"} */ (component));
            getReadPositionAccessor(
                view,
                /** @type {"x2" | "y2"} */ (component + "2")
            );
        }
        return createSelectionPredicate(
            { param: scope.selection, empty: false },
            view.mark.encoding,
            view.paramRuntime,
            view.mark.defaultHitTestMode
        );
    }
    if (scope !== "viewport")
        throw new Error(
            "Data reads require an all, viewport, or named interval-selection scope."
        );

    /** @type {import("../data/viewportDomain.js").ViewportConstraint[]} */
    const constraints = [];
    for (const channel of /** @type {const} */ (["x", "y"])) {
        const accessor = getReadPositionAccessor(view, channel);
        if (!accessor) continue;
        const resolution = view.getEncodingScaleResolution(channel);
        const type = resolution.getScale().type;
        if (!isContinuous(type) || isDiscrete(type)) {
            throw new Error(
                "Viewport reads require continuous positional scales."
            );
        }
        const domain = resolution.getDomain();
        const accessor2 = getReadPositionAccessor(
            view,
            channel === "x" ? "x2" : "y2"
        );
        constraints.push({
            channel,
            ...positionBounds(view.mark, channel, accessor, accessor2),
            domain: [
                Math.min(domain[0], domain.at(-1)),
                Math.max(domain[0], domain.at(-1)),
            ],
        });
    }
    if (!constraints.length)
        throw new Error("Viewport reads require a scaled positional encoding.");
    return (datum) =>
        constraints.every((constraint) => matchesViewport(datum, constraint));
}

/**
 * @param {UnitView} view
 * @param {"x" | "x2" | "y" | "y2"} channel
 */
function getReadPositionAccessor(view, channel) {
    if ((channel === "x" || channel === "y") && view.hasMixedScales(channel)) {
        throw new Error(
            "Scoped data reads cannot combine different endpoint scales on " +
                channel +
                "."
        );
    }
    const encoder = view.mark.encoders[channel];
    if (!encoder) return undefined;
    if (encoder.branches.length !== 1)
        throw new Error(
            "Scoped data reads do not support conditional positional encodings."
        );
    const accessor = encoder.branches[0].accessor;
    return accessor.scaleChannel ? accessor : undefined;
}

/**
 * @param {unknown} address
 * @returns {address is import("../types/embedApi.js").ViewHandle}
 */
function isViewHandle(address) {
    return (
        typeof address === "object" &&
        address !== null &&
        typeof (/** @type {any} */ (address).isAlive) === "function"
    );
}

/**
 * @param {unknown} address
 * @returns {address is import("../view/viewUtilTypes.d.ts").ViewSelector}
 */
function isViewSelector(address) {
    return (
        typeof address === "object" &&
        address !== null &&
        Array.isArray(/** @type {any} */ (address).scope) &&
        typeof (/** @type {any} */ (address).view) === "string"
    );
}

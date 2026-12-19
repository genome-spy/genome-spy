import { createTableProcessor } from "@genome-spy/core/data/worker/tableRunner.js";
import ConcatView from "@genome-spy/core/view/concatView.js";
import { createTestViewContext } from "@genome-spy/core/view/testUtils.js";
import { initializeColumnarViewData } from "@genome-spy/core/data/columnarViewBinding.js";
import { initializeViewGuides } from "@genome-spy/core/view/gridView/guideViewSync.js";
import { getDefaultThemeColorsParams } from "@genome-spy/core/config/defaultThemeColors.js";

import setupStore from "../state/setupStore.js";
import IntentExecutor from "../state/intentExecutor.js";
import Provenance from "../state/provenance.js";
import SampleView from "../sampleView/sampleView.js";
import CompositeAttributeInfoSource from "../sampleView/compositeAttributeInfoSource.js";

/**
 * @typedef {import("@genome-spy/core/types/viewContext.js").default} ViewContext
 * @typedef {import("@genome-spy/app/spec/sampleView.js").SampleSpec} SampleSpec
 * @typedef {ReturnType<setupStore>} AppStore
 * @typedef {object} StoreStub
 * @prop {() => any} getState
 * @prop {(listener: () => void) => () => void} subscribe
 * @prop {() => number} getListenerCount
 * @prop {(nextState: any) => void} setState
 * @typedef {object} SampleHierarchyStub
 * @prop {{ attributeNames: string[], attributeDefs: Record<string, any>, entities: Record<string, any> }} sampleMetadata
 * @prop {{ entities: Record<string, { indexNumber: number }> }} sampleData
 * @typedef {import("@genome-spy/core/view/concatView.js").default & {
 *   spec: { samples: import("@genome-spy/app/spec/sampleView.js").SampleDef },
 *   sampleHierarchy: SampleHierarchyStub,
 *   compositeAttributeInfoSource: { addAttributeInfoSource: (name: string, resolver: (attribute: any) => any) => void, removeAttributeInfoSource: (name: string, resolver?: (attribute: any) => any) => void, attributeInfoSourcesByType: Record<string, any> },
 *   provenance: { store: StoreStub, getPresentState: () => any },
 *   locationManager: { clipBySummary: (coords: import("@genome-spy/core/view/layout/rectangle.js").default) => import("@genome-spy/core/view/layout/rectangle.js").default },
 *   findSampleForMouseEvent: (event: any) => any,
 *   makePeekMenuItem: () => any,
 *   actions: { filterByNominal: any },
 *   dispatchAttributeAction: (action: any) => void,
 * }} SampleViewStub
 */

/**
 * @param {{ context?: ViewContext }} [options]
 */
export function createAppTestContext(options = {}) {
    const context = options.context ?? createTestViewContext();
    const store = setupStore();
    const intentExecutor = new IntentExecutor(store);
    const provenance = new Provenance(store);

    context.animator =
        /** @type {import("@genome-spy/core/utils/animator.js").default} */ (
            /** @type {any} */ ({
                transition: /** @type {() => Promise<void>} */ (
                    () => Promise.resolve()
                ),
                requestTransition:
                    /** @type {(callback: () => void) => void} */ (
                        (callback) => callback()
                    ),
                // Callbacks run synchronously, so none remain to cancel.
                cancelTransition: /** @type {() => void} */ (() => undefined),
                requestRender: /** @type {() => void} */ (() => undefined),
            })
        );
    context.requestLayoutReflow = () => undefined;
    context.updateTooltip = () => undefined;
    context.getCurrentHover = () => undefined;

    return {
        context,
        store,
        provenance,
        intentExecutor,
    };
}

/**
 * @param {any} initialState
 * @returns {StoreStub}
 */
export function createStoreStub(initialState) {
    let state = initialState;
    /** @type {Set<() => void>} */
    const listeners = new Set();

    return {
        getState: () => state,
        subscribe: (listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        getListenerCount: () => listeners.size,
        setState: (nextState) => {
            state = nextState;
            for (const listener of Array.from(listeners)) {
                listener();
            }
        },
    };
}

/**
 * @param {{
 *   context: ViewContext,
 *   store: StoreStub,
 *   sampleHierarchy: SampleHierarchyStub,
 * }} options
 * @returns {SampleViewStub}
 */
export function createSampleViewStub(options) {
    const view = new ConcatView(
        {
            hconcat: [],
            params: [
                {
                    name: "_sampleRowIds",
                    value: Object.keys(
                        options.sampleHierarchy.sampleData.entities
                    ),
                },
                { name: "_sampleRowCuts", value: [] },
                { name: "_sampleRowGap", value: 0 },
                { name: "_sampleRowStep", value: 1 },
            ],
        },
        options.context,
        null,
        null,
        "sample"
    );

    const sampleView = /** @type {SampleViewStub} */ (view);

    sampleView.spec = {
        ...view.spec,
        samples:
            /** @type {import("@genome-spy/app/spec/sampleView.js").SampleDef} */ ({}),
    };
    sampleView.sampleHierarchy = options.sampleHierarchy;
    sampleView.compositeAttributeInfoSource =
        new CompositeAttributeInfoSource();
    sampleView.provenance = {
        store: options.store,
        getPresentState: () => ({}),
    };
    sampleView.locationManager = {
        /** @type {(coords: import("@genome-spy/core/view/layout/rectangle.js").default) => import("@genome-spy/core/view/layout/rectangle.js").default} */
        clipBySummary: (coords) => coords,
    };
    sampleView.findSampleForMouseEvent = () => undefined;
    sampleView.makePeekMenuItem = () => ({});
    sampleView.actions = { filterByNominal: () => ({}) };
    sampleView.dispatchAttributeAction = () => undefined;

    return sampleView;
}

/**
 * @param {{
 *   spec: SampleSpec,
 *   context?: ViewContext,
 *   initializeFlow?: boolean,
 *   disableGroupUpdates?: boolean,
 *   samples?: import("../sampleView/state/sampleState.js").Sample[],
 * }} options
 * @returns {Promise<{ view: SampleView, context: ViewContext, store: AppStore }>}
 */
export async function createSampleViewForTest(options) {
    const {
        spec,
        context: suppliedContext,
        initializeFlow = true,
        disableGroupUpdates = true,
        samples,
    } = options;
    const { context, store, provenance, intentExecutor } = createAppTestContext(
        {
            context: suppliedContext,
        }
    );

    // Direct construction bypasses the factory's root parameter defaults.
    const view = new SampleView(
        { ...spec, params: getDefaultThemeColorsParams(spec.params) },
        context,
        null,
        null,
        "samples",
        provenance,
        intentExecutor
    );

    await view.initializeChildren();
    await initializeViewGuides(view);

    if (disableGroupUpdates) {
        view.sampleGroupView.updateGroups = () => undefined;
    }
    if (samples) store.dispatch(view.actions.setSamples({ samples }));
    if (initializeFlow) {
        await initializeColumnarViewData(
            /** @type {import("@genome-spy/core/view/view.js").default} */ (
                /** @type {unknown} */ (view)
            )
        );
    }

    return { view, context, store };
}

/** @param {import("@genome-spy/core/types/viewContext.js").default} context */
export function installWorker(context) {
    context.dataflowWorkerFactory = () => {
        const compute = createTableProcessor();
        return /** @type {Worker} */ (
            /** @type {unknown} */ ({
                terminate() {},
                /** @this {Worker} @param {Parameters<typeof compute>[0]} job */
                postMessage(job) {
                    // A message arrives in a later task, after the App has
                    // finished applying synchronous visibility and param changes.
                    const data = compute(structuredClone(job));
                    setTimeout(
                        () =>
                            this.onmessage(
                                new MessageEvent("message", {
                                    data: structuredClone(data),
                                })
                            ),
                        0
                    );
                },
            })
        );
    };
}

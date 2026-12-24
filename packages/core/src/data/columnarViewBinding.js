import {
    Graph,
    IdentifierPool,
    createCollect,
    createIdentifier,
    createLinearizeGenomicCoordinate,
    createMergeFacets,
    createPublish,
} from "./columnar/index.js";
import { unitFieldRequirements } from "./worker/fieldRequirements.js";
import ColumnarReadout from "./columnarReadout.js";
import { fieldPath, locatedFieldPath } from "./columnar/fields.js";
import { bindRetainedFields } from "./columnar/retainedFields.js";
import {
    bindColumnarOperator,
    getLocusGenome,
    linearizationAssembly,
} from "./columnarOperators.js";
import {
    broadcastSubtreeDataReady,
    initializeBoundViews,
    loadDataSourceOnce,
} from "./flowInit.js";
import { toSourceUpdate } from "./sources/sourcePublication.js";
import { NamedDataBinding } from "./namedDataScope.js";
import createDataSource from "./sources/dataSourceFactory.js";
import IntervalUrlSource from "./sources/lazy/intervalUrlSource.js";
import NamedSource, { isNamedData } from "./sources/namedSource.js";
import UrlSource from "./sources/urlSource.js";
import { getAuxiliaryDataInput } from "./transforms/auxiliaryData.js";
import { isFieldDef } from "../encoder/channelDef.js";
import { getRetainedFieldDefs } from "../encoder/metadataChannels.js";
import {
    encodingFieldDiagnostic,
    isScaleAccessor,
} from "../encoder/accessor.js";
import { annotateSpecError } from "../utils/specError.js";
import UnitView from "../view/unitView.js";
import {
    getCompareParamsForView,
    inheritsFacetData,
    linearizeLocusAccess,
    validateFacetTransform,
} from "../view/flowBuilder.js";
import { isFacetSpec } from "../view/viewSpecGuards.js";
import { getOutputDeclarations } from "../view/transformOutputDeclarations.js";
import {
    getInitializationDependencies,
    initializeWithVisibility,
} from "../genomeSpy/viewDataVisibility.js";

/** @typedef {symbol} Handle */
/** @typedef {import("../spec/channel.js").ChannelWithScale} ChannelWithScale */
/** @typedef {import("../view/view.js").default} View */
/** @typedef {import("./sources/dataSource.js").default} DataSource */
/** @typedef {import("./columnar/graph.js").SourceUpdate} SourceUpdate */
/** @typedef {import("../paramRuntime/types.js").ParamRef<unknown>} ParamRef */
/** @typedef {import("../spec/transform.js").TransformParams} Transform */
/** @typedef {import("./flowOutput.js").default} FlowOutput */
/** @typedef {{handle: Handle, source: DataSource, owners: Set<View>, initialLoad?: Promise<void>}} SourceBinding */
/** @typedef {{view: View, worker?: View, handles: Set<Handle>, sources: Set<SourceBinding>, subscriptions: (() => void)[], relation?: Handle, sourceDependencies?: readonly SourceBinding[], linearizedX?: import("../spec/channel.js").Encoding["x"], dataSource?: DataSource, readout?: ColumnarReadout, binding: boolean}} BoundView */
/** @typedef {{delay: number, timer?: ReturnType<typeof setTimeout>}} ReplayTimer */
/** @typedef {{assembly?:ReturnType<typeof linearizationAssembly>, preserveExisting?:boolean, locate?:import("./columnar/fields.js").LocateField}} GeneratedStep */
/** @typedef {{location?: import("../types/embedApi.js").SpecLocation, spec?:Transform, generated?:GeneratedStep, facetBindings?:Readonly<Record<string,string>>}} TransformOrigin */

const fieldPassthrough = new Set([
    "filter",
    "collect",
    "sample",
    "identifier",
    "publish",
]);

/** @param {import("./columnar/graph.js").Operator} operator @param {string} field */
function fieldOrigin(operator, field) {
    return fieldPassthrough.has(operator.name)
        ? "input"
        : operator.fieldOrigin?.(field);
}

/**
 * Generated operators can read encoding fields before the mark is evaluated.
 * @param {View} view
 * @param {import("../spec/channel.js").Channel} channel
 * @param {import("../spec/channel.js").ChannelDef | undefined} declaration
 */
function bindEncodingField(view, channel, declaration) {
    if (!isFieldDef(declaration)) return fieldPath;
    const { field } = declaration;
    const diagnostic = encodingFieldDiagnostic(
        view.paramRuntime,
        channel,
        declaration
    );
    return (/** @type {string} */ name) =>
        locatedFieldPath(name, name === field ? diagnostic : undefined);
}

/**
 * Keep diagnostics for installed steps without retaining a detached view.
 * @param {View} view
 * @param {Pick<import("../spec/channel.js").Encoding, "sample" | "x">} encoding
 * @returns {import("./columnar/fields.js").LocateField}
 */
function locateCollectField(view, encoding) {
    const x = bindEncodingField(view, "x", encoding.x);
    const sample = bindEncodingField(view, "sample", encoding.sample);
    return (field, property) =>
        property === "groupby" ? sample(field) : x(field);
}

/** @param {Transform[]} transforms */
function leadingProjection(transforms = []) {
    const excluded = new Set();
    for (const spec of transforms) {
        if (spec.type !== "project") break;
        if (Array.isArray(spec.fields)) {
            try {
                const fields = spec.fields.map((field) => fieldPath(field)[0]);
                if (fields.every((name) => !excluded.has(name)))
                    return [...new Set(fields)].sort();
            } catch {
                // Project binding reports invalid field paths with their spec location.
            }
            break;
        }
        if (!Array.isArray(spec.exclude)) break;
        for (const name of spec.exclude) excluded.add(name);
    }
}

/**
 * Attach the columnar graph before initializing its Core consumers.
 * @param {View} root
 * @param {(dataFlow: import("./dataFlow.js").default) => void} [onDataFlowBuilt]
 */
export async function initializeColumnarViewData(root, onDataFlowBuilt) {
    const binding = new ColumnarViewBinding(root);
    root.context.columnarBinding = binding;
    try {
        await binding.initialize(onDataFlowBuilt);
    } catch (error) {
        root.disposeSubtree({ checkDependencies: false });
        root.context.columnarBinding = undefined;
        throw error;
    }
}

/** Binds authored Core views to one columnar graph and owns its scheduled work. */
export default class ColumnarViewBinding {
    #graph = new Graph();
    #identifierPool = new IdentifierPool();

    /** @type {import("./worker/placement.js").WorkerBindings | undefined} */
    #workers;

    /** @type {Map<ColumnarReadout, PromiseWithResolvers<void> & { attaching: boolean }> | undefined} */
    #initialWorkerWaits;

    /** @type {Map<Handle, import("./columnar/deferredWork.js").Completion> | undefined} */
    #completions;

    #publicationRevision = 0;
    /** @type {Map<View, BoundView>} */
    #views = new Map();
    /** @type {Map<unknown, SourceBinding>} */
    #sources = new Map();
    /** @type {Map<import("./namedDataScope.js").DerivedDatasetBinding, Handle>} */
    #tables = new Map();
    /** @type {Map<ParamRef, FlowOutput>} */
    #claimedOutputs = new Map();
    /** @type {Map<FlowOutput, Handle>} */
    #produced = new Map();
    /** @type {Map<Handle, FlowOutput>} */
    #outputs = new Map();
    /** @type {Map<Handle, ColumnarReadout>} */
    #readouts = new Map();
    /** @type {WeakMap<import("./columnar/collector.js").Snapshot, ReadonlyMap<Handle, AbortSignal>>} */
    #publicationLoads = new WeakMap();

    /** @type {Map<Handle, TransformOrigin>} */
    #transformOrigins = new Map();
    /** @type {Map<Handle, Map<string, number>>} Zero keeps an indexed expression input plain. */
    #dictionaryHints = new Map();
    /** @type {Set<Handle>} */
    #authoredIdentifiers = new Set();
    /** @type {Map<Handle, View>} */
    #facetScopes = new Map();
    /** @type {Map<Handle, readonly ChannelWithScale[]>} */
    #domainSensitiveChannels = new Map();
    /** @type {Map<Handle, import("./sources/sourcePublication.js").SourcePublication>} */
    #pendingSources = new Map();
    /** @type {Map<Handle, ParamRef>} */
    #pendingParameters = new Map();
    /** @type {(() => void)[]} */
    #encodingRewrites = [];
    /** @type {Map<Handle, number>} */
    #replayRequests = new Map();
    /** @type {Map<Handle, ReplayTimer>} */
    #timers = new Map();

    /** @type {Set<Handle>} */
    #initializingEndpoints = new Set();

    #initializing = true;

    /** @param {View} root */
    constructor(root) {
        this.root = root;
        this.runtime = root.paramRuntime;
    }

    /** Changes when any endpoint publishes or loses its accepted snapshot. */
    get publicationRevision() {
        return this.#publicationRevision;
    }

    *debugNodes() {
        /** @type {Map<Handle, View>} */
        const owners = new Map();
        /** @type {Map<Handle, DataSource>} */
        const sources = new Map();
        for (const { view, handles } of this.#views.values()) {
            for (const handle of handles) owners.set(handle, view);
        }
        for (const {
            handle,
            source,
            owners: views,
        } of this.#sources.values()) {
            owners.set(handle, views.values().next().value);
            sources.set(handle, source);
        }
        for (const node of this.#graph.debugNodes()) {
            const source = sources.get(node.handle);
            yield {
                ...node,
                requestedFields: source?.requestedFields,
                view: owners.get(node.handle),
                params:
                    this.#transformOrigins.get(node.handle)?.spec ??
                    (source && "params" in source ? source.params : undefined),
                domainSensitiveScaleChannels:
                    this.#domainSensitiveChannels.get(node.handle) ?? [],
            };
        }
    }

    /** @param {(dataFlow: import("./dataFlow.js").default) => void} [onDataFlowBuilt] */
    async initialize(onDataFlowBuilt) {
        await initializeWithVisibility(this.root, () => {
            const { required } = getInitializationDependencies(this.root);
            return this.initializeViews(this.root, required, onDataFlowBuilt);
        });
    }

    /**
     * Attach a batch of views to the live graph. Existing sources keep their
     * accepted input and remain active while this batch waits for its loaders.
     * @param {View} root
     * @param {Iterable<View>} views
     * @param {(dataFlow: import("./dataFlow.js").default) => void} [onDataFlowBuilt]
     */
    async initializeViews(root, views, onDataFlowBuilt) {
        const { bound, rewrites } = this.#bindViews(views);
        const { dataFlow, textMetrics } = root.context;
        const placingWorkers = bound.some(
            (view) => this.#views.get(view).worker
        );
        let requests;
        if (placingWorkers) {
            // Reserve this batch during the lazy import. A failed first show
            // must not leave the view initialized with an empty readout.
            for (const view of bound)
                view._setDataInitializationState("pending");
            try {
                const { WorkerBindings } =
                    await import("./worker/placement.js");
                if (root.isDisposed) return;
                this.#workers ??= new WorkerBindings(
                    this.#graph,
                    (handle) => this.#sourceForHandle(handle),
                    (output, reply) => {
                        if (!this.#workers.callbacks.has(output)) return;
                        (this.#completions ??= new Map()).set(output, reply);
                        this.#requestSettlement();
                        this.runtime.flushNow();
                    }
                );
                requests = this.#workers.place(
                    root.context,
                    bound.map((view) => this.#views.get(view)),
                    this.#transformOrigins,
                    this.#identifierPool
                );
            } catch (error) {
                this.disposeViews(bound);
                for (const view of bound)
                    view._setDataInitializationState("none");
                throw error;
            }
        }
        if (this.#workers?.callbacks.size) {
            for (const view of bound) {
                const { readout, relation } = this.#views.get(view);
                if (readout)
                    readout.hasDeferredInput =
                        this.#graph.attachDeferredInputs(relation);
            }
        }
        // Placement can reject this batch. Keep authored locus encodings
        // intact until the transforms they reference will survive a retry.
        for (const rewrite of rewrites) rewrite();
        const units = initializeBoundViews(bound, requests?.requestDomains);
        requests?.requestUnitOutputs(units);
        this.#graph.planProjections();
        this.#refreshDictionaryHints();
        onDataFlowBuilt?.(dataFlow);
        const attaching = !this.#initializing;
        const sources = this.#initializing
            ? this.#sources.values()
            : new Set(
                  bound.flatMap((view) => [
                      ...this.#views.get(view).sources,
                      ...this.#sourceBindings(view),
                  ])
              ).values();

        await textMetrics.waitUntilReady();
        await Promise.all(
            sources
                .filter(({ source }) => !source.disposed)
                .map(
                    (binding) =>
                        (binding.initialLoad ??= loadDataSourceOnce(
                            binding.source
                        ))
                )
        );

        // Evaluate the new endpoints together as part of the initiating
        // operation, so its caller receives processing errors and can roll back.
        for (const view of bound) {
            for (const handle of this.#views.get(view)?.handles ?? [])
                this.#initializingEndpoints.delete(handle);
        }
        this.#initializing = false;
        this.#requestSettlement();
        this.runtime.flushNow();
        await this.runtime.whenPropagated();
        // App discovers sample IDs once, at subtreeDataReady. Give the
        // initial eager worker views the same first-publication barrier as inserts.
        if (placingWorkers || (attaching && this.#workers?.callbacks.size)) {
            await Promise.all(
                bound.map((view) => this.#waitForFirstResult(view, attaching))
            );
        }
        broadcastSubtreeDataReady(root);
    }

    /**
     * Wait for a new eager consumer only when its input is already running.
     * A compatible intermediate publication suffices during continuous input.
     * @param {View} view
     * @param {boolean} attaching
     */
    #waitForFirstResult(view, attaching) {
        const owner = this.#views.get(view);
        const readout = owner?.readout;
        if (!readout || readout.completed) return;
        if (readout.failure) {
            if (
                attaching &&
                this.#workers.callbacks.has(readout.failure.origin)
            )
                return Promise.reject(readout.failure.error);
            // An independent side input may already have failed. A worker
            // reply need not change that failure or notify this readout.
            return;
        }
        const inputs = this.#sourceBindings(view);
        if (inputs.some(({ source }) => "ensureViewportData" in source)) return;

        // A reactive change can cancel the first eager load before its
        // replacement has supplied any input to the worker graph.
        const loading = inputs.some(
            ({ source }) =>
                "workerLoad" in source && source.workerLoad && !source.completed
        );
        if (!loading && !this.#graph.hasPendingInput(owner.relation)) return;

        /** @type {PromiseWithResolvers<void>} */
        const wait = Promise.withResolvers();
        // Initial launch reports failed endpoints independently. A live
        // insertion must reject the transaction so it can roll back.
        (this.#initialWorkerWaits ??= new Map()).set(readout, {
            ...wait,
            attaching,
        });
        return wait.promise.finally(() =>
            this.#initialWorkerWaits.delete(readout)
        );
    }

    /** @param {Iterable<View>} views */
    #bindViews(views) {
        for (const view of this.root.getDescendants()) {
            for (const output of view.flowOutputs)
                this.#claimedOutputs.set(output.value, output);
        }
        // Binding is synchronous and only appends owners, including ones
        // reached recursively through a data parent or a named publication.
        const first = this.#views.size;
        try {
            for (const view of views) this.#bind(view);
            return {
                bound: Array.from(this.#views.keys().drop(first)),
                rewrites: this.#encodingRewrites,
            };
        } catch (error) {
            this.disposeViews(this.#views.keys().drop(first));
            throw error;
        } finally {
            this.#claimedOutputs.clear();
            this.#encodingRewrites = [];
        }
    }

    /** @param {View} view */
    readout(view) {
        return this.#views.get(view)?.readout;
    }

    /** @param {View} view */
    dataSource(view) {
        return this.#views.get(view)?.dataSource;
    }

    /** @param {View} view */
    getDomainSensitiveScaleChannels(view) {
        /** @type {Set<ChannelWithScale>} */
        const channels = new Set();
        const relation = this.#views.get(view)?.relation;
        if (relation === undefined) return channels;
        for (const handle of this.#graph.primaryPath(relation)) {
            for (const channel of this.#domainSensitiveChannels.get(handle) ??
                [])
                channels.add(channel);
        }
        return channels;
    }

    /** @param {View} view */
    *sourceDependencies(view) {
        for (const { source } of this.#sourceBindings(view)) yield source;
    }

    /** @param {View} view */
    *linearizedCoordinates(view) {
        const relation = this.#views.get(view)?.relation;
        if (relation === undefined) return;
        for (const handle of this.#graph.primaryPath(relation)) {
            const spec = this.#transformOrigins.get(handle)?.spec;
            if (spec?.type === "linearizeGenomicCoordinate") yield spec;
        }
    }

    /** @param {View} view */
    #sourceBindings(view) {
        const owner = this.#views.get(view);
        if (owner?.relation === undefined) return [];

        // Readiness follows this view's own inputs, even in a shared worker.
        if (!owner.sourceDependencies) {
            const handles = new Set(
                this.#graph.sourceDependencies(owner.relation, "lineage")
            );
            owner.sourceDependencies = this.#sources
                .values()
                .filter(({ handle }) => handles.has(handle))
                .toArray();
        }
        return owner.sourceDependencies;
    }

    /** @param {View} view @returns {Handle | undefined} */
    #bind(view) {
        const previous = this.#views.get(view);
        if (previous) {
            if (previous.binding)
                throw new Error(
                    `Circular columnar data dependency for ${view.getPathString()}.`
                );
            return previous.relation;
        }
        /** @type {BoundView} */
        const owner = {
            view,
            handles: new Set(),
            sources: new Set(),
            subscriptions: [],
            binding: true,
        };
        this.#views.set(view, owner);
        const { data, transform, execution } = view.spec;
        let producer = view.dataParent;
        /** @type {Handle | undefined} */
        let relation;
        if (data) {
            const input = this.#input(
                data,
                owner,
                leadingProjection(transform),
                execution === "worker"
            );
            relation = input.handle;
            owner.dataSource = input.source;
            producer = input.producer;
        } else if (producer) {
            relation = this.#bind(producer);
        }

        // Placement follows the primary data producer, including named tables.
        // An independent source starts locally even under a worker view.
        if (execution === "worker") owner.worker = view;
        else if (execution === undefined)
            owner.worker = this.#views.get(producer)?.worker;
        else if (execution !== "main")
            throw new Error("Invalid execution on " + view.getPathString());

        if (transform) {
            relation = this.#bindTransforms(
                relation,
                transform,
                owner,
                inheritsFacetData(view)
            );

            const source = owner.dataSource;
            if (
                source instanceof IntervalUrlSource &&
                source.shareKey == null &&
                !source.requestedFields &&
                !transform.some(
                    (s) => s.type === "branch" || s.type === "publish"
                )
            ) {
                // Future children can read the entire output of this view.
                // Only its own transforms can bound a fixed source request.
                /** @type {import("./columnar/graph.js").FieldDemand} */
                let fields = "*";
                for (const handle of this.#graph.primaryPath(relation)) {
                    const operator = this.#graph.getOperator(handle);
                    if (!operator) break;
                    fields = operator.inputFields?.(fields) ?? "*";
                }
                if (fields !== "*") source.requestKnownFields(fields);
            }
        }

        /**
         * Keep local operators until placement. Locus specs also describe
         * rewritten fields to downstream encoders.
         * @param {Transform} spec
         * @param {import("./columnar/graph.js").Operator} operator
         * @param {GeneratedStep} [generated]
         */
        const append = (spec, operator, generated = {}) => {
            relation = this.#own(
                owner,
                this.#graph.transform(relation, operator)
            );
            if (owner.worker || spec.type === "linearizeGenomicCoordinate")
                this.#transformOrigins.set(relation, { spec, generated });
        };

        if (isFacetSpec(view.spec)) {
            const groupby = view.getFacetFields();
            append({ type: "collect", groupby }, createCollect({ groupby }));
            this.#collect(owner, relation);
        } else if (view instanceof UnitView) {
            if (!relation)
                throw new Error(
                    `A unit view (${view.getPathString()}) has no data source.`
                );
            view.mark.initializeRecordIdentity();
            const linearize = linearizeLocusAccess(view);
            if (linearize) {
                owner.linearizedX = linearize.rewrittenEncoding.x;
                this.#encodingRewrites.push(linearize.rewrite);
                for (const { spec, resolution } of linearize.transforms) {
                    const genome = getLocusGenome(
                        view,
                        spec.channel,
                        resolution
                    );
                    // The assembly is fixed for this binding. A live parameter
                    // would prevent projecting a still-visible async result.
                    const assembly = linearizationAssembly(genome);
                    append(
                        spec,
                        createLinearizeGenomicCoordinate(spec, assembly),
                        { assembly }
                    );
                }
            }
            if (view.mark.requiresRecordIdentity()) {
                const preserveExisting = this.#graph
                    .primaryPath(relation)
                    .some((handle) => this.#authoredIdentifiers.has(handle));
                append(
                    { type: "identifier" },
                    createIdentifier(this.#identifierPool, preserveExisting),
                    { preserveExisting }
                );
            }
            const groupby = view
                .getLayoutAncestors()
                .some((ancestor) => isFacetSpec(ancestor.spec))
                ? undefined
                : view.getFacetFields();
            const sort = getCompareParamsForView(
                view,
                linearize?.rewrittenEncoding
            );
            if (groupby?.length || sort) {
                const locate = locateCollectField(view, {
                    ...view.getEncoding(),
                    ...linearize?.rewrittenEncoding,
                });
                append(
                    { type: "collect", groupby, sort },
                    createCollect({ groupby, sort }, locate),
                    { locate }
                );
            }
            this.#collect(owner, relation);
        }
        owner.relation = relation;
        owner.binding = false;
        return relation;
    }

    /** @param {BoundView} owner @param {Handle} relation */
    #collect(owner, relation) {
        const { view } = owner;
        // Encoders become available after binding, before planning.
        const fields =
            view instanceof UnitView &&
            view.context.publicFieldPolicy === "encoded"
                ? () => {
                      const request = unitFieldRequirements(view);
                      return request === "*" ? "*" : request.fields;
                  }
                : undefined;
        const handle = this.#own(
            owner,
            this.#graph.collect(relation, view.name, fields)
        );
        const readout = new ColumnarReadout(
            (error) => this.#reportReadoutError(handle, error),
            (field) => {
                const key = view.getEncoding().key;
                const declaration = Array.isArray(key)
                    ? key.find((def) => def?.field === field)
                    : key;
                return bindEncodingField(view, "key", declaration)(field);
            }
        );
        const retained =
            view instanceof UnitView &&
            getRetainedFieldDefs(view.getEncoding());
        if (retained && retained !== "*") {
            readout.validateSnapshot = bindRetainedFields(
                retained.map((def) =>
                    bindEncodingField(view, "retain", def)(def.field)
                ),
                (field) => this.#traceField(relation, field)
            );
        }
        owner.readout = readout;
        this.#readouts.set(handle, readout);
        this.#initializingEndpoints.add(handle);
    }

    /** @param {BoundView} owner @param {Handle} handle */
    #own(owner, handle) {
        owner.handles.add(handle);
        return handle;
    }

    /**
     * @param {import("../spec/data.js").Data} data
     * @param {BoundView} owner
     * @param {readonly string[]} [projection]
     * @param {boolean} [workerPrimary]
     * @returns {{handle: Handle, source?: DataSource, producer?: View}}
     */
    #input(data, owner, projection, workerPrimary = false) {
        const view = owner.view;
        const named = isNamedData(data)
            ? view.namedDataScope.resolve(data.name)
            : undefined;
        if (named && !(named instanceof NamedDataBinding)) {
            if (
                !this.#tables.has(named) &&
                !this.#views.get(named.producerView)?.binding
            )
                this.#bind(named.producerView);
            const relation = this.#tables.get(named);
            if (!relation)
                throw annotateSpecError(
                    new Error(
                        `Derived dataset "${named.name}" requires an earlier publish transform.`
                    ),
                    named.specLocation
                );
            return { handle: relation, producer: named.producerView };
        }

        const source =
            named instanceof NamedDataBinding
                ? new NamedSource(
                      /** @type {import("../spec/data.js").NamedData} */ (data),
                      named.owner ?? this.root,
                      named
                  )
                : createDataSource(data, view);
        if (source instanceof UrlSource) source.setFieldProjection(projection);
        else if (
            projection &&
            source instanceof IntervalUrlSource &&
            source.shareKey == null
        )
            source.requestKnownFields(new Set(projection));

        // TODO: Consider sharing identical URL loads across workers via table
        // exports. The producer must outlive all consumers. Lazy sources also
        // need compatible viewport requests.

        // Named sources share a declaration. Other sources can declare an
        // identity, except for URLs that can capture a view's parameter scope.
        const scopedUrl =
            source instanceof UrlSource &&
            (workerPrimary ||
                !(
                    "url" in data &&
                    (typeof data.url === "string" ||
                        (Array.isArray(data.url) &&
                            data.url.every((url) => typeof url === "string")))
                ));
        const key = named ?? (scopedUrl ? source : (source.shareKey ?? source));
        let connection = this.#sources.get(key);
        if (!connection) {
            const handle = this.#graph.source(source.label);
            if (source.domainSensitiveScaleChannels.length)
                this.#domainSensitiveChannels.set(
                    handle,
                    source.domainSensitiveScaleChannels
                );
            connection = { handle, source, owners: new Set() };
            this.#sources.set(key, connection);
            source.connectPublication((publication) => {
                this.#pendingSources.set(handle, publication);
                this.#requestSettlement();
                // Mark pending worker outputs before a viewport source reports completion.
                if (
                    !this.#initializing &&
                    publication.status !== "pending" &&
                    (source.replaysSynchronously ||
                        source instanceof UrlSource ||
                        "ensureViewportData" in source)
                )
                    this.runtime.flushNow({ afterTransaction: true });
            });
            view.context.dataFlow.addDataSource(source);
            source.initializeOnce();
        } else {
            source.dispose();
        }
        connection.owners.add(view);
        owner.sources.add(connection);
        return connection;
    }

    /**
     * @param {Handle} relation
     * @param {Transform[]} transforms
     * @param {BoundView} owner
     * @param {boolean} [inheritedFacet]
     */
    #bindTransforms(relation, transforms, owner, inheritedFacet = false) {
        const view = owner.view;
        for (const spec of transforms) {
            const location = view.paramRuntime.getSpecLocation(
                spec,
                "expr" in spec ? ["expr"] : []
            );
            try {
                if (!relation)
                    throw new Error(
                        `Transform "${spec.type}" requires input data.`
                    );
                if (spec.type === "branch") {
                    if ("data" in spec || !spec.transform.length)
                        throw new Error(
                            "A branch requires transforms over its current input."
                        );
                    this.#bindTransforms(
                        relation,
                        spec.transform,
                        owner,
                        inheritedFacet
                    );
                    continue;
                }
                if (spec.type === "mergeFacets") {
                    relation = this.#bindFacetMerge(relation, owner, location);
                    continue;
                }
                if (spec.type === "publish") {
                    const published = this.#own(
                        owner,
                        this.#graph.transform(relation, createPublish(spec))
                    );
                    this.#transformOrigins.set(published, { location, spec });
                    this.#tables.set(
                        view.namedDataScope.getDerivedBinding(spec.dataset),
                        published
                    );
                    continue;
                }

                if (inheritedFacet) validateFacetTransform(spec);
                const auxiliary = getAuxiliaryDataInput(spec);
                const input = auxiliary && this.#input(auxiliary.data, owner);
                const sideSource =
                    spec.type === "coordinateLookup" ? input.source : undefined;
                /** @type {Handle} */
                let output;
                const dictionaryHint =
                    spec.type === "regexFold" || spec.type === "bin"
                        ? (/** @type {string} */ field) =>
                              this.#dictionaryHints.get(output)?.get(field)
                        : undefined;
                const facetBindings =
                    spec.type === "formula" ||
                    (spec.type === "filter" && "expr" in spec)
                        ? this.#facetBindings(relation, view)
                        : undefined;
                const { operator, refs, debounce } = bindColumnarOperator(
                    spec,
                    view,
                    this.#identifierPool,
                    sideSource,
                    facetBindings,
                    dictionaryHint
                );
                const sides = auxiliary && {
                    [spec.type]: this.#bindTransforms(
                        input.handle,
                        auxiliary.transforms,
                        owner
                    ),
                    ...(sideSource && { coverage: input.handle }),
                };
                const parameters = Object.fromEntries(
                    [...refs].map(([name, ref]) => [
                        name,
                        this.#parameter(name, ref, owner),
                    ])
                );
                output = this.#own(
                    owner,
                    this.#graph.transform(relation, operator, {
                        parameters,
                        sides,
                        deferReplay: debounce !== undefined,
                    })
                );
                relation = output;
                this.#transformOrigins.set(relation, {
                    location,
                    spec,
                    facetBindings,
                });
                if (spec.type === "identifier")
                    this.#authoredIdentifiers.add(relation);
                if (
                    spec.type === "filterScoredLabels" ||
                    spec.type === "axisLabelLayout"
                )
                    this.#domainSensitiveChannels.set(relation, [
                        spec.channel ?? "x",
                    ]);
                if (debounce !== undefined)
                    this.#timers.set(relation, { delay: debounce });
                if (operator.output) {
                    const declaration = getOutputDeclarations([spec]).next();
                    if (declaration.done) {
                        throw new Error(
                            `Missing output declaration for "${spec.type}".`
                        );
                    }
                    const output = view.paramRuntime.resolveOutput(
                        declaration.value.target
                    );
                    this.#produced.set(output, relation);
                    this.#outputs.set(relation, output);
                    this.#initializingEndpoints.add(relation);
                }
            } catch (error) {
                throw annotateSpecError(error, location);
            }
        }
        return relation;
    }

    /**
     * @param {Handle} input
     * @param {BoundView} owner
     * @param {import("../types/embedApi.js").SpecLocation} location
     */
    #bindFacetMerge(input, owner, location) {
        const { view } = owner;
        const binding = view.options.facetMerge;
        if (!binding?.groupby.length)
            throw new Error("Sample summarization requires a sample field.");
        const inheritedX =
            view.options.inheritEncoding && view.spec.encoding?.x === undefined
                ? this.#views.get(view.dataParent)?.linearizedX
                : undefined;
        const x = inheritedX ?? view.getEncoding().x;
        if (!isFieldDef(x))
            throw new Error("Sample summarization requires an x field.");
        const sort =
            x.type === "nominal" || x.type === "ordinal"
                ? undefined
                : { field: x.field, numeric: true };
        const locate = locateCollectField(view, {
            x,
            sample: view.dataParent?.getEncoding().sample,
        });
        const prepared = this.#own(
            owner,
            this.#graph.transform(
                input,
                createCollect({ groupby: binding.groupby, sort }, locate)
            )
        );
        const membership = this.#parameter(
            "groups",
            binding.membership(),
            owner
        );
        const mergeField = sort && locate(sort.field, "field");
        const merged = this.#own(
            owner,
            this.#graph.transform(
                prepared,
                createMergeFacets({ field: mergeField }),
                { parameters: { groups: membership } }
            )
        );
        this.#transformOrigins.set(prepared, { location });
        this.#transformOrigins.set(merged, { location });
        this.#facetScopes.set(merged, view);
        return merged;
    }

    /** @param {Handle} relation @param {View} view */
    #facetBindings(relation, view) {
        if (!this.#facetScopes.size) return;
        const scope = this.#graph
            .primaryPath(relation)
            .map((handle) => this.#facetScopes.get(handle))
            .find(Boolean);
        if (!scope) return;
        for (const ancestor of view.getDataAncestors()) {
            if (ancestor === scope) return { sampleCount: "sampleCount" };
            if (ancestor.paramRuntime.hasLocalParam("sampleCount")) return;
        }
    }

    /** @param {string} name @param {ParamRef} ref @param {BoundView} owner */
    #parameter(name, ref, owner) {
        const producer = this.#claimedOutputs.get(ref);
        if (producer) {
            if (
                !this.#produced.has(producer) &&
                !this.#views.get(producer.producerView)?.binding
            )
                this.#bind(producer.producerView);
            const handle = this.#produced.get(producer);
            if (!handle)
                throw new Error(
                    `Output parameter "${name}" requires an earlier producer.`
                );
            return handle;
        }

        const handle = this.#own(owner, this.#graph.parameter(name, ref.get()));
        owner.subscriptions.push(
            ref.subscribe(() => {
                this.#pendingParameters.set(handle, ref);
                this.#requestSettlement();
            })
        );
        return handle;
    }

    #requestSettlement() {
        if (!this.#initializing) {
            this.runtime.requestUpdate(this.#settle, 0, this.#clearPending);
        }
    }

    #clearPending = () => {
        this.#completions = undefined;
        this.#pendingSources.clear();
        this.#pendingParameters.clear();
        this.#replayRequests.clear();
    };

    #settle = () => {
        /** @type {Map<Handle, SourceUpdate>} */
        const sources = new Map();
        for (const [handle, publication] of this.#pendingSources) {
            try {
                sources.set(
                    handle,
                    toSourceUpdate(
                        publication,
                        this.#dictionaryHints.get(handle)
                    )
                );
            } catch (error) {
                const source = this.#sourceForHandle(handle);
                if (!(source instanceof UrlSource)) throw error;
                source.reportProcessingError(error);
                sources.set(handle, { status: "failed", error });
            }
        }
        const parameters = new Map(
            [...this.#pendingParameters].map(([handle, ref]) => [
                handle,
                ref.get(),
            ])
        );
        const completions = this.#completions;
        const replayRequests = new Map(this.#replayRequests);
        this.#clearPending();

        const result = this.#graph.settle({
            completions,
            sources,
            parameters,
            replayRequests,
            suspendedEndpoints: this.#initializingEndpoints.size
                ? this.#initializingEndpoints
                : undefined,
        });

        /** @type {Map<Handle, AbortSignal> | undefined} */
        let loads;
        for (const [handle, update] of sources) {
            if (
                update.status === "resident" &&
                this.#graph.hasPendingInput(handle)
            )
                this.#workers.callbacks
                    .get(handle)
                    .source?.beginWindowProcessing();
            if (update.status !== "ready" && update.status !== "resident")
                continue;
            const source = this.#sourceForHandle(handle);
            if (source instanceof UrlSource)
                (loads ??= new Map()).set(handle, source.loadSignal);
        }
        if (this.#workers)
            loads = this.#workers.settlementLoads(
                loads,
                result.work,
                completions
            );

        if (result.progress) {
            for (const [handle, progress] of result.progress)
                this.#readouts.get(handle).provisional = progress;
        }
        if (result.collectors.size) this.#publicationRevision++;
        /** @type {Error | undefined} */
        let unhandled;
        for (const [handle, state] of result.collectors) {
            const readout = this.#readouts.get(handle);
            if (state.status === "ready" && readout.validateSnapshot) {
                try {
                    readout.validateSnapshot(state.snapshot);
                } catch (error) {
                    // A shared input can still be valid for sibling collectors.
                    if (readout.completed)
                        this.root.context.animator.requestRender();
                    readout.install({
                        status: "failed",
                        origin: handle,
                        error,
                        revision: state.snapshot.revision,
                    });
                    const wait = this.#initialWorkerWaits?.get(readout);
                    const load = loads && this.#processingSource(handle, loads);
                    if (load && !wait?.attaching)
                        load.reportProcessingError(error, { downstream: true });
                    else if (wait) wait.reject(error);
                    else unhandled ??= error;
                    continue;
                }
            }
            if (loads && state.status === "ready")
                this.#publicationLoads.set(state.snapshot, loads);
            if (readout.completed && state.status !== "ready") {
                this.root.context.animator.requestRender();
            }
            readout.install(state);
        }
        for (const [handle, state] of result.values) {
            if (state.status === "ready") {
                const output = this.#outputs.get(handle);
                output.value.set(
                    /** @type {readonly import("../spec/channel.js").Scalar[]} */ (
                        state.publication.value
                    )
                );
            }
        }
        for (const [handle, revision] of result.replays) {
            const timer = this.#timers.get(handle);
            clearTimeout(timer.timer);
            timer.timer =
                revision === null
                    ? undefined
                    : setTimeout(() => {
                          this.#replayRequests.set(handle, revision);
                          this.#requestSettlement();
                          this.runtime.flushNow();
                      }, timer.delay);
        }
        for (const handle of result.collectors.keys()) {
            const readout = this.#readouts.get(handle);
            const wait = this.#initialWorkerWaits?.get(readout);
            try {
                readout.notify();
                if (wait) {
                    if (readout.failure && wait.attaching)
                        wait.reject(readout.failure.error);
                    else if (readout.completed || readout.failure)
                        wait.resolve();
                }
            } catch (error) {
                // Insertion owns its first publication, including observer failures.
                if (wait && wait.attaching) wait.reject(error);
                else {
                    if (wait) wait.resolve();
                    if (!this.#reportReadoutError(handle, error))
                        unhandled ??= error;
                }
            }
        }
        if (result.progress) {
            for (const handle of result.progress.keys()) {
                if (result.collectors.has(handle)) continue;
                try {
                    this.#readouts.get(handle).notifyOutcome();
                } catch (error) {
                    unhandled ??= error;
                }
            }
        }
        if (result.work) {
            for (const [output, job] of result.work) {
                const { source, dispatch } =
                    this.#workers.callbacks.get(output);
                if (!job) {
                    // The region becomes idle only after queued replacements settle.
                    const reply = completions?.get(output);
                    source?.finishWindowProcessing(
                        reply && "fatal" in reply ? reply.fatal : undefined
                    );
                    continue;
                }
                try {
                    dispatch(job);
                } catch (fatal) {
                    // A failed send must not abort publication of synchronous siblings.
                    (this.#completions ??= new Map()).set(output, { fatal });
                    this.#requestSettlement();
                }
            }
        }

        // One deferred failure can reach several exports and their consumers.
        /** @type {Set<Handle> | undefined} */
        let reported;
        for (const outcomes of [result.collectors, result.values]) {
            for (const state of outcomes.values()) {
                if (state.status !== "failed") continue;
                // A transport failure can originate at a deferred source.
                // Ordinary loaders already report their own request errors.
                const deferred = this.#workers?.callbacks.get(state.origin);
                const source = this.#sourceForHandle(state.origin);
                if (
                    source &&
                    (!deferred ||
                        (source instanceof UrlSource &&
                            source.resultError === state.error))
                )
                    continue;
                const error = annotateSpecError(
                    state.error,
                    this.#transformOrigins.get(state.origin)?.location
                );
                if (deferred) {
                    if (reported?.has(state.origin)) continue;
                    (reported ??= new Set()).add(state.origin);
                }
                const load =
                    loads && this.#processingSource(state.origin, loads);
                if (load)
                    load.reportProcessingError(error, { downstream: true });
                else if (deferred) deferred.onError(error);
                else unhandled ??= /** @type {Error} */ (error);
            }
        }
        if (unhandled) throw unhandled;
    };

    /**
     * Domain contributions are evaluated by later scheduler jobs. Attribute
     * their errors to the inputs that produced the readout's accepted revision.
     * @param {Handle} handle
     * @param {unknown} error
     */
    #reportReadoutError(handle, error) {
        const readout = this.#readouts.get(handle);
        if (!readout.completed) return false;
        const { snapshot } = readout;
        const loads = this.#publicationLoads.get(snapshot);
        const load = loads && this.#processingSource(handle, loads);
        if (!load) return false;
        readout.install({
            status: "failed",
            origin: handle,
            error,
            revision: snapshot.revision,
        });
        load.reportProcessingError(error, { downstream: true });
        readout.notify();
        return true;
    }

    /** @param {Handle} endpoint @param {ReadonlyMap<Handle, AbortSignal>} loads */
    #processingSource(endpoint, loads) {
        return this.#graph
            .sourceDependencies(endpoint, "lineage")
            .filter((handle) => loads.get(handle)?.aborted === false)
            .map((handle) => this.#sourceForHandle(handle))
            .find((source) => source instanceof UrlSource);
    }

    /** @param {Handle} handle */
    #sourceForHandle(handle) {
        return this.#sources
            .values()
            .find((binding) => binding.handle === handle)?.source;
    }

    #refreshDictionaryHints() {
        this.#dictionaryHints.clear();
        for (const { view, relation } of this.#views.values()) {
            if (!(view instanceof UnitView) || !view.mark.encoders) continue;
            const branches = Object.values(view.mark.encoders)
                .values()
                .flatMap((encoder) => encoder.branches);
            for (const { accessor } of branches) {
                const { fieldBinding, channelDef } = accessor;
                if (
                    !fieldBinding ||
                    fieldBinding.normalize ||
                    !isScaleAccessor(accessor)
                )
                    continue;
                const type = view
                    .getEncodingScaleResolution(accessor.scaleChannel)
                    ?.getResolvedScaleType();
                if (type !== "ordinal" && type !== "band" && type !== "point")
                    continue;

                const domainInert =
                    "domainInert" in channelDef && channelDef.domainInert;
                const explicit =
                    "scale" in channelDef &&
                    channelDef.scale &&
                    "domain" in channelDef.scale &&
                    channelDef.scale.domain !== undefined;
                const path = fieldPath(fieldBinding.field);
                if (path.length === 1)
                    this.#addDictionaryHint(
                        this.#dictionaryOrigin(relation, path[0]),
                        domainInert || explicit ? 1 : 2
                    );
            }
        }
        for (const handle of this.#transformOrigins.keys()) {
            const { dictionaryKey, indexedExpressionFields } =
                this.#graph.getOperator(handle);
            if (dictionaryKey !== undefined)
                this.#addDictionaryHint(
                    this.#dictionaryOrigin(handle, dictionaryKey, true),
                    1
                );
            for (const field of indexedExpressionFields ?? []) {
                this.#addDictionaryHint(
                    this.#dictionaryOrigin(handle, field, true),
                    0
                );
            }
        }
    }

    /** @param {{handle: Handle, field: string} | undefined} origin @param {number} uses */
    #addDictionaryHint(origin, uses) {
        if (!origin) return;
        const { handle, field } = origin;
        let fields = this.#dictionaryHints.get(handle);
        if (!fields) this.#dictionaryHints.set(handle, (fields = new Map()));
        const previous = fields.get(field);
        fields.set(
            field,
            uses === 0 || previous === 0 ? 0 : (previous ?? 0) + uses
        );
    }

    /** @param {Handle} relation @param {string} field */
    #traceField(relation, field) {
        for (const handle of this.#graph.primaryPath(relation)) {
            const operator = this.#graph.getOperator(handle);
            if (!operator) return "source";
            const origin = fieldOrigin(operator, field);
            if (origin !== "input") return origin;
        }
    }

    /** @param {Handle} relation @param {string} field @param {boolean} [fromInput] */
    #dictionaryOrigin(relation, field, fromInput = false) {
        const relations = this.#graph.primaryPath(relation);
        if (fromInput) relations.next();
        for (const handle of relations) {
            const operator = this.#graph.getOperator(handle);
            if (!operator || operator.dictionaryOutputs?.includes(field))
                return { handle, field };

            if (operator.traceDictionaryInput) {
                field = operator.traceDictionaryInput(field);
                if (field === undefined) return;
            } else if (fieldOrigin(operator, field) !== "input") return;
        }
    }

    /** @param {ReadonlySet<View>} views */
    #handlesForDisposal(views) {
        const handles = new Set(
            [...views].flatMap((view) => [
                ...(this.#views.get(view)?.handles ?? []),
            ])
        );
        for (const { handle, owners } of this.#sources.values()) {
            if ([...owners].every((owner) => views.has(owner)))
                handles.add(handle);
        }
        return handles;
    }

    /** @param {ReadonlySet<View>} views */
    assertCanDispose(views) {
        this.#graph.assertCanDispose(this.#handlesForDisposal(views));
    }

    /** @param {Iterable<View>} views */
    disposeViews(views) {
        const removed = new Set(
            [...views].filter((view) => this.#views.has(view))
        );
        if (!removed.size) return;
        const handles = this.#handlesForDisposal(removed);
        this.#graph.dispose(handles);
        this.#workers?.dispose(handles);
        for (const view of removed) {
            const owner = this.#views.get(view);
            if (!owner) continue;
            this.#views.delete(view);
            for (const stop of owner.subscriptions) stop();
            for (const source of owner.sources) source.owners.delete(view);
        }
        for (const [key, source] of this.#sources) {
            if (handles.has(source.handle)) {
                this.root.context.dataFlow.removeDataSource(source.source);
                this.#sources.delete(key);
            }
        }
        for (const handle of handles) {
            this.#pendingSources.delete(handle);
            this.#pendingParameters.delete(handle);
            const readout = this.#readouts.get(handle);
            if (readout) {
                this.#initialWorkerWaits
                    ?.get(readout)
                    ?.reject(
                        new Error(
                            "Worker-backed view disposed during initialization."
                        )
                    );
                readout.dispose();
            }
            this.#readouts.delete(handle);
            this.#transformOrigins.delete(handle);
            this.#authoredIdentifiers.delete(handle);
            this.#facetScopes.delete(handle);
            this.#domainSensitiveChannels.delete(handle);
            this.#outputs.delete(handle);
            this.#initializingEndpoints.delete(handle);
            this.#replayRequests.delete(handle);
            clearTimeout(this.#timers.get(handle)?.timer);
            this.#timers.delete(handle);
        }
        for (const [table, handle] of this.#tables)
            if (handles.has(handle)) this.#tables.delete(table);
        for (const [output, handle] of this.#produced) {
            if (handles.has(handle)) this.#produced.delete(output);
        }
        this.#refreshDictionaryHints();
        if (!this.#views.size) {
            this.runtime.cancelUpdate(this.#settle);
            this.#clearPending();
        }
    }
}

import {
    Graph,
    createCollect,
    createIdentifier,
    createLinearizeGenomicCoordinate,
    createMergeFacets,
    createPublish,
    listColumn,
    packRows,
    rootListBlock,
} from "./columnar/index.js";
import ColumnarReadout from "./columnarReadout.js";
import { bindColumnarOperator } from "./columnarOperators.js";
import {
    broadcastSubtreeDataReady,
    initializeBoundViews,
    loadDataSourceOnce,
} from "./flowInit.js";
import FlowNode from "./flowNode.js";
import { NamedDataBinding } from "./namedDataScope.js";
import createDataSource from "./sources/dataSourceFactory.js";
import SingleAxisLazySource from "./sources/lazy/singleAxisLazySource.js";
import NamedSource, { isNamedData } from "./sources/namedSource.js";
import UrlSource from "./sources/urlSource.js";
import { getAuxiliaryDataInput } from "./transforms/auxiliaryData.js";
import { getLocusGenome } from "./transforms/linearizeGenomicCoordinate.js";
import { isFieldDef } from "../encoder/encoder.js";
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
} from "../genomeSpy/viewDataInit.js";

/** @typedef {symbol} Handle */
/** @typedef {import("../spec/channel.js").ChannelWithScale} ChannelWithScale */
/** @typedef {import("../view/view.js").default} View */
/** @typedef {import("./sources/dataSource.js").default} DataSource */
/** @typedef {import("./columnar/graph.js").SourceUpdate} SourceUpdate */
/** @typedef {import("../paramRuntime/types.js").ParamRef<unknown>} ParamRef */
/** @typedef {import("../spec/transform.js").TransformParams} Transform */
/** @typedef {import("./flowOutput.js").default} FlowOutput */
/** @typedef {{handle: Handle, source: DataSource, owners: Set<View>, initialLoad?: Promise<void>}} SourceBinding */
/** @typedef {{view: View, handles: Set<Handle>, sources: Set<SourceBinding>, subscriptions: (() => void)[], relation?: Handle, linearizedX?: import("../spec/channel.js").Encoding["x"], dataSource?: DataSource, readout?: ColumnarReadout, binding: boolean}} BoundView */
/** @typedef {{delay: number, timer?: ReturnType<typeof setTimeout>}} ReplayTimer */

/**
 * @param {import("./dataReadout.js").Datum[]} rows
 * @param {import("../types/flowBatch.js").FileBatch} file
 */
function packSourceRows(rows, file) {
    if (!Array.isArray(rows[0])) return packRows(rows, file);
    const offsets = new Uint32Array(rows.length + 1);
    const values = [];
    for (let i = 0; i < rows.length; i++) {
        const list = rows[i];
        if (!Array.isArray(list)) {
            throw new Error("Expected list rows throughout the file batch.");
        }
        for (const item of list) values.push(item);
        offsets[i + 1] = values.length;
    }
    return rootListBlock(listColumn(offsets, values), file);
}

/** @typedef {{file: import("../types/flowBatch.js").FileBatch, rows: import("./dataReadout.js").Datum[]}} RowFile */

/** Connects an existing loader to the graph's file-block boundary. */
class SourceBatches extends FlowNode {
    /** @type {(RowFile | import("./columnar/block.js").Block)[]} */
    #files = [];

    /** @param {DataSource} source @param {(read: () => SourceUpdate) => void} submit */
    constructor(source, submit) {
        super();
        this.source = source;
        this.submit = submit;
        source.acceptColumnBlock = (file, block) => {
            this.#files.push({ ...block, file });
        };
    }

    reset() {
        this.#files = [];
        this.submit(() => ({ status: "pending" }));
    }

    /** @param {import("../types/flowBatch.js").FlowBatch} file */
    beginBatch(file) {
        if (file.type !== "file")
            throw new Error("Expected a source file batch.");
        this.#files.push({ file, rows: [] });
    }

    /** @param {import("./dataReadout.js").Datum} datum */
    handle(datum) {
        const file = /** @type {RowFile} */ (this.#files.at(-1));
        file.rows.push(datum);
    }

    complete() {
        const files = this.#files;
        this.#files = [];
        // A lazy startup or invalidation completes without a published window.
        const lazy =
            this.source instanceof SingleAxisLazySource
                ? this.source
                : undefined;
        const loadedDomain = lazy?.getLoadedDomain()?.slice();
        if (lazy && !loadedDomain) return;

        // The loader records success after its completion fan-out. Read that
        // result once Core's scheduler accepts the completed publication.
        this.submit(() =>
            this.source.resultSuccessful
                ? {
                      status: "ready",
                      table: [
                          {
                              key: null,
                              metadata: loadedDomain && { loadedDomain },
                              blocks: files.map((file) =>
                                  "rows" in file
                                      ? packSourceRows(file.rows, file.file)
                                      : file
                              ),
                          },
                      ],
                  }
                : {
                      status: "failed",
                      error:
                          this.source.resultError ??
                          new Error(
                              `Data source "${this.source.label}" failed.`
                          ),
                  }
        );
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
    #publicationRevision = 0;
    /** @type {Map<View, BoundView>} */
    #views = new Map();
    /** @type {Map<unknown, SourceBinding>} */
    #sources = new Map();
    /** @type {Map<import("./derivedCollector.js").default, Handle>} */
    #tables = new Map();
    /** @type {Map<ParamRef, FlowOutput>} */
    #claimedOutputs = new Map();
    /** @type {Map<FlowOutput, Handle>} */
    #produced = new Map();
    /** @type {Map<Handle, FlowOutput>} */
    #outputs = new Map();
    /** @type {Map<Handle, ColumnarReadout>} */
    #readouts = new Map();
    /** @type {WeakMap<import("./columnar/collector.js").Snapshot, ReadonlySet<Handle>>} */
    #publicationLoads = new WeakMap();
    /** @type {Map<Handle, {location: import("../types/embedApi.js").SpecLocation, spec?: Transform}>} */
    #transformOrigins = new Map();
    /** @type {Set<Handle>} */
    #authoredIdentifiers = new Set();
    /** @type {Map<Handle, View>} */
    #facetScopes = new Map();
    /** @type {Map<Handle, readonly ChannelWithScale[]>} */
    #domainSensitiveChannels = new Map();
    /** @type {Map<Handle, () => SourceUpdate>} */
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
        const bound = this.#bindViews(views);
        const { dataFlow, textMetrics } = root.context;
        initializeBoundViews(bound);
        onDataFlowBuilt?.(dataFlow);
        const sources = this.#initializing
            ? this.#sources.values()
            : new Set(
                  bound.flatMap((view) => [
                      ...this.#views.get(view).sources,
                      ...this.#sourceBindings(view),
                  ])
              ).values();

        await textMetrics.waitUntilReady();
        root.invalidateSizeCache();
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
        broadcastSubtreeDataReady(root);
    }

    /** @param {Iterable<View>} views */
    #bindViews(views) {
        for (const view of this.root.getDescendants()) {
            for (const output of view.flowOutputs)
                this.#claimedOutputs.set(output.value, output);
        }
        try {
            for (const view of views) this.#bind(view);
            for (const rewrite of this.#encodingRewrites) rewrite();
        } finally {
            this.#claimedOutputs.clear();
            this.#encodingRewrites.length = 0;
        }
        return Array.from(this.#views.keys()).filter(
            (view) => view.getDataInitializationState() === "none"
        );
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
    *#sourceBindings(view) {
        const relation = this.#views.get(view)?.relation;
        if (relation === undefined) return;
        const handles = new Set(this.#graph.sourceDependencies(relation));
        for (const binding of this.#sources.values()) {
            if (handles.has(binding.handle)) yield binding;
        }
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
        /** @type {Handle | undefined} */
        let relation;
        if (view.spec.data) relation = this.#input(view.spec.data, owner);
        else if (view.dataParent) relation = this.#bind(view.dataParent);
        owner.dataSource = owner.sources
            .values()
            .find((source) => source.handle === relation)?.source;
        if (view.spec.transform)
            relation = this.#bindTransforms(
                relation,
                view.spec.transform,
                owner,
                inheritsFacetData(view)
            );

        if (isFacetSpec(view.spec)) {
            relation = this.#own(
                owner,
                this.#graph.transform(
                    relation,
                    createCollect({ groupby: view.getFacetFields() })
                )
            );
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
                for (const spec of linearize.transforms) {
                    const genome = getLocusGenome(view, spec.channel);
                    const offsets = this.#own(
                        owner,
                        this.#graph.parameter(
                            "chromosomeOffsets",
                            genome.cumulativeChromPositions
                        )
                    );
                    relation = this.#own(
                        owner,
                        this.#graph.transform(
                            relation,
                            createLinearizeGenomicCoordinate(spec),
                            { parameters: { chromosomeOffsets: offsets } }
                        )
                    );
                    this.#transformOrigins.set(relation, {
                        location: undefined,
                        spec,
                    });
                }
            }
            if (view.mark.requiresRecordIdentity()) {
                const preserveExisting = this.#graph
                    .primaryPath(relation)
                    .some((handle) => this.#authoredIdentifiers.has(handle));
                relation = this.#own(
                    owner,
                    this.#graph.transform(
                        relation,
                        createIdentifier(preserveExisting)
                    )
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
            if (groupby?.length || sort)
                relation = this.#own(
                    owner,
                    this.#graph.transform(
                        relation,
                        createCollect({ groupby, sort })
                    )
                );
            this.#collect(owner, relation);
        }
        owner.relation = relation;
        owner.binding = false;
        return relation;
    }

    /** @param {BoundView} owner @param {Handle} relation */
    #collect(owner, relation) {
        const handle = this.#own(
            owner,
            this.#graph.collect(relation, owner.view.name)
        );
        owner.readout = new ColumnarReadout((error) =>
            this.#reportReadoutError(handle, error)
        );
        this.#readouts.set(handle, owner.readout);
        this.#initializingEndpoints.add(handle);
    }

    /** @param {BoundView} owner @param {Handle} handle */
    #own(owner, handle) {
        owner.handles.add(handle);
        return handle;
    }

    /** @param {import("../spec/data.js").Data} data @param {BoundView} owner */
    #input(data, owner) {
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
            return relation;
        }

        const source =
            named instanceof NamedDataBinding
                ? new NamedSource(
                      /** @type {import("../spec/data.js").NamedData} */ (data),
                      named.owner ?? this.root,
                      named
                  )
                : createDataSource(data, view);
        // Named sources share a declaration. Other sources can declare an
        // identity, except for URLs that can capture a view's parameter scope.
        const scopedUrl =
            source instanceof UrlSource &&
            !(
                "url" in data &&
                (typeof data.url === "string" ||
                    (Array.isArray(data.url) &&
                        data.url.every((url) => typeof url === "string")))
            );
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
            source.addChild(
                new SourceBatches(source, (read) => {
                    this.#pendingSources.set(handle, read);
                    this.#requestSettlement();
                    if (
                        !this.#initializing &&
                        (source.replaysSynchronously ||
                            source instanceof UrlSource ||
                            source instanceof SingleAxisLazySource) &&
                        source.completed
                    )
                        this.runtime.flushNow({ afterTransaction: true });
                })
            );
            view.context.dataFlow.addDataSource(source);
            source.visit((node) => node.initializeOnce());
        } else {
            source.disposeSubtree();
        }
        connection.owners.add(view);
        owner.sources.add(connection);
        return connection.handle;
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
                        view.namedDataScope.getDerivedCollector(spec.dataset),
                        published
                    );
                    continue;
                }

                if (inheritedFacet) validateFacetTransform(spec);
                const auxiliary = getAuxiliaryDataInput(spec);
                const input = auxiliary && this.#input(auxiliary.data, owner);
                const sideSource =
                    spec.type === "coordinateLookup"
                        ? this.#sources
                              .values()
                              .find((binding) => binding.handle === input)
                              ?.source
                        : undefined;
                const { operator, refs, debounce } = bindColumnarOperator(
                    spec,
                    view,
                    sideSource,
                    this.#facetBindings(relation, view)
                );
                const sides = auxiliary && {
                    [spec.type]: this.#bindTransforms(
                        input,
                        auxiliary.transforms,
                        owner
                    ),
                    ...(sideSource && { coverage: input }),
                };
                const parameters = Object.fromEntries(
                    [...refs].map(([name, ref]) => [
                        name,
                        this.#parameter(name, ref, owner),
                    ])
                );
                relation = this.#own(
                    owner,
                    this.#graph.transform(relation, operator, {
                        parameters,
                        sides,
                        deferReplay: debounce !== undefined,
                    })
                );
                this.#transformOrigins.set(relation, { location, spec });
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
        const field = x.field;
        const prepared = this.#own(
            owner,
            this.#graph.transform(
                input,
                createCollect({
                    groupby: binding.groupby,
                    sort: {
                        field,
                        numeric: x.type !== "nominal" && x.type !== "ordinal",
                    },
                })
            )
        );
        const membership = this.#parameter(
            "groups",
            binding.membership(),
            owner
        );
        const merged = this.#own(
            owner,
            this.#graph.transform(prepared, createMergeFacets({ field }), {
                parameters: { groups: membership },
            })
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
        this.#pendingSources.clear();
        this.#pendingParameters.clear();
        this.#replayRequests.clear();
    };

    #settle = () => {
        /** @type {Map<Handle, SourceUpdate>} */
        const sources = new Map();
        for (const [handle, read] of this.#pendingSources) {
            try {
                sources.set(handle, read());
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
        const replayRequests = new Map(this.#replayRequests);
        this.#clearPending();
        const result = this.#graph.settle({
            sources,
            parameters,
            replayRequests,
            suspendedEndpoints: this.#initializingEndpoints.size
                ? this.#initializingEndpoints
                : undefined,
        });
        /** @type {Set<Handle> | undefined} */
        let loads;
        for (const [handle, update] of sources) {
            if (
                update.status === "ready" &&
                this.#sourceForHandle(handle) instanceof UrlSource
            )
                (loads ??= new Set()).add(handle);
        }
        if (result.collectors.size) this.#publicationRevision++;
        for (const [handle, state] of result.collectors) {
            const readout = this.#readouts.get(handle);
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
        /** @type {Error | undefined} */
        let unhandled;
        for (const handle of result.collectors.keys()) {
            try {
                this.#readouts.get(handle).notify();
            } catch (error) {
                if (!this.#reportReadoutError(handle, error))
                    unhandled ??= error;
            }
        }
        for (const outcomes of [result.collectors, result.values]) {
            for (const state of outcomes.values()) {
                if (state.status !== "failed") continue;
                // Request and decode errors already have a source-owned outcome.
                if (this.#sourceForHandle(state.origin)) continue;
                const error = annotateSpecError(
                    state.error,
                    this.#transformOrigins.get(state.origin)?.location
                );
                const load =
                    loads && this.#processingSource(state.origin, loads);
                if (load)
                    load.reportProcessingError(error, { downstream: true });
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

    /** @param {Handle} endpoint @param {ReadonlySet<Handle>} loads */
    #processingSource(endpoint, loads) {
        return this.#graph
            .sourceDependencies(endpoint)
            .filter((handle) => loads.has(handle))
            .map((handle) => this.#sourceForHandle(handle))
            .find((source) => source instanceof UrlSource);
    }

    /** @param {Handle} handle */
    #sourceForHandle(handle) {
        return this.#sources
            .values()
            .find((binding) => binding.handle === handle)?.source;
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
            this.#readouts.get(handle)?.dispose();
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
        if (!this.#views.size) {
            this.runtime.cancelUpdate(this.#settle);
            this.#clearPending();
        }
    }
}

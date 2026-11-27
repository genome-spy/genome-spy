import { expect, onTestFinished, test, vi } from "vitest";
import {
    Graph,
    createFilter,
    createFormula,
    createIdentifier,
    createLookup,
    createPublish,
    packRows,
    physicalIndex,
    rowCount,
} from "../../../dataflow/src/index.js";
import { bindField, fieldPath } from "../../../dataflow/src/fields.js";
import Collector from "./collector.js";
import { isDataReady } from "./dataReadiness.js";
import FlowNode from "./flowNode.js";
import { NamedDataBinding } from "./namedDataScope.js";
import NamedSource from "./sources/namedSource.js";
import UrlSource from "./sources/urlSource.js";
import { UNIQUE_ID_KEY } from "./transforms/identifier.js";
import {
    createHeadlessViewHierarchy,
    prepareViewHierarchy,
} from "../genomeSpy/headlessBootstrap.js";
import InteractionController from "../genomeSpy/interactionController.js";
import { compileExpression } from "../paramRuntime/expressionCompiler.js";
import createDomain from "../utils/domainArray.js";
import { createTestEmbed } from "../view/embedTestUtils.js";
import Rectangle from "../view/layout/rectangle.js";
import ViewRenderingContext from "../view/renderingContext/viewRenderingContext.js";
import {
    getRequiredView,
    waitUntil,
} from "../view/viewMutationAcidTestUtils.js";
import { createViewMutationApi } from "../view/viewMutationApi.js";
import UnitView from "../view/unitView.js";

/** @typedef {import("../../../dataflow/src/graph.js").CollectorState} CollectorState */
/** @typedef {import("../../../dataflow/src/graph.js").SourceUpdate} SourceUpdate */
/** @typedef {import("../../../dataflow/src/graph.js").Handle} Handle */
/** @typedef {import("../../../dataflow/src/graph.js").Values} Values */
/** @typedef {import("../paramRuntime/types.js").ParamRef<unknown>} ParamRef */
/** @typedef {import("./flowNode.js").Datum} Datum */
/** @typedef {import("../types/flowBatch.js").FileBatch} FileBatch */
/** @typedef {import("../view/view.js").default} View */

const data = {
    url: ["https://probe.test/first.csv", "https://probe.test/second.csv"],
    format: /** @type {const} */ ({ type: "csv" }),
};
const summarize = { expr: "datum.weight * 2", as: "bonus" };
const publish = { dataset: "summary" };
const lookup = { key: "key", values: ["bonus"], default: 0 };
const filter = { expr: "datum.pos >= cutoff" };
const leftFormula = {
    expr: 'scale("size", datum.pos) + datum.bonus + shift',
    as: "score",
};
const rightFormula = { expr: "datum.pos + cutoff", as: "score" };

/** @returns {import("../spec/root.js").RootSpec} */
function fixture() {
    return {
        name: "probe",
        params: [{ name: "shift", value: 0 }],
        data: { name: "weights" },
        datasets: {
            weights: [
                { key: "b", weight: 1 },
                { key: "c", weight: 2 },
            ],
        },
        transform: [
            { type: "formula", ...summarize },
            { type: "publish", ...publish },
        ],
        resolve: { scale: { y: "independent" } },
        vconcat: [
            {
                name: "scaled",
                data,
                params: [{ name: "cutoff", value: 3 }],
                transform: [
                    { type: "lookup", from: { name: "summary" }, ...lookup },
                    { type: "filter", ...filter },
                    { type: "formula", ...leftFormula },
                ],
                mark: "point",
                encoding: {
                    y: {
                        field: "score",
                        type: "quantitative",
                        axis: null,
                        scale: { zero: false, nice: false },
                    },
                    size: {
                        field: "pos",
                        type: "quantitative",
                        scale: {
                            domain: [0, 10],
                            range: [0, { expr: "width" }],
                        },
                        legend: null,
                    },
                },
            },
            {
                name: "unscaled",
                data,
                params: [{ name: "cutoff", value: 0 }],
                transform: [
                    { type: "filter", ...filter },
                    { type: "formula", ...rightFormula },
                ],
                mark: "point",
                encoding: {
                    y: {
                        field: "score",
                        type: "quantitative",
                        axis: null,
                        scale: { zero: false, nice: false },
                    },
                },
            },
        ],
    };
}

function stubCsv() {
    const first = "key,pos\na,2\n";
    const second = "key,pos\nb,4\nc,6\n";
    vi.stubGlobal(
        "fetch",
        vi.fn((url) =>
            Promise.resolve(
                new Response(String(url) === data.url[0] ? first : second)
            )
        )
    );
    onTestFinished(() => {
        vi.unstubAllGlobals();
    });
}

/** Taps the ordinary Core loader at its file and completion boundaries. */
class SourceBatches extends FlowNode {
    /** @type {{file: FileBatch, rows: Datum[]}[]} */
    batches = [];

    /** @param {(completed: boolean) => void} publish */
    constructor(publish) {
        super();
        this.publish = publish;
    }

    reset() {
        this.batches = [];
        this.publish(false);
    }

    /** @param {import("../types/flowBatch.js").FlowBatch} file */
    beginBatch(file) {
        if (file.type !== "file") throw new Error("Expected a file batch.");
        this.batches.push({ file, rows: [] });
    }

    /** @param {Datum} row */
    handle(row) {
        this.batches.at(-1).rows.push(row);
    }

    complete() {
        this.publish(true);
    }
}

/** A test-owned endpoint for the Core consumers exercised by the probe. */
class SnapshotCollector extends Collector {
    /** @type {CollectorState} */
    state = { status: "pending" };

    /** @type {{ id: number, row: Datum } | undefined} */
    #picked;

    rowReads = 0;

    /** @param {CollectorState} state */
    install(state) {
        this.state = state;
        this.completed = state.status === "ready";
        this.dataRevision++;
        this.#picked = undefined;
    }

    notify() {
        for (const observer of this.observers) observer(this);
    }

    get snapshot() {
        if (this.state.status !== "ready")
            throw new Error("Snapshot is not ready.");
        return this.state.snapshot;
    }

    /** @param {number} index */
    readRow(index) {
        this.rowReads++;
        return this.snapshot.readRow(index);
    }

    *getData() {
        for (let i = 0, length = this.snapshot.rowCount; i < length; i++) {
            yield this.readRow(i);
        }
    }

    getItemCount() {
        return this.completed ? this.snapshot.rowCount : 0;
    }

    /** @param {string} _key @param {() => void} listener */
    subscribeDomainChanges(_key, listener) {
        return this.observe(() => listener());
    }

    /** @type {Collector["getDomain"]} */
    getDomain(_key, type, accessor) {
        const domain = createDomain(type);
        if (accessor.constant) {
            domain.extend(accessor({}));
        } else if (this.completed) {
            if (!("field" in accessor.channelDef)) {
                throw new Error("The probe expects field encodings.");
            }
            const path = fieldPath(accessor.channelDef.field);
            for (const { blocks } of this.snapshot.facets) {
                for (const block of blocks) {
                    const read = bindField(block, path);
                    for (let i = 0, length = rowCount(block); i < length; i++) {
                        domain.extend(read(physicalIndex(block, i)));
                    }
                }
            }
        }
        return domain;
    }

    /** @param {number} id */
    findDatumByUniqueId(id) {
        if (!this.completed) return;
        if (this.#picked?.id === id) return this.#picked.row;
        let logical = 0;
        for (const { blocks } of this.snapshot.facets) {
            for (const block of blocks) {
                const ids = block.columns[UNIQUE_ID_KEY];
                for (
                    let i = 0, length = rowCount(block);
                    i < length;
                    i++, logical++
                ) {
                    if (ids[physicalIndex(block, i)] === id) {
                        const row = this.readRow(logical);
                        this.#picked = { id, row };
                        return row;
                    }
                }
            }
        }
    }
}

/**
 * @param {View} root
 * @param {() => void} [invalidatePicks]
 */
function createProbe(root, invalidatePicks) {
    const graph = new Graph();
    const runtime = root.paramRuntime;
    /** @type {Map<Handle, () => SourceUpdate>} */
    const pendingSources = new Map();
    /** @type {Map<Handle, ParamRef>} */
    const pendingParameters = new Map();
    /** @type {Map<Handle, SnapshotCollector>} */
    const collectors = new Map();

    function settle() {
        const sources = new Map(
            Array.from(pendingSources, ([handle, read]) => [handle, read()])
        );
        const parameters = new Map(
            Array.from(pendingParameters, ([handle, ref]) => [
                handle,
                ref.get(),
            ])
        );
        pendingSources.clear();
        pendingParameters.clear();

        const result = graph.settle({ sources, parameters });
        for (const [handle, state] of result.collectors) {
            collectors.get(handle).install(state);
        }
        if (result.collectors.size) invalidatePicks?.();
        for (const handle of result.collectors.keys()) {
            collectors.get(handle).notify();
        }
    }

    /** @param {import("./sources/dataSource.js").default} source @param {Handle[]} owned */
    function attachSource(source, owned) {
        const handle = graph.source(source.label);
        const batches = new SourceBatches((completed) => {
            pendingSources.set(handle, () => {
                if (!completed) return { status: "pending" };
                if (!source.resultSuccessful) {
                    return {
                        status: "failed",
                        error: new Error("Source completion failed."),
                    };
                }
                return {
                    status: "ready",
                    table: [
                        {
                            key: null,
                            blocks: batches.batches.map(({ rows, file }) =>
                                packRows(rows, file)
                            ),
                        },
                    ],
                };
            });
            runtime.requestUpdate(settle);
            // Named datasets publish synchronously after the enclosing transaction.
            if (completed && source.replaysSynchronously) {
                runtime.flushNow({ afterTransaction: true });
            }
        });
        source.addChild(batches);
        root.context.dataFlow.addDataSource(source);
        owned.push(handle);
        root.registerDisposer(() =>
            root.context.dataFlow.removeDataSource(source)
        );
        return handle;
    }

    /**
     * @param {View} view
     * @param {Handle} input
     * @param {(compile: import("../../../dataflow/src/expressions/compile.js").ExpressionCompiler) => import("../../../dataflow/src/graph.js").Operator} make
     * @param {Handle[]} owned
     */
    function attachExpression(view, input, make, owned) {
        /** @type {Map<string, ParamRef>} */
        const scaleRefs = new Map();
        const operator = make((text) => {
            const helpers = {};
            const compiled = compileExpression(text, helpers, {
                resolveScaleResolution: (/** @type {string} */ channel) =>
                    view.getScaleResolution(
                        /** @type {import("../spec/channel.js").ChannelWithScale} */ (
                            channel
                        )
                    ),
            });
            const dependencies = compiled.scaleDependencies.map((ref) => {
                const name = "\0scale" + scaleRefs.size;
                scaleRefs.set(name, ref);
                return name;
            });
            /** @param {Values} values */
            const globals = (values) => ({ ...helpers, ...values });
            return {
                globals: compiled.globals,
                dependencies,
                createEvaluator: (values) =>
                    compiled.createEvaluator(globals(values)),
                createBlockEvaluator:
                    compiled.createBlockEvaluator &&
                    ((kind) => {
                        const evaluate = compiled.createBlockEvaluator(kind);
                        return (values, length, selection) =>
                            evaluate(globals(values), length, selection);
                    }),
            };
        });
        const parameters = Object.fromEntries(
            operator.parameters.map((name) => {
                const ref =
                    scaleRefs.get(name) ?? view.paramRuntime.getParamRef(name);
                if (!ref) throw new Error("Missing Core parameter: " + name);
                const handle = graph.parameter(name, ref.get());
                owned.push(handle);
                const unsubscribe = ref.subscribe(() => {
                    pendingParameters.set(handle, ref);
                    runtime.requestUpdate(settle);
                });
                view.registerDisposer(() => {
                    unsubscribe();
                    pendingParameters.delete(handle);
                });
                return [name, handle];
            })
        );
        const result = graph.transform(input, operator, { parameters });
        owned.push(result);
        return result;
    }

    /**
     * @param {string} name
     * @param {Handle} input
     * @param {{expr: string, as: string}} formula
     * @param {Handle[]} [owned]
     */
    function attachTrack(name, input, formula, owned = []) {
        const view = unit(root, name);
        const selected = attachExpression(
            view,
            input,
            (compile) => createFilter(filter, compile),
            owned
        );
        const projected = attachExpression(
            view,
            selected,
            (compile) => createFormula(formula, compile),
            owned
        );
        const identified = graph.transform(projected, createIdentifier());
        const handle = graph.collect(identified, name);
        const collector = new SnapshotCollector();
        owned.push(identified, handle);
        collectors.set(handle, collector);
        view.context.dataFlow.addCollector(collector);
        view.flowHandle = { collector };
        view._setDataInitializationState("ready");
        view.mark.initializeEncoders();
        view.getScaleResolution("y").bindDomainInputs();

        view.registerDisposer(() => {
            graph.dispose(owned);
            collectors.delete(handle);
        });
        return collector;
    }

    /** @type {Handle[]} */
    const shared = [];
    root.registerDisposer(() => {
        runtime.cancelUpdate(settle);
        graph.dispose(shared);
    });
    const binding = root.namedDataScope.getLocalBinding("weights");
    if (!(binding instanceof NamedDataBinding))
        throw new Error("Expected named data binding.");
    const csv = new UrlSource(data, root);
    const named = new NamedSource({ name: "weights" }, root, binding);
    const primary = attachSource(csv, shared);
    const weights = attachSource(named, shared);
    const summary = graph.transform(
        attachExpression(
            root,
            weights,
            (compile) => createFormula(summarize, compile),
            shared
        ),
        createPublish(publish)
    );
    shared.push(summary);

    const joined = graph.transform(primary, createLookup(lookup), {
        sides: { lookup: summary },
    });
    const scaled = attachTrack("scaled", joined, leftFormula, [joined]);
    const unscaled = attachTrack("unscaled", primary, rightFormula);
    return {
        csv,
        named,
        scaled,
        unscaled,
        views: createViewMutationApi({ viewRoot: root }),
    };
}

/** @param {View} root @param {string} name */
function unit(root, name) {
    const view = getRequiredView(root, name);
    if (!(view instanceof UnitView)) throw new Error("Expected a unit view.");
    return view;
}

/** @param {View} root @param {number} width */
function arrange(root, width) {
    const context = new ViewRenderingContext({});
    unit(root, "scaled").arrange(context, Rectangle.create(0, 0, width, 40));
    unit(root, "unscaled").arrange(context, Rectangle.create(0, 40, width, 40));
    return root.paramRuntime.whenPropagated();
}

/** @param {() => void} [invalidatePicks] */
async function openProbe(invalidatePicks) {
    const { view: root } = await createHeadlessViewHierarchy(fixture());
    onTestFinished(() => root.disposeSubtree());
    prepareViewHierarchy(root);
    const probe = createProbe(root, invalidatePicks);
    await arrange(root, 100);
    await Promise.all([probe.csv.load(), probe.named.load()]);
    await root.paramRuntime.whenPropagated();
    return { root, ...probe };
}

const all = /** @type {const} */ ({ scope: "all", limit: 10 });

test("settles real Core sources, scoped params and scale mapping through the columnar graph", async () => {
    stubCsv();
    const probe = await openProbe();
    const row = await createTestEmbed(fixture());
    await arrange(row.root, 100);
    const scaled = probe.views.get({ scope: [], view: "scaled" });
    const unscaled = probe.views.get({ scope: [], view: "unscaled" });
    const rowScaled = row.views.get({ scope: [], view: "scaled" });
    const rowUnscaled = row.views.get({ scope: [], view: "unscaled" });
    const scaledView = unit(probe.root, "scaled");
    const y = scaledView.getScaleResolution("y");
    const size = scaledView.getScaleResolution("size");

    expect(
        probe.scaled.snapshot.facets[0].blocks.map(
            ({ file }) => /** @type {FileBatch} */ (file).url
        )
    ).toEqual(data.url);
    expect(y.getDomain()).toEqual([42, 64]);
    expect(probe.scaled.rowReads).toBe(0);
    expect(scaled.data.read({ ...all, limit: 1 })).toEqual({
        rows: [{ key: "b", pos: 4, bonus: 2, score: 42 }],
        truncated: true,
    });
    expect(probe.scaled.rowReads).toBe(2);
    expect(scaled.data.read(all)).toEqual(rowScaled.data.read(all));
    expect(unscaled.data.read(all)).toEqual(rowUnscaled.data.read(all));

    const domain = size.getDomain();
    await arrange(probe.root, 200);
    await arrange(row.root, 200);
    expect(size.getDomain()).toEqual(domain);
    expect(y.getDomain()).toEqual([82, 124]);
    expect(scaled.data.read(all)).toEqual(rowScaled.data.read(all));

    const notified = vi.fn(() => [
        scaled.data.read(all),
        unscaled.data.read(all),
    ]);
    const stop = probe.scaled.observe(notified);
    const replacement = [
        { key: "b", weight: 3 },
        { key: "c", weight: 4 },
    ];
    probe.root.paramRuntime.runInTransaction(() => {
        probe.views.root().datasets.set("weights", replacement);
        scaledView.paramRuntime.setValue("cutoff", 2);
        unit(probe.root, "unscaled").paramRuntime.setValue("cutoff", 4);
    });
    row.root.paramRuntime.runInTransaction(() => {
        row.views.root().datasets.set("weights", replacement);
        unit(row.root, "scaled").paramRuntime.setValue("cutoff", 2);
        unit(row.root, "unscaled").paramRuntime.setValue("cutoff", 4);
    });
    await Promise.all([
        probe.root.paramRuntime.whenPropagated(),
        row.root.paramRuntime.whenPropagated(),
    ]);
    // Row replay can reload the CSV. That asynchronous load is outside the
    // reactive propagation barrier.
    await waitUntil(() =>
        [unit(row.root, "scaled"), unit(row.root, "unscaled")].every((view) =>
            isDataReady(view.getCollector())
        )
    );
    expect(notified).toHaveBeenCalledOnce();
    expect(notified.mock.results[0].value).toEqual([
        rowScaled.data.read(all),
        rowUnscaled.data.read(all),
    ]);
    stop();

    const previous = probe.scaled.snapshot;
    const sibling = probe.unscaled.snapshot;
    probe.views
        .root()
        .datasets.set("weights", [replacement[0], replacement[0]]);
    expect(probe.scaled.state).toMatchObject({
        status: "failed",
        error: expect.objectContaining({
            message: expect.stringMatching(/duplicate lookup key/i),
        }),
    });
    expect(() => scaled.data.read(all)).toThrow("View data is not ready.");
    expect(probe.unscaled.snapshot).toBe(sibling);
    expect(previous.readRow(0)).toMatchObject({ key: "a", score: 40 });

    probe.views.root().datasets.set("weights", []);
    await probe.root.paramRuntime.whenPropagated();
    expect(scaled.data.read(all).rows.map(({ bonus }) => bonus)).toEqual([
        0, 0, 0,
    ]);

    scaledView.paramRuntime.setValue("cutoff", 10);
    await probe.root.paramRuntime.whenPropagated();
    expect(scaled.data.read(all)).toEqual({ rows: [], truncated: false });
});

test("picks the current snapshot and removes only the disposed view's branch", async () => {
    stubCsv();
    const invalidatePicks = vi.fn();
    const probe = await openProbe(invalidatePicks);
    const unscaledView = unit(probe.root, "unscaled");
    const scaled = probe.views.get({ scope: [], view: "scaled" });
    const unscaled = probe.views.get({ scope: [], view: "unscaled" });
    const oldRow = probe.scaled.snapshot.readRow(0);
    const siblingRow = probe.unscaled.snapshot.readRow(0);
    expect(oldRow[UNIQUE_ID_KEY]).not.toBe(siblingRow[UNIQUE_ID_KEY]);

    /** @type {number | Promise<number>} */
    let readId = /** @type {number} */ (oldRow[UNIQUE_ID_KEY]);
    const controller = new InteractionController({
        viewRoot: probe.root,
        canvas: /** @type {HTMLCanvasElement} */ (
            /** @type {unknown} */ ({
                clientWidth: 100,
                clientHeight: 80,
            })
        ),
        tooltip: /** @type {any} */ ({}),
        animator: probe.root.context.animator,
        emitEvent() {},
        tooltipHandlers: {},
        readPickingId: () => readId,
    });
    invalidatePicks.mockImplementation(() =>
        controller.invalidatePendingPicks()
    );
    const point = { x: 10, y: 10 };
    const hit = await controller.pick(point);
    expect(hit).toMatchObject({ status: "hit", hit: { datum: oldRow } });
    const repeated = await controller.pick(point);
    if (hit.status !== "hit" || repeated.status !== "hit")
        throw new Error("Expected two hits.");
    expect(repeated.hit.datum).toBe(hit.hit.datum);
    readId = /** @type {number} */ (siblingRow[UNIQUE_ID_KEY]);
    expect(await controller.pick({ x: 10, y: 50 })).toMatchObject({
        status: "hit",
        hit: { mark: unscaledView.mark, datum: siblingRow },
    });

    const deferred = Promise.withResolvers();
    readId = deferred.promise;
    const pending = controller.pick(point);
    probe.views.root().datasets.set("weights", [{ key: "b", weight: 8 }]);
    await probe.root.paramRuntime.whenPropagated();
    deferred.resolve(oldRow[UNIQUE_ID_KEY]);
    expect(await pending).toEqual({ status: "invalidated" });
    readId = /** @type {number} */ (oldRow[UNIQUE_ID_KEY]);
    expect(await controller.pick(point)).toMatchObject({
        status: "hit",
        hit: { datum: { key: "b", score: 56 } },
    });
    const removed = vi.fn();
    probe.scaled.observe(removed);
    const siblingRevision = probe.unscaled.snapshot.revision;
    await probe.views.remove(scaled);
    expect(probe.root.context.dataFlow.collectors).toEqual([probe.unscaled]);
    expect(probe.root.context.dataFlow.dataSources).toContain(probe.csv);
    probe.views.root().datasets.set("weights", [{ key: "b", weight: 999 }]);
    // This ref belongs to the surviving parent. A leaked subscription would
    // submit the removed track's parameter handle on the next settlement.
    probe.root.paramRuntime.setValue("shift", 1);
    unscaledView.paramRuntime.setValue("cutoff", 5);
    await probe.root.paramRuntime.whenPropagated();
    expect(removed).not.toHaveBeenCalled();
    expect(probe.unscaled.snapshot.revision).toBeGreaterThan(siblingRevision);
    expect(unscaled.data.read(all)).toEqual({
        rows: [{ key: "c", pos: 6, score: 11 }],
        truncated: false,
    });
});

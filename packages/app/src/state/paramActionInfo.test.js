// @ts-check
import { describe, expect, it } from "vitest";
import ViewParamRuntime from "@genome-spy/core/paramRuntime/viewParamRuntime.js";
import { VISIT_SKIP, VISIT_STOP } from "@genome-spy/core/view/view.js";
import { registerImportInstance } from "@genome-spy/core/view/viewSelectors.js";
import { paramProvenanceSlice } from "./paramProvenanceSlice.js";
import { getParamActionInfo } from "./paramActionInfo.js";
import templateResultToString from "../utils/templateResultToString.js";

class FakeView {
    /** @type {string | undefined} */
    explicitName;

    /** @type {string | undefined} */
    name;

    /** @type {{ name?: string } | undefined} */
    spec;

    /** @type {string | undefined} */
    #title;

    /** @type {FakeView[]} */
    #children;

    /** @type {FakeView | undefined} */
    dataParent;

    /** @type {ViewParamRuntime} */
    paramRuntime;

    /** @type {{ getScale: () => object }} */
    #scaleResolution;

    /** @type {any} */
    encoding;

    /**
     * @param {object} [options]
     * @param {string} [options.explicitName]
     * @param {string} [options.title]
     * @param {string} [options.name]
     * @param {string} [options.specName]
     * @param {FakeView[]} [options.children]
     */
    constructor(options = {}) {
        this.explicitName = options.explicitName;
        this.name = options.name;
        this.spec = options.specName ? { name: options.specName } : undefined;
        this.#title = options.title;
        this.#children = options.children ? [...options.children] : [];
        for (const child of this.#children) {
            child.dataParent = this;
        }
        this.paramRuntime = new ViewParamRuntime();
        this.#scaleResolution = { getScale: () => ({}) };
        this.encoding = {};
    }

    getDataReadout() {
        return undefined;
    }

    /**
     * @returns {string | undefined}
     */
    getTitleText() {
        return this.#title;
    }

    /**
     * @param {string} _channel
     * @returns {{ getScale: () => object }}
     */
    getScaleResolution(_channel) {
        return this.#scaleResolution;
    }

    /**
     * @returns {any}
     */
    getEncoding() {
        return this.encoding;
    }

    /**
     * @returns {FakeView[]}
     */
    getDataAncestors() {
        /** @type {FakeView[]} */
        const ancestors = [];
        /** @type {FakeView | undefined} */
        let current = this;
        while (current) {
            ancestors.push(current);
            current = current.dataParent;
        }
        return ancestors;
    }

    /**
     * @param {import("@genome-spy/core/view/view.js").Visitor} visitor
     * @returns {import("@genome-spy/core/view/view.js").VisitResult}
     */
    visit(visitor) {
        const result = visitor(/** @type {any} */ (this));
        if (result === VISIT_STOP) {
            return VISIT_STOP;
        }

        if (result === VISIT_SKIP) {
            return;
        }

        for (const child of this.#children) {
            if (child.visit(visitor) === VISIT_STOP) {
                return VISIT_STOP;
            }
        }
    }
}

/**
 * @param {import("./provenance.js").ActionInfo} info
 * @returns {string}
 */
function normalizeTitle(info) {
    return templateResultToString(info.title);
}

describe("getParamActionInfo", () => {
    it("formats value param titles with a view label", () => {
        const view = new FakeView({ title: "Overview", explicitName: "root" });
        view.paramRuntime.registerParam({
            name: "threshold",
            value: 1,
            bind: { input: "range" },
        });

        const action = paramProvenanceSlice.actions.paramChange({
            selector: { scope: [], param: "threshold" },
            value: { type: "value", value: 5 },
        });

        const info = getParamActionInfo(action, /** @type {any} */ (view));
        const title = normalizeTitle(info);

        expect(title).toContain("Set threshold = 5 in Overview");
    });

    it("formats point selection titles for clear and multi selections", () => {
        const view = new FakeView({ explicitName: "points" });
        view.paramRuntime.registerParam({
            name: "selected",
            select: { type: "point", toggle: true },
        });

        const clearAction = paramProvenanceSlice.actions.paramChange({
            selector: { scope: [], param: "selected" },
            value: { type: "point", keyFields: ["id"], keys: [] },
        });
        const clearInfo = getParamActionInfo(
            clearAction,
            /** @type {any} */ (view)
        );
        const clearTitle = normalizeTitle(clearInfo);

        expect(clearTitle).toContain("Clear selection selected in points");

        const multiAction = paramProvenanceSlice.actions.paramChange({
            selector: { scope: [], param: "selected" },
            value: {
                type: "point",
                keyFields: ["id"],
                keys: [["a"], ["b"]],
            },
        });
        const multiInfo = getParamActionInfo(
            multiAction,
            /** @type {any} */ (view)
        );
        const multiTitle = normalizeTitle(multiInfo);

        expect(multiTitle).toContain("Select selected (2 points) in points");
    });

    it("summarizes category membership without record keys", () => {
        const view = new FakeView();
        const action = paramProvenanceSlice.actions.paramChange({
            selector: { scope: [], param: "focus" },
            value: {
                type: "point",
                membership: "categories",
                encodings: ["color"],
                values: [["resting"], ["activated"]],
            },
        });
        expect(
            normalizeTitle(
                getParamActionInfo(action, /** @type {any} */ (view))
            )
        ).toContain("Select focus (2 categories)");
    });

    it("formats point expansion titles using rule formatting", () => {
        const view = new FakeView({ explicitName: "points" });
        view.encoding = { key: { field: "id" } };
        view.paramRuntime.registerParam({
            name: "selected",
            select: { type: "point", toggle: true },
        });
        /** @type {any} */ (view).getDataReadout = () => ({
            isPublicationReady: () => true,
            findDatumByKey: (keyFields, keyTuple) => {
                if (
                    keyFields.length === 1 &&
                    keyFields[0] === "id" &&
                    keyTuple.length === 1 &&
                    keyTuple[0] === "seed"
                ) {
                    return {
                        id: "seed",
                        clusterId: "C42",
                        patientId: "P1",
                    };
                }
                return undefined;
            },
        });

        const action = paramProvenanceSlice.actions.expandPointSelection({
            selector: { scope: [], param: "selected" },
            operation: "replace",
            rule: {
                kind: "sameFieldValue",
                field: "clusterId",
            },
            partitionBy: ["patientId"],
            origin: {
                view: { scope: [], view: "points" },
                keyTuple: ["seed"],
            },
        });

        const info = getParamActionInfo(action, /** @type {any} */ (view));
        const title = normalizeTitle(info);

        expect(title).toContain(
            "Replace selected in current patient by clusterId = C42 (from clicked item)"
        );
        expect(title).toContain("in points");
        expect(title).not.toContain("from points in points");
    });

    it("falls back to clicked-item wording when expansion preview cannot be resolved", () => {
        const view = new FakeView({ explicitName: "points" });
        view.encoding = { key: { field: "id" } };
        view.paramRuntime.registerParam({
            name: "selected",
            select: { type: "point", toggle: true },
        });

        const action = paramProvenanceSlice.actions.expandPointSelection({
            selector: { scope: [], param: "selected" },
            operation: "replace",
            predicate: {
                field: "clusterId",
                op: "eq",
                valueFromField: "clusterId",
            },
            partitionBy: ["patientId"],
            origin: {
                view: { scope: [], view: "points" },
                keyTuple: ["seed"],
            },
        });

        const info = getParamActionInfo(action, /** @type {any} */ (view));
        const title = normalizeTitle(info);

        expect(title).toContain(
            "Replace selected in current patient by clusterId = same as clicked item"
        );
        expect(title).not.toContain("(C42)");
    });

    it("formats point expansion titles for dotted literal fields", () => {
        const view = new FakeView({ explicitName: "points" });
        view.encoding = { key: { field: "id" } };
        view.paramRuntime.registerParam({
            name: "selected",
            select: { type: "point", toggle: true },
        });
        /** @type {any} */ (view).getDataReadout = () => ({
            isPublicationReady: () => true,
            findDatumByKey: (_keyFields, keyTuple) => {
                if (keyTuple.length === 1 && keyTuple[0] === "seed") {
                    return {
                        id: "seed",
                        "Gene.refGene": "GRM8",
                    };
                }
                return undefined;
            },
        });

        const action = paramProvenanceSlice.actions.expandPointSelection({
            selector: { scope: [], param: "selected" },
            operation: "replace",
            rule: {
                kind: "sameFieldValue",
                field: "Gene.refGene",
            },
            origin: {
                view: { scope: [], view: "points" },
                keyTuple: ["seed"],
            },
        });

        const info = getParamActionInfo(action, /** @type {any} */ (view));
        const title = normalizeTitle(info);

        expect(title).toContain(
            "Replace selected across all by Gene.refGene = GRM8 (from clicked item)"
        );
    });

    it("formats open numeric selections as a lower threshold", () => {
        const view = new FakeView();
        view.paramRuntime.registerParam({
            name: "activation",
            select: { type: "interval", encodings: ["color"] },
            bind: "legend",
        });
        const action = paramProvenanceSlice.actions.paramChange({
            selector: { scope: [], param: "activation" },
            value: {
                type: "interval",
                intervals: { color: [0.3, "Infinity"] },
            },
        });
        expect(
            normalizeTitle(
                getParamActionInfo(action, /** @type {any} */ (view))
            )
        ).toContain("Brush activation (≥ 0.3)");
    });

    it("formats interval selections with x and y ranges", () => {
        const view = new FakeView({ explicitName: "intervals" });
        view.paramRuntime.registerParam({
            name: "brush",
            select: { type: "interval", encodings: ["x", "y"] },
        });

        const action = paramProvenanceSlice.actions.paramChange({
            selector: { scope: [], param: "brush" },
            value: {
                type: "interval",
                intervals: { x: [1, 2], y: [3, 4] },
            },
        });

        const info = getParamActionInfo(action, /** @type {any} */ (view));
        const title = normalizeTitle(info);

        expect(title).toContain("Brush brush");
        expect(title).toContain("x: 1 \u2013 2");
        expect(title).toContain("y: 3 \u2013 4");
    });

    it("includes origin suffix when the origin view can be resolved", () => {
        const root = new FakeView();
        const view = new FakeView({ title: "Main", explicitName: "main" });
        view.paramRuntime.registerParam({
            name: "brush",
            select: { type: "interval", encodings: ["x"] },
        });

        const originView = new FakeView({
            title: "Origin",
            explicitName: "origin-view",
        });

        root.visit = (visitor) => {
            const result = visitor(/** @type {any} */ (root));
            if (result === VISIT_STOP) {
                return VISIT_STOP;
            }

            if (result === VISIT_SKIP) {
                return;
            }

            if (view.visit(visitor) === VISIT_STOP) {
                return VISIT_STOP;
            }
            return originView.visit(visitor);
        };

        const action = paramProvenanceSlice.actions.paramChange({
            selector: { scope: [], param: "brush" },
            value: { type: "interval", intervals: { x: [1, 2] } },
            origin: {
                type: "datum",
                view: { scope: [], view: "origin-view" },
                keyField: "id",
                key: "X",
            },
        });

        const info = getParamActionInfo(action, /** @type {any} */ (root));
        const title = normalizeTitle(info);

        expect(title).toContain("from Origin");
        expect(title).toContain("in Main");
    });

    it("falls back to explicit view names when titles are missing", () => {
        const view = new FakeView({
            explicitName: "ExplicitView",
            specName: "SpecName",
        });
        view.paramRuntime.registerParam({
            name: "alpha",
            value: 0.2,
            bind: { input: "range" },
        });

        const action = paramProvenanceSlice.actions.paramChange({
            selector: { scope: [], param: "alpha" },
            value: { type: "value", value: 0.75 },
        });

        const info = getParamActionInfo(action, /** @type {any} */ (view));
        const title = normalizeTitle(info);

        expect(title).toContain("in ExplicitView");
        expect(title).not.toContain("SpecName");
    });

    it("prefixes scoped names only when names are ambiguous", () => {
        const panelA = new FakeView({
            title: "Track",
            explicitName: "track",
        });
        panelA.paramRuntime.registerParam({
            name: "brush",
            select: { type: "interval", encodings: ["x"] },
        });
        registerImportInstance(/** @type {any} */ (panelA), "panelA");

        const panelB = new FakeView({
            title: "Track",
            explicitName: "track",
        });
        panelB.paramRuntime.registerParam({
            name: "brush",
            select: { type: "interval", encodings: ["x"] },
        });
        registerImportInstance(/** @type {any} */ (panelB), "panelB");

        const root = new FakeView({ children: [panelA, panelB] });

        const action = paramProvenanceSlice.actions.paramChange({
            selector: { scope: ["panelA"], param: "brush" },
            value: {
                type: "interval",
                intervals: { x: [1, 2] },
            },
        });

        const info = getParamActionInfo(action, /** @type {any} */ (root));
        const title = normalizeTitle(info);

        expect(title).toContain("Brush panelA/brush");
        expect(title).toContain("in panelA/Track");
        expect(title).not.toContain("panelB/brush");
    });
});

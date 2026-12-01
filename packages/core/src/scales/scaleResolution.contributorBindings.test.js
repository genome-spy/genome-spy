import { expect, test, vi } from "vitest";

import { createHeadlessEngine } from "../genomeSpy/headlessBootstrap.js";
import ColumnarReadout from "../data/columnarReadout.js";
import { getRequiredScaleResolution } from "./scaleResolutionTestUtils.js";

test("eligible accessors share one subscription and publish a coherent domain", async () => {
    const { view } = await createHeadlessEngine({
        data: { values: [{ x: 0, end: 10, ignored: 100 }] },
        params: [{ name: "selected", select: "point" }],
        layer: [
            {
                mark: "point",
                encoding: {
                    color: {
                        field: "x",
                        type: "quantitative",
                        condition: { param: "selected", value: "blue" },
                    },
                },
            },
            {
                mark: "point",
                encoding: { color: { field: "end", type: "quantitative" } },
            },
            {
                mark: "point",
                encoding: { color: { field: "x", type: "quantitative" } },
            },
            {
                mark: "point",
                encoding: {
                    color: {
                        field: "ignored",
                        type: "quantitative",
                        domainInert: true,
                    },
                },
            },
        ],
    });
    try {
        const [conditional, distinct, repeated, inert] =
            /** @type {import("../view/layerView.js").default} */ (view)
                .children;
        const collector = conditional.getDataReadout();
        // Share a readout across layers to exercise duplicate contributions.
        vi.spyOn(distinct, "getDataReadout").mockReturnValue(collector);
        vi.spyOn(repeated, "getDataReadout").mockReturnValue(collector);
        const subscribe = vi.spyOn(collector, "subscribeDomainChanges");
        const inertSubscribe = vi.spyOn(
            inert.getDataReadout(),
            "subscribeDomainChanges"
        );
        const color = getRequiredScaleResolution(view, "color");
        color.reconfigure();
        expect(subscribe).toHaveBeenCalledOnce();
        expect(inertSubscribe).not.toHaveBeenCalled();

        const query = vi.spyOn(collector, "getDomain");
        const notified = vi.fn(() => {
            expect(color.getDomain()).toEqual([0, 20]);
            expect(color.scale.domain()).toEqual([0, 20]);
        });
        color.addEventListener("domain", notified);
        const source =
            /** @type {import("../data/sources/inlineSource.js").default} */ (
                view.getDataSource()
            );
        source.updateDynamicData([{ x: 0, end: 20, ignored: 200 }]);
        expect(query).toHaveBeenCalledTimes(2);
        expect(color.getDomain()).toEqual([0, 20]);
        expect(notified).toHaveBeenCalledTimes(1);
        query.mockRestore();
    } finally {
        view.disposeSubtree();
    }
});

test("a detached contributor cannot republish into a live shared scale", async () => {
    const { view } = await createHeadlessEngine({
        layer: [
            {
                data: { values: [{ x: 0 }, { x: 10 }] },
                mark: "point",
                encoding: { x: { field: "x", type: "quantitative" } },
            },
            {
                data: { values: [{ x: 0 }, { x: 20 }] },
                mark: "point",
                encoding: { x: { field: "x", type: "quantitative" } },
            },
        ],
    });
    try {
        const layer = /** @type {import("../view/layerView.js").default} */ (
            view
        );
        const detached = /** @type {import("../view/unitView.js").default} */ (
            layer.children[1]
        );
        const readout = detached.getDataReadout();
        if (!(readout instanceof ColumnarReadout))
            throw new Error("Expected a columnar readout.");
        const snapshot = readout.snapshot;
        const x = getRequiredScaleResolution(view, "x");
        expect(x.getDomain()).toEqual([0, 20]);
        await layer.removeChildAt(1);
        expect(x.getDomain()).toEqual([0, 10]);
        const notified = vi.fn();
        x.addEventListener("domain", notified);
        const active = /** @type {import("../view/unitView.js").default} */ (
            layer.children[0]
        );
        const query = vi.spyOn(active.getDataReadout(), "getDomain");

        // A late publication from an already detached branch must not refresh
        // the remaining contributors, even when its rows would extend the domain.
        readout.install({ status: "ready", snapshot });
        readout.notify();
        expect(x.getDomain()).toEqual([0, 10]);
        expect(query).not.toHaveBeenCalled();
        expect(notified).not.toHaveBeenCalled();
        query.mockRestore();

        const source =
            /** @type {import("../data/sources/inlineSource.js").default} */ (
                active.getDataSource()
            );
        source.updateDynamicData([{ x: 0 }, { x: 30 }]);
        expect(x.getDomain()).toEqual([0, 30]);
        expect(notified).toHaveBeenCalledTimes(1);
    } finally {
        view.disposeSubtree();
    }
});

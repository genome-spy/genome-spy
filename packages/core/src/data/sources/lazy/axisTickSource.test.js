import { describe, expect, test, vi } from "vitest";
import { scaleLinear } from "d3-scale";
import { createHeadlessEngine } from "../../../view/testUtils.js";

import { readoutForSource } from "../../columnar/tests/sourceFixtures.js";
import ViewParamRuntime from "../../../paramRuntime/viewParamRuntime.js";
import AxisTickSource from "./axisTickSource.js";

/**
 * @param {object} options
 * @param {number} options.axisLength
 * @param {string} [options.scaleType]
 * @param {import("../../../genome/genome.js").default} [options.genome]
 * @param {number[]} [options.zoomExtent]
 */
function createViewStub({
    axisLength,
    scaleType = "linear",
    genome,
    zoomExtent,
}) {
    /** @type {(() => void) | undefined} */
    let lastDomainListener;
    /** @type {(() => void) | undefined} */
    let extentListener;
    let currentZoomExtent = zoomExtent;

    const scale = /** @type {any} */ ((/** @type {number} */ value) => value);
    scale.type = scaleType;
    scale.domain = () => [0, 100];
    scale.range = () => [0, axisLength];
    if (scaleType === "index" || scaleType === "locus") {
        scale.step = () => 1;
        scale.bandwidth = () => 1;
    }
    scale.ticks = (/** @type {number | undefined} */ count) =>
        Array.from({ length: count ?? 10 }, (_, index) => index);
    scale.tickFormat = () => (/** @type {number} */ value) => String(value);
    if (genome) {
        scale.genome = () => genome;
    }

    const scaleResolution = {
        getResolvedScaleType: () => scaleType,
        subscribeZoomExtent: (/** @type {() => void} */ listener) => {
            extentListener = listener;
            return () => {
                extentListener = undefined;
            };
        },
        addEventListener: (
            /** @type {string} */ type,
            /** @type {() => void} */ listener
        ) => {
            if (type == "domain") {
                lastDomainListener = listener;
            }
        },
        removeEventListener: (
            /** @type {string} */ type,
            /** @type {() => void} */ listener
        ) => {
            if (type == "domain" && lastDomainListener === listener) {
                lastDomainListener = undefined;
            }
        },
        getAxisLength: () => axisLength,
        getDomain: () => [0, 100],
        getScale: () => scale,
        hasConfiguredZoomExtent: () => currentZoomExtent !== undefined,
        get zoomExtent() {
            return currentZoomExtent;
        },
    };

    const paramRuntime = new ViewParamRuntime(
        () => undefined,
        () => /** @type {any} */ (scaleResolution)
    );

    return {
        getDomainListener: () => lastDomainListener,
        paramRuntime,
        setZoomExtent: (/** @type {number[]} */ extent) => {
            currentZoomExtent = extent;
            extentListener?.();
        },
        view: {
            paramRuntime,
            getScaleResolution: () => scaleResolution,
            isVisible: () => true,
            context: {
                addBroadcastListener: /** @returns {undefined} */ () =>
                    undefined,
                removeBroadcastListener: /** @returns {undefined} */ () =>
                    undefined,
                animator: {
                    requestRender: /** @returns {undefined} */ () => undefined,
                },
                dataFlow: {
                    loadingStatusRegistry: {
                        setSource: /** @returns {undefined} */ () => undefined,
                    },
                },
            },
        },
    };
}

describe("AxisTickSource", () => {
    test("evaluates tickCount ExprRefs with axisLength", async () => {
        const { view } = createViewStub({ axisLength: 160 });
        const source = new AxisTickSource(
            {
                type: "axisTicks",
                channel: "x",
                axis: { tickCount: { expr: "axisLength / 20" } },
            },
            /** @type {any} */ (view)
        );
        const collector = readoutForSource(source);

        await source.load();

        expect([...collector.getData()].map((datum) => datum.value)).toEqual([
            0, 1, 2, 3, 4, 5, 6, 7,
        ]);
    });

    test("does not synthesize an adaptive count without tickCount", async () => {
        const { view } = createViewStub({ axisLength: 160 });
        const source = new AxisTickSource(
            {
                type: "axisTicks",
                channel: "x",
                axis: {},
            },
            /** @type {any} */ (view)
        );
        const collector = readoutForSource(source);

        await source.load();

        expect([...collector.getData()].map((datum) => datum.value)).toEqual([
            0, 1, 2, 3, 4, 5, 6, 7, 8, 9,
        ]);
    });

    test("adds chromosome labels only to locus ticks", async () => {
        const genome = /** @type {any} */ ({
            toChromosome: (/** @type {number} */ value) => ({
                name: value < 2 ? "long_contig_name" : "chr2",
            }),
        });
        const { view: locusView } = createViewStub({
            axisLength: 100,
            scaleType: "locus",
            genome,
        });
        const locusSource = new AxisTickSource(
            {
                type: "axisTicks",
                channel: "x",
                axis: { values: [1, 2] },
            },
            /** @type {any} */ (locusView)
        );
        const locusCollector = readoutForSource(locusSource);

        const { view: linearView } = createViewStub({ axisLength: 100 });
        const linearSource = new AxisTickSource(
            {
                type: "axisTicks",
                channel: "x",
                axis: { values: [1, 2] },
            },
            /** @type {any} */ (linearView)
        );
        const linearCollector = readoutForSource(linearSource);

        await locusSource.load();
        await linearSource.load();

        expect([...locusCollector.getData()]).toEqual([
            {
                value: 1,
                label: "1",
                explicit: true,
                chromLabel: "long_contig_name",
            },
            { value: 2, label: "2", explicit: true, chromLabel: "chr2" },
        ]);
        expect([...linearCollector.getData()]).toEqual([
            { value: 1, label: "1", explicit: true },
            { value: 2, label: "2", explicit: true },
        ]);
    });

    test("adds visible extraValues to continuous scale ticks", async () => {
        const { view } = createViewStub({ axisLength: 100 });
        const source = new AxisTickSource(
            {
                type: "axisTicks",
                channel: "x",
                axis: { tickCount: 5, extraValues: [2, 50, 101] },
            },
            /** @type {any} */ (view)
        );
        const collector = readoutForSource(source);

        await source.load();

        expect(
            [...collector.getData()].map((datum) => [
                datum.value,
                datum.explicit,
            ])
        ).toEqual([
            [0, false],
            [1, false],
            [2, true],
            [3, false],
            [4, false],
            [50, true],
        ]);
    });

    test("ignores extraValues and endpoint ticks on discrete scales", async () => {
        const { view } = createViewStub({
            axisLength: 100,
            scaleType: "band",
        });
        const source = new AxisTickSource(
            {
                type: "axisTicks",
                channel: "x",
                axis: { tickCount: 5, extraValues: [50], tickEndpoints: true },
            },
            /** @type {any} */ (view)
        );
        const collector = readoutForSource(source);

        await source.load();

        expect([...collector.getData()].map((datum) => datum.value)).toEqual([
            0, 1, 2, 3, 4,
        ]);
    });

    test("values take precedence over extraValues and endpoint ticks", async () => {
        const { view } = createViewStub({ axisLength: 100 });
        const source = new AxisTickSource(
            {
                type: "axisTicks",
                channel: "x",
                axis: {
                    values: [10, 20],
                    extraValues: [50],
                    tickEndpoints: "only",
                },
            },
            /** @type {any} */ (view)
        );
        const collector = readoutForSource(source);

        await source.load();

        expect(
            [...collector.getData()].map((datum) => [
                datum.value,
                datum.explicit,
            ])
        ).toEqual([
            [10, true],
            [20, true],
        ]);
    });

    test("endpoint ticks follow exact scale limits without changing them", async () => {
        const { getDomainListener, view } = createViewStub({ axisLength: 55 });
        const scale = /** @type {any} */ (
            scaleLinear().domain([-0.013, 0.0087])
        );
        scale.type = "linear";
        vi.spyOn(view.getScaleResolution(), "getScale").mockReturnValue(scale);
        const source = new AxisTickSource(
            {
                type: "axisTicks",
                channel: "y",
                axis: { tickCount: 3, tickEndpoints: true },
            },
            /** @type {any} */ (view)
        );
        const collector = readoutForSource(source);
        source.activate();
        await source.load();

        // Include reversed and single-valued domains; duplicate ticks stay merged.
        for (const domain of [
            [-0.013, 0.0087],
            [0, 0.0173],
            [0.0087, -0.013],
            [0.005, 0.005],
        ]) {
            scale.domain(domain);
            getDomainListener()();
            const rows = Array.from(collector.getData());
            expect(
                rows.filter((row) => row.explicit).map((row) => row.value)
            ).toEqual(Array.from(new Set(domain)).sort((a, b) => a - b));
            expect(new Set(rows.map((row) => row.value)).size).toBe(
                rows.length
            );
            expect(scale.domain()).toEqual(domain);
        }
        source.dispose();
    });

    test("endpoint-only mode omits generated ticks and extraValues", async () => {
        const { view } = createViewStub({ axisLength: 100 });
        const source = new AxisTickSource(
            {
                type: "axisTicks",
                channel: "x",
                axis: { tickEndpoints: "only", extraValues: [50] },
            },
            /** @type {any} */ (view)
        );
        const collector = readoutForSource(source);
        await source.load();
        expect(Array.from(collector.getData()).map((row) => row.value)).toEqual(
            [0, 100]
        );
        source.dispose();
    });

    test("fractional index endpoints keep their values and replace minor ticks in the same band", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: [{ x: 10 }, { x: 30 }] },
            mark: "point",
            encoding: {
                x: {
                    field: "x",
                    type: "index",
                    scale: { domain: [2.2, 21.2] },
                    axis: null,
                },
            },
        });
        const scale = view.getScaleResolution("x").getScale();
        const before = scale.domain();
        const source = new AxisTickSource(
            {
                type: "axisTicks",
                channel: "x",
                axis: { tickEndpoints: true, tickCount: 2, minorTicks: true },
            },
            view
        );
        const collector = readoutForSource(source);
        await source.load();

        expect(
            Array.from(collector.getData())
                .filter((row) => row.explicit)
                .map((row) => row.value)
        ).toEqual([2.2, 21.2]);
        // The left endpoint occupies band 2. Keep the next subdivision at 4.
        expect(
            Array.from(collector.getData()).find((row) => !row.major)?.value
        ).toBe(4);
        expect(scale.domain()).toEqual(before);
        source.dispose();
        view.disposeSubtree();
    });

    test("marks ticks at a configured index zoom extent", async () => {
        const { view } = createViewStub({
            axisLength: 2000,
            scaleType: "index",
            // Index extents use an internal half-open upper bound.
            zoomExtent: [1, 1069],
        });
        const source = new AxisTickSource(
            {
                type: "axisTicks",
                channel: "x",
                axis: { values: [1, 500, 1068] },
            },
            /** @type {any} */ (view)
        );
        const collector = readoutForSource(source);

        await source.load();

        expect([...collector.getData()]).toEqual([
            { value: 1, label: "1", explicit: true, zoomExtent: true },
            { value: 500, label: "500", explicit: true },
            {
                value: 1068,
                label: "1068",
                explicit: true,
                zoomExtent: true,
            },
        ]);
    });

    test("repropagates when zoom-extent ticks change", async () => {
        const { setZoomExtent, view } = createViewStub({
            axisLength: 100,
            zoomExtent: [0, 4],
        });
        const source = new AxisTickSource(
            {
                type: "axisTicks",
                channel: "x",
                axis: { tickCount: 5 },
            },
            /** @type {any} */ (view)
        );
        const collector = readoutForSource(source);
        await source.load();
        const published = vi.fn();
        collector.observe(published);

        setZoomExtent([0, 3]);

        expect(published).toHaveBeenCalledOnce();
        expect(
            [...collector.getData()].map((datum) => datum.zoomExtent)
        ).toEqual([true, undefined, undefined, true, undefined]);
    });

    test("updates ticks when a tickCount expression dependency changes", async () => {
        const { paramRuntime, view } = createViewStub({ axisLength: 160 });
        const setSpacing = paramRuntime.allocateSetter("spacing", 40);
        const source = new AxisTickSource(
            {
                type: "axisTicks",
                channel: "x",
                axis: { tickCount: { expr: "axisLength / spacing" } },
            },
            /** @type {any} */ (view)
        );
        const collector = readoutForSource(source);

        await source.load();
        setSpacing(20);
        await paramRuntime.whenPropagated();

        expect([...collector.getData()].map((datum) => datum.value)).toEqual([
            0, 1, 2, 3, 4, 5, 6, 7,
        ]);
    });

    test("does not propagate unchanged ticks on domain events", async () => {
        const { getDomainListener, view } = createViewStub({
            axisLength: 160,
        });
        const source = new AxisTickSource(
            {
                type: "axisTicks",
                channel: "x",
                axis: {},
            },
            /** @type {any} */ (view)
        );
        const collector = readoutForSource(source);
        const onDomainChangedSpy = vi.spyOn(source, "onDomainChanged");

        source.activate();
        await source.load();
        onDomainChangedSpy.mockClear();
        const published = vi.fn();
        collector.observe(published);
        getDomainListener()?.();

        expect(onDomainChangedSpy).toHaveBeenCalledOnce();
        expect(published).not.toHaveBeenCalled();
    });

    test("updates labels when the domain changes but ticks do not", async () => {
        const { getDomainListener, view } = createViewStub({ axisLength: 20 });
        const scale = /** @type {any} */ (scaleLinear().domain([0, 0]));
        scale.type = "linear";
        vi.spyOn(view.getScaleResolution(), "getScale").mockReturnValue(scale);

        const source = new AxisTickSource(
            {
                type: "axisTicks",
                channel: "y",
                axis: { tickCount: 1 },
            },
            /** @type {any} */ (view)
        );
        const collector = readoutForSource(source);
        source.activate();
        await source.load();
        expect([...collector.getData()].map((datum) => datum.label)).toEqual([
            "0.000000",
        ]);

        const published = vi.fn();
        collector.observe(published);
        scale.domain([0, 4]);
        getDomainListener()?.();

        expect([...collector.getData()].map((datum) => datum.label)).toEqual([
            "0",
        ]);
        expect(published).toHaveBeenCalledOnce();

        published.mockClear();
        scale.domain([0, 4.1]);
        getDomainListener()?.();
        expect(published).not.toHaveBeenCalled();
    });

    test("removes domain listeners on dispose", () => {
        const { getDomainListener, view } = createViewStub({
            axisLength: 160,
        });
        const source = new AxisTickSource(
            {
                type: "axisTicks",
                channel: "x",
                axis: { tickCount: { expr: "axisLength / 20" } },
            },
            /** @type {any} */ (view)
        );
        source.activate();
        const domainListener = getDomainListener();

        source.dispose();

        expect(getDomainListener()).toBeUndefined();
        expect(() => domainListener()).not.toThrow();
    });
});

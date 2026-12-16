import { createHeadlessEngine } from "@genome-spy/core/genomeSpy/headlessBootstrap.js";
import { getNamedScaleResolutions } from "@genome-spy/core/view/viewUtils.js";
import Animator from "@genome-spy/core/utils/animator.js";
import { describe, expect, test } from "vitest";
import {
    collectScaleDomains,
    restoreScaleDomains,
    shouldSerializeScaleDomain,
} from "./scaleDomainUtils.js";

describe("scaleDomainUtils", () => {
    test("skips separate scale-domain serialization when a linked selection is persisted", () => {
        const resolution = {
            getResolvedScaleType: () => "linear",
            getLinkedSelectionDomainInfo: () => ({
                param: "brush",
                encoding: "x",
                persist: true,
            }),
        };

        expect(shouldSerializeScaleDomain(resolution)).toBe(false);
    });

    test("serializes scale domains when the linked selection is ephemeral", () => {
        const resolution = {
            getResolvedScaleType: () => "linear",
            getLinkedSelectionDomainInfo: () => ({
                param: "brush",
                encoding: "x",
                persist: false,
            }),
        };

        expect(shouldSerializeScaleDomain(resolution)).toBe(true);
    });

    test("collects only separately persisted scale domains", () => {
        const genomeSpy = {
            getNamedScaleResolutions: () =>
                new Map([
                    [
                        "linked",
                        {
                            getResolvedScaleType: () => "index",
                            isZoomed: () => true,
                            getComplexDomain: () => [1, 2],
                            getLinkedSelectionDomainInfo: () => ({
                                param: "brush",
                                encoding: "x",
                                persist: true,
                            }),
                        },
                    ],
                    [
                        "ephemeralLinked",
                        {
                            getResolvedScaleType: () => "index",
                            isZoomed: () => true,
                            getComplexDomain: () => [3, 4],
                            getLinkedSelectionDomainInfo: () => ({
                                param: "brush",
                                encoding: "x",
                                persist: false,
                            }),
                        },
                    ],
                    ...["band", "point"].map((type) => [
                        type,
                        {
                            getResolvedScaleType: () => type,
                            isZoomed: () => true,
                            getComplexDomain: () => [0, 1],
                        },
                    ]),
                    [
                        "plain",
                        {
                            getResolvedScaleType: () => "index",
                            isZoomed: () => true,
                            getComplexDomain: () => [5, 6],
                            getLinkedSelectionDomainInfo: () => undefined,
                        },
                    ],
                ]),
        };

        expect(
            collectScaleDomains(genomeSpy, (scaleResolution) =>
                scaleResolution.isZoomed()
            )
        ).toEqual({
            ephemeralLinked: [3, 4],
            plain: [5, 6],
        });
    });
});

test("bookmarks save the mapped target during motion and restore one domain in authored order", async () => {
    const animator = new Animator(() => {});
    animator.requestRender = () => {};
    const plot = (name, end) => ({
        mark: "point",
        encoding: {
            x: {
                field: "a",
                type: "quantitative",
                scale: { name, domain: [0, end], nice: false, zoom: true },
            },
        },
    });
    const { view } = await createHeadlessEngine(
        {
            data: {
                values: [
                    { a: 2, b: 20 },
                    { a: 8, b: 80 },
                ],
            },
            resolve: { scale: { x: "independent" } },
            vconcat: [
                plot("first", 10),
                {
                    mark: "link",
                    mapNavigation: true,
                    encoding: {
                        x: { field: "a", scale: { neighbor: "above" } },
                        x2: { field: "b", scale: { neighbor: "below" } },
                    },
                },
                plot("second", 100),
            ],
        },
        { contextOptions: { animator } }
    );
    const named = getNamedScaleResolutions(view);
    const save = () =>
        collectScaleDomains({ getNamedScaleResolutions: () => named }, (s) =>
            s.isZoomable()
        );
    await named.get("second").zoomTo([20, 80]);
    expect(named.get("first").getDomain()).toEqual([0, 10]);
    expect(save()).toEqual({ first: [2, 8] });
    await restoreScaleDomains(named, { second: [30, 40], first: [2, 8] });
    expect(named.get("first").getDomain()).toEqual([2, 8]);
    expect(named.get("second").getDomain()).toEqual([20, 80]);
    await restoreScaleDomains(named, { second: [40, 60] });
    expect(save().first[0]).toBeCloseTo(4);
    view.disposeSubtree();
});

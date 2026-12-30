import { expect, onTestFinished, test, vi } from "vitest";
import { createHeadless } from "@genome-spy/core/headless";
import { createDatumSearch } from "./search.js";

test("loads an imported track and checks transformed values and encoded loci in Node", async () => {
    const fetchResource = vi
        .spyOn(globalThis, "fetch")
        .mockImplementation(async (url) => {
            if (url === "https://example.test/fixture/track.json") {
                return Response.json({
                    name: "hits",
                    data: { url: "hits.tsv" },
                    transform: [
                        {
                            type: "lookup",
                            from: {
                                lazy: { type: "axisGenome", channel: "x" },
                            },
                            key: "name",
                            fields: "chrom",
                            values: ["odd"],
                        },
                        {
                            type: "formula",
                            expr: "-log(datum.p) / LN10",
                            as: "score",
                        },
                    ],
                    mark: "point",
                    encoding: {
                        x: {
                            chrom: "chrom",
                            pos: "pos",
                            offset: 1,
                            type: "locus",
                            scale: { name: "genome", zoom: true },
                        },
                        y: { field: "score", type: "quantitative" },
                        search: { field: "variant" },
                    },
                });
            }
            if (url === "https://example.test/fixture/hits.tsv") {
                return new Response(
                    "chrom\tpos\tvariant\tp\nctgB\t101\trs-check\t1e-8\n"
                );
            }
            throw new Error("Unexpected request: " + url);
        });

    onTestFinished(() => fetchResource.mockRestore());
    const instance = await createHeadless(
        {
            assembly: "custom",
            genomes: {
                custom: {
                    contigs: [
                        { name: "ctgA", size: 1000 },
                        { name: "ctgB", size: 1000 },
                    ],
                },
            },
            vconcat: [{ import: { url: "track.json" } }],
        },
        { baseUrl: "https://example.test/fixture/" }
    );
    onTestFinished(instance.finalize);

    expect(typeof document).toBe("undefined");
    const { matches } = createDatumSearch(instance.views).findDatums(
        "rs-check",
        {
            limit: 1,
        }
    );
    expect(matches).toHaveLength(1);
    const [match] = matches;
    expect(match.targets).toEqual([
        expect.objectContaining({ kind: "locus", interval: [1100, 1101] }),
    ]);
    const unit = match.view;
    expect(unit.data.read({ scope: "all", limit: 1 })).toMatchObject({
        rows: [{ variant: "rs-check", score: 8, odd: false }],
        truncated: false,
    });
    const scale = instance.getScaleResolutionByName("genome");
    await scale.zoomTo([1100, 1100]);
    expect(scale.getDomain()).toEqual([1100, 1101]);
    expect(instance.dataLoading.getSnapshot()).toContainEqual(
        expect.objectContaining({
            status: "complete",
            viewPath: expect.stringContaining("hits"),
        })
    );

    instance.finalize();
    expect(unit.isAlive()).toBe(false);
    expect(() => unit.data.read({ scope: "all", limit: 1 })).toThrow(
        /finalized/
    );
    expect(() => instance.dataLoading.getSnapshot()).toThrow(/finalized/);
});

test("reports a failed URL without losing rows from the other view", async () => {
    const fetchResource = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValue(
            new Response(null, { status: 404, statusText: "Not Found" })
        );
    const logError = vi.spyOn(console, "error").mockImplementation(() => {});
    onTestFinished(() => {
        fetchResource.mockRestore();
        logError.mockRestore();
    });

    const instance = await createHeadless(
        {
            baseUrl: "https://example.test/",
            params: [{ name: "factor", value: 1 }],
            vconcat: [
                { data: { url: "missing.tsv" }, mark: "point" },
                {
                    name: "available",
                    data: { name: "sample" },
                    transform: [
                        {
                            type: "formula",
                            expr: "datum.value * factor",
                            as: "scaled",
                        },
                    ],
                    mark: "point",
                },
            ],
        },
        {
            namedDataProvider: (name) => {
                expect(name).toBe("sample");
                return [{ value: 42 }];
            },
        }
    );
    onTestFinished(instance.finalize);

    expect(instance.dataLoading.getSnapshot()).toContainEqual(
        expect.objectContaining({
            status: "error",
            errorPhase: "request",
            message: expect.stringContaining("missing.tsv"),
        })
    );
    const unit = instance.views.get({ scope: [], view: "available" });
    instance.params.get("factor").setValue(2);
    await instance.whenPropagated();
    expect(unit.data.read({ scope: "all", limit: 1 })).toEqual({
        rows: [{ value: 42, scaled: 84 }],
        truncated: false,
    });
});

test("rejects initialization errors from the real dataflow", async () => {
    const report = vi.spyOn(console, "error").mockImplementation(() => {});
    onTestFinished(() => report.mockRestore());
    await expect(
        createHeadless({
            data: { values: [{ value: 42 }] },
            mark: "point",
            encoding: { x: { field: "missing", type: "quantitative" } },
        })
    ).rejects.toThrow(/Invalid field "missing"/);
    expect(report).toHaveBeenCalledWith(
        expect.objectContaining({
            message: expect.stringContaining('Invalid field "missing"'),
        })
    );
});

test("rejects a pending import when the instance is finalized", async () => {
    /** @type {PromiseWithResolvers<Response>} */
    const response = Promise.withResolvers();
    /** @type {PromiseWithResolvers<void>} */
    const started = Promise.withResolvers();
    const importUrl = "https://example.test/track.json";
    const fetchResource = vi
        .spyOn(globalThis, "fetch")
        .mockImplementation((url) => {
            if (url === importUrl) {
                started.resolve();
                return response.promise;
            }

            return Promise.resolve(Response.json([{ value: 42 }]));
        });
    onTestFinished(() => fetchResource.mockRestore());

    const instance = await createHeadless({
        baseUrl: "https://example.test/",
        vconcat: [{ data: { values: [{}] }, mark: "point" }],
    });
    onTestFinished(instance.finalize);
    const insertion = instance.views.insert("root", {
        import: { url: "track.json" },
    });
    const rejected = expect(insertion).rejects.toThrow(/disposed view/);
    await started.promise;

    // Release the import after disposal. Its URL data loader must never start.
    instance.finalize();
    response.resolve(
        Response.json({ data: { url: "late.json" }, mark: "point" })
    );

    await rejected;
    expect(fetchResource).toHaveBeenCalledTimes(1);
});

test("generator imports keep independent scopes at startup and after insertion", async () => {
    /** @param {{ value: number }} args @returns {import("./spec/view.js").UnitSpec} */
    function point({ value }) {
        return {
            name: "dot",
            data: { values: [{ value }] },
            transform: [
                { type: "formula", expr: "datum.value * factor", as: "scaled" },
            ],
            mark: "point",
        };
    }

    // Reuse a definition to catch import-site overrides leaking into the next call.
    /** @type {import("./spec/view.js").LayerSpec} */
    const panel = {
        params: [{ name: "factor", value: 1 }],
        layer: [{ import: { generator: "point", args: { value: 7 } } }],
    };
    const source = { generator: "panel" };
    const instance = await createHeadless(
        { vconcat: [{ import: source, name: "a", params: { factor: 2 } }] },
        { generators: { panel: () => panel, point } }
    );
    onTestFinished(instance.finalize);
    const { views } = instance;
    const second = await views.insert("root", { import: source, name: "b" });
    /** @param {string} name */
    const rows = (name) =>
        views
            .get({ scope: [name], view: "dot" })
            .data.read({ scope: "all", limit: 1 }).rows;
    expect(rows("b")).toEqual([{ value: 7, scaled: 7 }]);
    second.params.get("factor").setValue(3);
    await instance.whenPropagated();
    expect(rows("b")).toEqual([{ value: 7, scaled: 21 }]);
    expect(rows("a")).toEqual([{ value: 7, scaled: 14 }]);
    await views.remove(second);
    expect(rows("a")).toEqual([{ value: 7, scaled: 14 }]);
    await expect(
        createHeadless({ vconcat: [{ import: source }] })
    ).rejects.toThrow(/Unknown view generator "panel"/);
});

test("generator errors identify the authored import", async () => {
    const site = { import: { generator: "range" } };
    const options = {
        generators: {
            range() {
                throw new Error("Missing endpoints");
            },
        },
        /** @param {object} source */
        getSpecOrigin: (source) => (source === site ? "panel" : undefined),
    };
    const failure = {
        message: expect.stringContaining(
            'generator "range": Missing endpoints'
        ),
        specLocation: { origin: "panel", path: ["import"] },
    };
    await expect(
        createHeadless({ vconcat: [site] }, options)
    ).rejects.toMatchObject(failure);

    const instance = await createHeadless({ vconcat: [] }, options);
    onTestFinished(instance.finalize);
    await expect(instance.views.insert("root", site)).rejects.toMatchObject(
        failure
    );
});

test("rejects unsupported generator calls before constructing a view", async () => {
    const site = { import: { generator: "panel" } };
    // These mistakes are possible in plain JavaScript or unvalidated JSON.
    // @ts-expect-error Root specifications cannot be imports.
    await expect(createHeadless(site)).rejects.toThrow(/parent view/);
    await expect(
        createHeadless(
            { vconcat: [site] },
            {
                generators: {
                    // @ts-expect-error Async generators are unsupported.
                    panel: async () => {
                        throw new Error("unexpected");
                    },
                },
            }
        )
    ).rejects.toThrow(/must be synchronous/);
});

test("generated views must fit the receiving container", async () => {
    await expect(
        createHeadless(
            { layer: [{ import: { generator: "pair" } }] },
            {
                generators: { pair: () => ({ vconcat: [{ mark: "point" }] }) },
            }
        )
    ).rejects.toThrow(/LayerView accepts only/);
});

test("config names belong to one instance and report the failing array entry", async () => {
    const site = { import: { template: "dot" }, config: [{}, "dark"] };
    const options = {
        /** @param {object} source */
        getSpecOrigin: (source) => (source === site ? "child" : undefined),
    };
    /** @type {import("./spec/view.js").VConcatSpec} */
    const root = {
        templates: { dot: { mark: "point" } },
        data: { values: [{}] },
        vconcat: [site],
    };
    const first = await createHeadless(root, {
        ...options,
        configs: { dark: { point: { color: "red" } } },
    });
    onTestFinished(first.finalize);

    // A built-in theme name doesn't register a configuration in another host.
    await expect(createHeadless(root, options)).rejects.toMatchObject({
        message: expect.stringContaining('Unknown configuration "dark"'),
        specLocation: { origin: "child", path: ["config", 1] },
    });
    await expect(
        first.views.insert("root", { mark: "point", config: "constructor" })
    ).rejects.toThrow(/Unknown configuration "constructor"/);
});

test("unknown config names keep the authored root location", async () => {
    // Both headless startup and multiscale normalization copy the root.
    /** @type {import("./spec/view.js").MultiscaleSpec} */
    const root = {
        config: "missing",
        multiscale: [{ mark: "point" }],
        stops: [],
    };
    await expect(
        createHeadless(root, {
            getSpecOrigin: (source) => (source === root ? "root" : undefined),
        })
    ).rejects.toMatchObject({
        specLocation: { origin: "root", path: ["config"] },
    });
});

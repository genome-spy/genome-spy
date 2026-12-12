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

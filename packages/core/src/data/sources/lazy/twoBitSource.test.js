import { readFileSync } from "node:fs";
import { assert, expect, it, onTestFinished, vi } from "vitest";
import { createHeadlessEngine } from "../../../view/testUtils.js";
import TwoBitSource from "./twoBitSource.js";

it("loads 2bit ranges across contigs and exposes coordinates and masked bases", async () => {
    const bytes = readFileSync(
        new URL(
            "../../../../testFixtures/twobit-reference.2bit",
            import.meta.url
        )
    );
    const reference = "https://references.example/data/twobit-reference.2bit";

    // Serve a synthetic 2bit fixture with masked and unknown bases over HTTP.
    const fetch = vi.fn(
        async (
            /** @type {string} */ url,
            /** @type {RequestInit} */ init = {}
        ) => {
            expect(url).toBe(reference);
            const range = new Headers(init.headers).get("range");
            assert(range?.startsWith("bytes="));
            const [start, last] = range
                .slice("bytes=".length)
                .split("-")
                .map(Number);
            const end = Math.min(last + 1, bytes.length);
            return new Response(Uint8Array.from(bytes.subarray(start, end)), {
                status: 206,
                headers: {
                    "content-range": `bytes ${start}-${end - 1}/${bytes.length}`,
                },
            });
        }
    );
    vi.stubGlobal("fetch", fetch);
    onTestFinished(() => {
        vi.unstubAllGlobals();
    });

    const { view } = await createHeadlessEngine({
        baseUrl: "https://references.example/",
        data: {
            lazy: {
                type: "twobit",
                url: "data/twobit-reference.2bit",
                debounce: 0,
            },
        },
        transform: [
            {
                type: "flattenSequence",
                field: "sequence",
                as: ["offset", "base"],
            },
            { type: "formula", expr: "datum.start + datum.offset", as: "pos" },
        ],
        mark: "text",
        encoding: {
            x: {
                chrom: "chrom",
                pos: "pos",
                type: "locus",
                scale: {
                    assembly: {
                        contigs: [
                            { name: "chrA", size: 8 },
                            { name: "chrB", size: 8 },
                        ],
                    },
                },
            },
            text: { field: "base" },
        },
    });
    onTestFinished(() => view.disposeSubtree());

    const source = view.getDataSource();
    assert(source instanceof TwoBitSource);
    await source.requestInterval([3, 11]);

    expect(source.resultError).toBeUndefined();
    expect(
        Array.from(view.getDataReadout().getData(), ({ chrom, pos, base }) => [
            chrom,
            pos,
            base,
        ])
    ).toEqual([
        ["chrA", 3, "n"],
        ["chrA", 4, "N"],
        ["chrA", 5, "g"],
        ["chrA", 6, "t"],
        ["chrA", 7, "A"],
        ["chrB", 0, "T"],
        ["chrB", 1, "G"],
        ["chrB", 2, "C"],
    ]);
});

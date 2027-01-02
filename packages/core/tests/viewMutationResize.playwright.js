import { expect, test } from "playwright/test";

test("removing a track and zooming immediately settles without a resize loop", async ({
    page,
}) => {
    await page.route("**/tracks.html", (route) =>
        route.fulfill({
            contentType: "text/html",
            body: '<!doctype html><div id="host"></div>',
        })
    );
    await page.goto("/tracks.html");

    const result = await page.evaluate(async () => {
        const { embed } = await import("/index.js");
        const errors = [];
        globalThis.addEventListener("error", (event) =>
            errors.push(event.message)
        );
        const frame = () =>
            new Promise((resolve) => globalThis.requestAnimationFrame(resolve));
        /** @param {number} pos */
        const locus = (pos) => ({ chrom: "chr11", pos });
        const track = {
            height: 60,
            data: { values: [locus(5227000)] },
            mark: "point",
            encoding: {
                x: { type: "locus", chrom: "chrom", pos: "pos", axis: null },
            },
        };
        const api = await embed(
            "#host",
            {
                padding: 0,
                spacing: 0,
                scales: {
                    x: {
                        name: "locus",
                        type: "locus",
                        assembly: "hg38",
                        zoom: true,
                        domain: [locus(5222000), locus(5239000)],
                    },
                },
                resolve: { scale: { x: "shared" } },
                vconcat: [track],
            },
            { renderer: "webgl" }
        );
        const scale = api.getScaleResolutionByName("locus");
        const host = globalThis.document.querySelector("#host");
        await frame();
        await frame();

        // Remove in the insertion frame, before the browser delivers its resize.
        const second = await api.views.insert("root", track);
        await frame();
        const expanded = host.clientHeight;
        await api.views.remove(second);
        await scale.zoomTo([locus(5226990), locus(5227050)], { duration: 0 });
        await frame();
        await frame();

        return {
            errors,
            expanded,
            height: host.clientHeight,
            domain: scale.getComplexDomain(),
        };
    });

    expect(result.errors).toEqual([]);
    expect(result.expanded).toBe(120);
    expect(result.height).toBe(60);
    expect(result.domain).toEqual([
        { chrom: "chr11", pos: 5226990 },
        { chrom: "chr11", pos: 5227050 },
    ]);
});

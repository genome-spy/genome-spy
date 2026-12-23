import { expect, test } from "playwright/test";

test("picked records and shared selections keep the originating layer's fields", async ({
    page,
}) => {
    await page.route("**/records.html", (route) =>
        route.fulfill({
            contentType: "text/html",
            body: '<body style="margin:0"><div id="host" style="width:200px;height:100px"></div></body>',
        })
    );
    await page.goto("/records.html");
    const hit = await page.evaluate(async () => {
        const { embed } = await import("/index.js");
        const { default: renderTooltip } =
            await import("/tooltip/dataTooltipHandler.js");
        const state = (globalThis.records = {});
        const params = [
            {
                name: "selected",
                push: "outer",
                select: { type: "point", toggle: true },
            },
        ];
        const api = await embed(
            "#host",
            {
                padding: 0,
                width: 200,
                height: 100,
                params: [{ name: "selected" }],
                data: {
                    values: [
                        { id: 1, group: "A", extra: "one", _score: 3 },
                        { id: 2, group: "B", extra: "two", _score: 4 },
                    ],
                },
                encoding: { key: { field: "id" }, y: { value: 0.5 } },
                layer: [
                    {
                        name: "first",
                        params,
                        transform: [{ type: "filter", expr: "datum.id == 1" }],
                        mark: { type: "point", size: 500, filled: true },
                        encoding: {
                            x: { value: 0.25 },
                            color: {
                                condition: {
                                    param: "selected",
                                    empty: false,
                                    field: "group",
                                    type: "nominal",
                                    scale: { domain: ["A"], range: ["red"] },
                                    legend: null,
                                },
                                value: "gray",
                            },
                            tooltip: [
                                { field: "group", title: "Group" },
                                { expr: "datum._score * 2", title: "Score" },
                            ],
                        },
                    },
                    {
                        name: "second",
                        params,
                        transform: [{ type: "filter", expr: "datum.id == 2" }],
                        mark: { type: "point", size: 500 },
                        encoding: {
                            x: { value: 0.75 },
                            retain: { field: "extra" },
                        },
                    },
                ],
            },
            {
                renderer: "canvas",
                experimentalEncodedPublicFields: true,
                tooltipHandlers: {
                    async default(datum, mark, params, context) {
                        state.tooltip = datum;
                        state.keys = context
                            .flattenDatumRows()
                            .map((row) => row.key);
                        // The App also copies the context when formatting sample labels.
                        return renderTooltip(datum, mark, params, {
                            ...context,
                        });
                    },
                },
            }
        );
        api.addEventListener("click", (event) => (state.click = event.datum));
        const first = api.views.get({ scope: [], view: "first" });
        first.marks.subscribe(
            "click",
            (event) => (state.mark = event.hit.datum)
        );
        globalThis.selected = first.params.getSelection("selected");
        globalThis.selected.setValue([[1]]);
        await new Promise((r) =>
            globalThis.requestAnimationFrame(() =>
                globalThis.requestAnimationFrame(r)
            )
        );
        return (await first.marks.pick({ x: 50, y: 50 })).hit?.datum;
    });
    const first = { id: 1, group: "A" };
    expect(hit).toEqual(first);
    // Coalesced moves can suppress the tooltip until the next pointer event.
    await expect
        .poll(
            async () => {
                await page.mouse.move(49, 50);
                await page.mouse.move(50, 50);
                return page.locator(".gs-tooltip th").allTextContents();
            },
            { intervals: [100] }
        )
        .toEqual(["Group", "Score"]);
    await expect(page.locator(".gs-tooltip td").last()).toHaveText("6");
    await expect(page.locator(".gs-tooltip .color-legend")).toHaveCSS(
        "background-color",
        "rgb(255, 0, 0)"
    );
    await page.mouse.click(50, 50);
    await expect
        .poll(() => page.evaluate(() => globalThis.records))
        .toEqual({
            click: first,
            mark: first,
            tooltip: first,
            keys: ["id", "group"],
        });
    await page.keyboard.down("Shift");
    await page.mouse.move(150, 50, { steps: 10 });
    await page.mouse.click(150, 50);
    await expect
        .poll(() => page.evaluate(() => globalThis.selected.getValue().data))
        .toEqual([first, { id: 2, extra: "two" }]);
    await page.mouse.move(50, 50, { steps: 10 });
    await page.mouse.click(50, 50);
    await page.keyboard.up("Shift");
    await expect
        .poll(() => page.evaluate(() => globalThis.selected.getValue().data))
        .toEqual([{ id: 2, extra: "two" }]);
});

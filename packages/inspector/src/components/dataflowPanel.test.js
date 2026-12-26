// @vitest-environment jsdom

import { expect, test } from "vitest";
import { GsInspectorDataflowPanel } from "./dataflowPanel.js";

test("highlights unfinished nodes even when completed nodes also have zero rows", async () => {
    const panel = new GsInspectorDataflowPanel();
    const source = {
        id: "source",
        parentId: undefined,
        childIds: ["collector"],
        label: "inlineSource",
        count: 0,
        first: null,
        completed: true,
        initialized: true,
        disposed: false,
        params: undefined,
        viewId: undefined,
        viewPath: undefined,
        domainSensitiveScaleChannels: [],
        fields: {
            available: ["SAMPLES", "POS"],
            loaded: ["POS"],
            storage: [
                { field: "POS", type: "Uint32Array", bytes: 8 },
                { field: "POS", type: "Array" },
            ],
            complete: true,
            requested: [["POS"]],
        },
    };
    panel.snapshot = {
        dataflow: {
            sourceIds: [source.id],
            collectorCount: 1,
            nodes: [
                source,
                {
                    ...source,
                    id: "collector",
                    parentId: source.id,
                    childIds: [],
                    label: "collect",
                    completed: false,
                },
            ],
        },
    };

    document.body.append(panel);
    try {
        await panel.updateComplete;
        const [ready, incomplete] = panel.shadowRoot.querySelectorAll(".node");
        expect(ready.querySelector(".badge")).toBeNull();
        expect(incomplete.querySelector(".badge").textContent).toBe(
            "incomplete"
        );
        const available = Array.from(
            panel.shadowRoot.querySelectorAll("dt")
        ).find((term) => term.textContent === "Available");
        const loaded = Array.from(panel.shadowRoot.querySelectorAll("dt")).find(
            (term) => term.textContent === "Loaded"
        );
        expect(available.nextElementSibling.textContent.trim()).toBe(
            "SAMPLES, POS"
        );
        expect(loaded.nextElementSibling.textContent.trim()).toBe("POS");
        const rows = panel.shadowRoot.querySelectorAll("tbody tr");
        expect(
            Array.from(rows, (row) =>
                Array.from(row.cells, (cell) => cell.textContent.trim())
            )
        ).toEqual([
            ["POS", "Uint32Array", "8"],
            ["POS", "Array", "Unknown"],
        ]);
    } finally {
        panel.remove();
    }
});

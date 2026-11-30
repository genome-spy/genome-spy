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
    } finally {
        panel.remove();
    }
});

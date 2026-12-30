import { expect, test } from "vitest";
import { labelTracks } from "./ucsc.js";

test("a hub formatter can specialize some entries without changing the catalogue", () => {
    const hub = {
        title: "Lab",
        assembly: "hg38",
        tracks: ["signal", "peaks"].map((id) => ({
            id,
            title: id,
            groups: [],
            subgroups: { assay: { label: "ATAC" }, sample: { label: "K562" } },
        })),
    };
    const [signal, peaks] = labelTracks(hub, (track, defaults) => {
        if (track.id === "signal")
            return {
                ...defaults,
                title: "K562 reads",
                fullTitle: "K562 ATAC read coverage",
                subtitle: "Replicate 1",
            };
    });
    expect(signal.trackInfo).toMatchObject({
        compactTitle: "K562 reads",
        fullTitle: "K562 ATAC read coverage",
        subtitle: "Replicate 1",
        assay: "ATAC",
        shortLabel: "signal",
    });
    expect(peaks.trackInfo.compactTitle).toBe("ATAC, K562");
    expect(peaks.trackInfo.fullTitle).toBe(peaks.trackInfo.compactTitle);
    expect(labelTracks(hub)[0].trackInfo.compactTitle).toBe("ATAC, K562");
});

test("keeps aliases of one file stable across unrelated browsing paths", () => {
    const tracks = ["By tissue", "By mark"].map((title) => ({
        title: "K562 CTCF",
        url: "https://example.org/k562.bw",
        groups: [{ title }],
        subgroups: {},
    }));
    const entries = labelTracks({ url: "https://example.org/hub.txt", tracks });
    expect(
        entries.every(
            (entry) =>
                entry.trackInfo.compactTitle === "K562 CTCF" && !entry.shared
        )
    ).toBe(true);
});

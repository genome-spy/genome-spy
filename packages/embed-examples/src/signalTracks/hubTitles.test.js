import { expect, test } from "vitest";
import { examples, labelTracks } from "./hubTitles.js";

test("keeps the assay and sample in dense footprint headings", () => {
    const [entry] = labelTracks({
        url: examples["VISION footprints"],
        tracks: [
            {
                title: "fdr0.05",
                description: "Bcells CD19+-DS17186 footprints (fdr0.05)",
            },
        ],
    });
    expect(entry.label.title).toBe("CD19+ footprints");
    expect(entry.label.trackInfo.subtitle).toBe("FDR 0.05, DS17186");
});

test("keeps study names in subtitles when MethBase reuses a file", () => {
    const tracks = ["Akalin 2012", "Blattler 2014"].map((study) => ({
        title: "HCT116",
        url: "https://example.org/Human_HCT116.pmd.bb",
        groups: [{ title: study }, { title: "PMD" }],
        subgroups: { view: { label: "partially methylated domain" } },
    }));
    const entries = labelTracks({ url: examples.MethBase, tracks });
    expect(entries.map(({ label }) => label.title)).toEqual([
        "PMD, HCT116",
        "PMD, HCT116",
    ]);
    expect(entries.map(({ label }) => label.trackInfo.subtitle)).toEqual([
        "Akalin 2012",
        "Blattler 2014",
    ]);
    expect(entries.every((entry) => entry.shared)).toBe(true);
});

test("uses the refTSS source accession without rewriting catalogue metadata", () => {
    const track = {
        title: "PRJNA597322",
        description:
            "Source of refTSS4: reprocessed PRJNA548673 ReCappable-seq",
    };
    const [entry] = labelTracks({ url: examples.refTSS, tracks: [track] });
    expect(entry.label.title).toBe("refTSS4 ReCappable-seq");
    expect(entry.label.trackInfo.accession).toBe("PRJNA548673");
    expect(entry.label.trackInfo.shortLabel).toBe(track.title);
    expect(track.title).toBe("PRJNA597322");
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
            (entry) => entry.label.title === "K562 CTCF" && !entry.shared
        )
    ).toBe(true);
});

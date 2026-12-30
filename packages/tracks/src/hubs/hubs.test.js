import { expect, test } from "vitest";
import { labelTracks } from "@genome-spy/tracks/ucsc";
import {
    encodeIntegrative,
    methBase,
    refTss,
    vision,
} from "@genome-spy/tracks/hubs";

test("keeps the assay and sample in dense footprint headings", () => {
    const [entry] = labelTracks(
        {
            url: vision.url,
            tracks: [
                {
                    title: "fdr0.05",
                    groups: [],
                    subgroups: {},
                    description: "Bcells CD19+-DS17186 footprints (fdr0.05)",
                },
            ],
        },
        vision.format
    );
    expect(entry.trackInfo.compactTitle).toBe("CD19+ footprints (0.05)");
    expect(entry.trackInfo.fullTitle).toBe(
        "B cells CD19+ footprints (FDR 0.05)"
    );
});

test("keeps study names in subtitles when MethBase reuses a file", () => {
    const tracks = ["Akalin 2012", "Blattler 2014"].map((study) => ({
        title: "HCT116",
        url: "https://example.org/Human_HCT116.pmd.bb",
        groups: [{ title: study }, { title: "PMD" }],
        subgroups: { view: { label: "partially methylated domain" } },
    }));
    const entries = labelTracks({ url: methBase.url, tracks }, methBase.format);
    expect(entries.map(({ trackInfo }) => trackInfo.compactTitle)).toEqual([
        "PMD, HCT116",
        "PMD, HCT116",
    ]);
    expect(entries.map(({ trackInfo }) => trackInfo.subtitle)).toEqual([
        "Akalin 2012",
        "Blattler 2014",
    ]);
    expect(entries[0].trackInfo.fullTitle).toBe(
        "Partially methylated domain, HCT116"
    );
    expect(entries.every((entry) => entry.shared)).toBe(true);
});

test("uses the refTSS source accession without rewriting catalogue metadata", () => {
    const track = {
        title: "PRJNA597322",
        groups: [],
        subgroups: {},
        description:
            "Source of refTSS4: reprocessed PRJNA548673 ReCappable-seq",
    };
    const [entry] = labelTracks(
        { url: refTss.url, tracks: [track] },
        refTss.format
    );
    expect(entry.trackInfo.compactTitle).toBe("refTSS4 ReCappable-seq");
    expect(entry.trackInfo.fullTitle).toBe(
        "refTSS4 ReCappable-seq (PRJNA548673)"
    );
    expect(entry.trackInfo.accession).toBe("PRJNA548673");
    expect(entry.trackInfo.shortLabel).toBe(track.title);
    expect(track.title).toBe("PRJNA597322");
});

test("Integrative uses the linked signal accession and retains all cCRE inputs", () => {
    // The short label lists several accessions, including a duplicate.
    const inputs = "ENCFF645TWL_ENCFF640PJT_ENCFF744LTW";
    const groups = [{ title: "cCREs grouped by tissue" }, { title: "lung" }];
    const tracks = [
        {
            title: inputs + "_ENCFF744LTW CTCF of A549 signal",
            url: "https://example.org/ENCFF744LTW.bigWig",
            groups,
            subgroups: {
                assay: { label: "CTCF" },
                biosample: { label: "A549" },
            },
        },
        {
            title: inputs + " cCREs active in A549",
            url: "https://example.org/" + inputs + ".7group.bigBed",
            groups,
            subgroups: {
                assay: { label: "cCREs" },
                biosample: { label: "A549" },
            },
        },
        { title: "all cCREs (cell type agnostic)", groups: [], subgroups: {} },
    ];
    const [signal, regions, all] = labelTracks(
        { tracks },
        encodeIntegrative.format
    );
    expect(signal.trackInfo.compactTitle).toBe("CTCF, A549");
    expect(signal.trackInfo).toMatchObject({
        fullTitle: "CTCF signal, A549",
        subtitle: "lung, ENCFF744LTW",
        accession: "ENCFF744LTW",
    });
    expect(regions.trackInfo.accession).toBe(
        "ENCFF645TWL, ENCFF640PJT, ENCFF744LTW"
    );
    expect(all.trackInfo.compactTitle).toBe(tracks[2].title);
});

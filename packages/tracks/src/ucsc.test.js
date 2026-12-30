import { afterEach, expect, test, vi } from "vitest";
import { BigBed } from "@gmod/bbi";
import BED from "@gmod/bed";
import createFunction from "@genome-spy/core/utils/expression.js";
import { bedIntervals, genes, inspectBigBed, signal } from "./index.js";
import { getTrack, loadHub, resolveBigBed } from "./ucsc.js";

const hubUrl = "https://example.org/hub.txt";

// Only the metadata is available. Any unexpected request, including reading
// the track files before selection, fails the test.
/** @param {Record<string, string>} files */
function serve(files) {
    vi.stubGlobal("fetch", async (/** @type {string} */ url) => {
        const path = new URL(url).pathname;
        if (!Object.hasOwn(files, path))
            throw new Error("Unexpected request " + url);
        return new Response(files[path]);
    });
}

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

test("resolves nested trackDb files before inheriting settings across them", async () => {
    serve({
        "/hub.txt": `hub test
shortLabel Test
longLabel Example hub
genomesFile meta/genomes.txt
email test@example.org`,
        "/meta/genomes.txt": `genome hg19
trackDb old.txt

genome hg38
trackDb ../hg38/db.txt`,
        "/hg38/db.txt": `track collection
shortLabel Samples
superTrack on show

track assays
compositeTrack on
parent collection
type bigWig
color 255,0,0
autoScale off
viewLimits -3:5
subGroup1 cell Cell_line K562=K562_cells

include views/dna.txt
include more.txt`,
        "/hg38/views/dna.txt": `track reads
parent assays
view signal
color 0,128,64

include ../files/reads.txt`,
        "/hg38/files/reads.txt": `track k562
shortLabel Signal
parent reads off
view signal
subGroups cell=K562 assay=RNA_seq
altColor 128,0,0
bigDataUrl ../../data/reads.bw`,
        "/hg38/more.txt": `track variants
superTrack collection dense
type vcfTabix
bigDataUrl variants.vcf.gz
bigDataIndex indexes/variants.tbi`,
    });
    const hub = await loadHub(hubUrl, "hg38");
    const [reads, variants] = JSON.parse(JSON.stringify(hub.tracks));
    expect(hub.tracks).toHaveLength(2);
    expect(reads.groups.map((g) => g.id)).toEqual([
        "collection",
        "assays",
        "reads",
    ]);
    expect(reads.subgroups).toEqual({
        cell: { title: "Cell line", value: "K562", label: "K562 cells" },
        assay: { title: "assay", value: "RNA_seq", label: "RNA seq" },
    });
    expect(signal(reads.preset)).toEqual(
        signal({
            trackInfo: { compactTitle: "Signal", subtitle: "" },
            url: "https://example.org/data/reads.bw",
            color: "#008040",
            negativeColor: "#800000",
            domain: [-3, 5],
        })
    );
    expect(variants.reason).toContain("vcfTabix");
    expect(variants.indexUrl).toBe(
        "https://example.org/hg38/indexes/variants.tbi"
    );
    expect(variants.groups[0].title).toBe("Samples");
});

const header = `hub example
shortLabel Example
longLabel Example tracks
email test@example.org
useOneFile on

genome hg38

`;

test("resolves repeated labels and composite-local codes after serialization", async () => {
    serve({
        "/hub.txt":
            header +
            ["Blood", "Liver"]
                .map(
                    (tissue) => `track ${tissue}
compositeTrack on
subGroup1 tissue Tissue t=${tissue}

track ${tissue}Reads
parent ${tissue}
shortLabel Reads
type bigWig
subGroups tissue=t
bigDataUrl ${tissue}.bw`
                )
                .join("\n\n"),
    });
    const hub = JSON.parse(JSON.stringify(await loadHub(hubUrl, "hg38")));
    expect(getTrack(hub, "LiverReads").subgroups.tissue.label).toBe("Liver");
    expect(getTrack(hub, "BloodReads").subgroups.tissue.label).toBe("Blood");
    expect(() => getTrack(hub, "Reads")).toThrow("Reads");
});

test("selects generators by declared schema and keeps unusable siblings in the catalogue", async () => {
    serve({
        "/hub.txt": header + "include tracks.txt",
        // The ENCODE DNA hub includes a bare assembly line before the tracks.
        "/tracks.txt": `GRCh38

track regions
type bigBed
visibility pack
bigDataUrl regions.bb

track calls
type bigNarrowPeak
visibility dense
bigDataUrl peaks.bb

track transcripts
type bigGenePred
bigDataUrl genes.bb

track invalid
type bigWig
bigDataUrl file:///local.bw

track limits
type bigWig
autoScale off
viewLimits 10:20
bigDataUrl limits.bw

track starts
type bigBed 6
colorByStrand 255,0,0 0,0,255
bigDataUrl starts.bb`,
    });
    const { tracks } = await loadHub(hubUrl, "hg38");
    const [regions, calls, transcripts, invalid, limits, starts] = tracks;
    expect(regions.preset).not.toHaveProperty("label");
    expect(calls.preset.kind).toBe("bedIntervals");
    expect(bedIntervals(calls.preset)).toEqual(
        bedIntervals({
            trackInfo: { compactTitle: "calls", subtitle: "" },
            url: "https://example.org/peaks.bb",
            layout: "dense",
            summitOffset: "peak",
        })
    );
    expect(genes(transcripts.preset)).toEqual(
        genes({
            trackInfo: { compactTitle: "transcripts", subtitle: "" },
            url: "https://example.org/genes.bb",
            offsets: "chromStarts",
        })
    );
    const fields = new BED().autoSql.fields;
    const bed12 = { definedFieldCount: 12, fieldCount: 12, fields };
    expect(resolveBigBed(transcripts, bed12).preset.offsets).toBe(
        "blockStarts"
    );
    expect(resolveBigBed(calls, bed12).reason).toContain("peak");
    // A BED12 header alone cannot identify the decoded offset field.
    expect(resolveBigBed(regions, { ...bed12, fields: null }).reason).toContain(
        "blockSizes"
    );
    expect(resolveBigBed(regions, bed12).preset).toMatchObject({
        kind: "bedIntervals",
        blocks: "blockStarts",
        thick: true,
    });
    expect(
        resolveBigBed(transcripts, { ...bed12, fields: null }).reason
    ).toContain("bigGenePred");
    expect(invalid.reason).toContain("HTTP");
    expect(limits.warnings.join(" ")).toContain("viewLimits");
    expect(limits.preset.domain).toBeUndefined();
    expect(starts.preset.color.scale.range.slice(0, 2)).toEqual([
        "#ff0000",
        "#0000ff",
    ]);
});

test("rejects assembly mismatches before following includes and detects cycles", async () => {
    serve({
        "/hub.txt": header + "include a.txt",
        "/a.txt": "include hub.txt",
    });
    await expect(loadHub(hubUrl, "mm10")).rejects.toThrow("mm10");
    await expect(loadHub(hubUrl, "hg38")).rejects.toThrow(
        "Repeated trackDb include"
    );
    serve({
        "/hub.txt":
            header +
            `track loop
parent loop
type bigBed
bigDataUrl loop.bb`,
    });
    await expect(loadHub(hubUrl, "hg38")).rejects.toThrow(
        "Cyclic track parent"
    );
});

test("reconciles inherited display settings with the selected file after serialization", async () => {
    serve({
        "/hub.txt": header + "include tracks.txt",
        "/tracks.txt": `track regions
compositeTrack on
type bigBed 9+
visibility pack
color 1,2,3
colorByStrand 255,0,0 0,0,255
itemRgb on

include children.txt`,
        "/children.txt": `track short
parent regions
itemRgb off
bigDataUrl short.bb

track bare
parent regions
type bigBed
bigDataUrl bare.bb

track bad
type bigBed 6+garbage
bigDataUrl bad.bb`,
    });
    const [short, bare, bad] = JSON.parse(
        JSON.stringify((await loadHub(hubUrl, "hg38")).tracks)
    );
    expect(bad.reason).toContain("Invalid BigBed");
    expect(short.preset.color.scale.range[0]).toBe("#ff0000");
    // A BED3 with six extras has neither a standard label nor a strand.
    const resolved = resolveBigBed(short, {
        definedFieldCount: 3,
        fieldCount: 9,
        fields: null,
    });
    expect(resolved.warnings).toEqual([
        "Declared BED9, found BED3",
        "Ignored colorByStrand",
    ]);
    expect(bedIntervals(resolved.preset)).toEqual(
        bedIntervals({
            trackInfo: { compactTitle: "short", subtitle: "" },
            url: short.url,
            layout: "pack",
            color: "#010203",
        })
    );
    expect(short.preset.label).toBe("name");

    vi.spyOn(BigBed.prototype, "getHeader").mockResolvedValue({
        fileType: "bigbed",
        definedFieldCount: 6,
        fieldCount: 6,
        autoSql: "",
    });
    const schema = await inspectBigBed(bare.url);
    expect(schema.fields).toBeNull();
    const { preset, warnings } = resolveBigBed(bare, schema);
    expect(preset.label).toBe("name");
    expect(preset.color.scale.range).toEqual(["#ff0000", "#0000ff", "#010203"]);
    expect(warnings).toEqual(["No confirmed BED item color in column 9"]);
});

test("resolves inherited label choices against scalar fields after inspection", async () => {
    serve({
        "/hub.txt":
            header +
            `track group
compositeTrack on
type bigGenePred
labelFields missing,blockSizes,name2,name
labelSeparator " ' + ' "

track default
parent group
bigDataUrl genes.bb

track off
parent group
defaultLabelFields none
bigDataUrl genes.bb

track both
parent group
defaultLabelFields name,name2
bigDataUrl genes.bb`,
    });
    const [first, off, both] = JSON.parse(
        JSON.stringify((await loadHub(hubUrl, "hg38")).tracks)
    );
    const fields = new BED({ type: "bigGenePred" }).autoSql.fields;
    const schema = { definedFieldCount: 12, fieldCount: fields.length, fields };
    const resolved = resolveBigBed(first, schema);
    expect(resolved.warnings.join(" ")).toContain("missing");
    expect(resolved.warnings.join(" ")).toContain("blockSizes");
    expect(resolved.preset.label).toBe("name2");
    expect(resolveBigBed(off, schema).preset.label).toBeNull();
    // Treat quotes and operators from trackDb as literal separator text.
    const { label } = resolveBigBed(both, schema).preset;
    const format = createFunction(label.expr);
    expect(format({ name: "tx1", name2: "GENE" })).toBe("GENE ' + ' tx1");
});

test("inspects named columns before enabling narrowPeak summits", async () => {
    serve({
        "/hub.txt":
            header + "track calls\ntype bigNarrowPeak\nbigDataUrl calls.bb",
    });
    const track = getTrack(await loadHub(hubUrl, "hg38"), "calls");
    const headerData = {
        fileType: "bigbed",
        definedFieldCount: 6,
        fieldCount: 10,
        autoSql: `table peaks
"Peaks"
(
string chrom; "Chromosome"
uint chromStart; "Start"
uint chromEnd; "End"
string name; "Name"
uint score; "Score"
char[1] strand; "Strand"
float signalValue; "Signal"
float pValue; "Significance"
float qValue; "FDR"
int peak; "Offset"
)`,
    };
    vi.spyOn(BigBed.prototype, "getHeader").mockResolvedValue(headerData);
    const schema = JSON.parse(JSON.stringify(await inspectBigBed(track.url)));
    expect(resolveBigBed(track, schema).preset.summitOffset).toBe("peak");
    schema.fields[9].name = "other";
    expect(resolveBigBed(track, schema).reason).toContain("peak");
});

test("cancels ignored range responses without consuming a whole file", async () => {
    const cancel = vi.fn();
    vi.stubGlobal(
        "fetch",
        async () => new Response(new ReadableStream({ cancel }))
    );
    await expect(inspectBigBed(hubUrl)).rejects.toThrow("range request");
    expect(cancel).toHaveBeenCalledOnce();
});

test("uses a confirmed ninth column unless the hub selects another color", async () => {
    serve({
        "/hub.txt":
            header +
            `track group
compositeTrack on
type bigBed 9 +
itemRgb On
color 1,2,3

track inherited
parent group
bigDataUrl regions.bb

track disabled
parent group
itemRgb off
bigDataUrl regions.bb

track fixed
type bigBed
color 1,2,3
bigDataUrl regions.bb

track automatic
type bigBed
bigDataUrl regions.bb`,
    });
    const { tracks } = await loadHub(hubUrl, "hg38");
    const fields = new BED().autoSql.fields.slice(0, 9);
    const schema = { definedFieldCount: 9, fieldCount: 9, fields };
    const [inherited, disabled, fixed, automatic] = tracks.map(
        (track) => resolveBigBed(track, schema).preset.color
    );
    expect(inherited.expr).toContain("datum.itemRgb");
    expect(disabled).toBe("#010203");
    expect(fixed).toBe("#010203");
    expect(automatic.expr).toContain("datum.itemRgb");
    // A name alone cannot turn the third extra column of a BED6+ into RGB.
    const extra = resolveBigBed(tracks[0], { ...schema, definedFieldCount: 6 });
    expect(extra.preset.color).toBe("#010203");
    expect(extra.warnings.join(" ")).toContain("column 9");
});

test("distinguishes inherited filter defaults from controls with no restriction", async () => {
    serve({
        "/hub.txt":
            header +
            `track group
compositeTrack on
type bigBed 9 +
visibility full
filterValues.class first,second
filterText.name *
filter.score 0
filterLimits.score 0:1000

track all
parent group
bigDataUrl all.bb

track subset
parent group
filter.score 400
filterValuesDefault.class first
bigDataUrl subset.bb`,
    });
    const {
        tracks: [all, subset],
    } = await loadHub(hubUrl, "hg38");
    expect(all.unfiltered).toBeFalsy();
    expect(all.warnings.join(" ")).toContain("packed lanes");
    expect(subset.unfiltered).toBe(true);
    const resolved = resolveBigBed(subset, {
        definedFieldCount: 9,
        fieldCount: 9,
        fields: new BED().autoSql.fields.slice(0, 9),
    });
    expect(resolved.unfiltered).toBe(true);
    expect(resolved.warnings.join(" ")).toContain("filter.score 400");
    expect(resolved.warnings.join(" ")).toContain(
        "filterValuesDefault.class first"
    );
});

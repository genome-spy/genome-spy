import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "vitest";
import catalogue from "@genome-spy/tracks" with { type: "json" };
import ensembl from "@genome-spy/tracks/annotations/ensembl-genes.json" with { type: "json" };
import { exampleSpec } from "./example.mjs";
import intervalProfiles from "./interval-profiles.json" with { type: "json" };
import { intervalView } from "./intervalView.mjs";
import vcfSources from "./vcf-sources.json" with { type: "json" };

test("Ensembl gene and transcript tooltips work with Core's default handler", () => {
    const labels = [];
    for (const row of ensembl.vconcat) {
        for (const group of row.layer ?? []) {
            for (const view of group.layer ?? []) {
                if (!view.encoding?.tooltip) continue;
                assert.ok(view.encoding.tooltip.length);
                assert.equal(view.mark.tooltip, undefined);
                labels.push(view.name);
            }
        }
    }
    assert.deepEqual(labels, [
        "plant-gene-bodies",
        "plant-gene-labels",
        "plant-transcript-bodies",
        "plant-transcript-labels",
    ]);
});

test("the standalone example resolves its catalogue entry and versioned template", async () => {
    const [bands, genes, ...tracks] = exampleSpec.vconcat;
    assert.equal(tracks.length, catalogue.tracks.length);
    assert.match(bands.data.url, /cytoBand/);
    assert.match(genes.data.url, /refSeqGenes/);
    const names = exampleSpec.genomes.hg38.contigs.map(({ name }) => name);
    assert.equal(names.length, 24);
    for (const layer of [bands, genes]) {
        assert.equal(layer.params[0].name, "annotationChromosomes");
        assert.deepEqual(layer.params[0].value, names);
    }
    for (const track of catalogue.tracks) {
        const view = exampleSpec.vconcat.find(({ name }) => name === track.id);
        assert.ok(view);
        assert.equal(exampleSpec.assembly, track.assembly);
        assert.equal(view.params.trackUrl, track.url);
        const template = JSON.parse(
            await readFile(new URL(view.import.url, import.meta.url))
        );
        assert.equal(template.data.lazy.type, track.format);
        assert.equal(template.data.lazy.url.expr, "trackUrl");
        if (track.format === "vcf") {
            assert.equal(view.params.indexUrl, track.indexUrl);
            assert.equal(template.data.lazy.indexUrl.expr, "indexUrl");
        }
    }
});

test("audited portable intervals use only their matched sources and configured fields", () => {
    const host = "https://hgdownload.soe.ucsc.edu";
    const used = new Set();
    for (const profile of intervalProfiles.profiles) {
        for (const [id, path] of Object.entries(profile.files)) {
            assert.ok(!used.has(id), id);
            used.add(id);

            const view = intervalView(id, host + path);
            assert.ok(view, id);
            assert.equal(
                intervalView(id, host + path + "?different=1"),
                undefined
            );
            assert.equal(
                view.params.find((p) => p.name === "detailWindow").value,
                profile.window
            );
            assert.equal(view.layer[0].layer[0].mark.cornerRadius, 2);
            const visibleFields = view.layer[0].encoding.tooltip.map(
                ({ field }) => field
            );
            assert.deepEqual(visibleFields, [
                ...profile.fields.map(({ field }) => field),
                "intervalLength",
                "chrom",
                "chromStart",
                "chromEnd",
            ]);
        }
    }
});

test("portable tracks draw their primary title in the plot and keep BigWig axes title-free", async () => {
    const templates = new URL("./templates/", import.meta.url);
    for (const name of await readdir(templates)) {
        const view = JSON.parse(await readFile(new URL(name, templates)));
        assert.equal(view.title.style, "overlay-title", name);
        if (view.data.lazy.type === "bigwig") {
            assert.equal(view.encoding.y.axis.title, null, name);
        }
    }
});

test("audited frequency templates can be imported with their exact UCSC source and index", async () => {
    for (const { url, indexUrl, template } of Object.values(vcfSources)) {
        assert.match(
            url,
            /^https:\/\/hgdownload\.soe\.ucsc\.edu\/gbdb\/hg38\/varFreqs\/.+\.vcf\.gz$/
        );
        assert.equal(indexUrl, url + ".tbi");
        const view = JSON.parse(
            await readFile(new URL(template, import.meta.url))
        );
        assert.equal(view.data.lazy.type, "vcf");
        assert.equal(view.data.lazy.url.expr, "trackUrl");
        assert.equal(view.data.lazy.indexUrl.expr, "indexUrl");
    }
});

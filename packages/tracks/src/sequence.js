/** @import { LayerSpec, MultiscaleSpec } from "@genome-spy/core/spec/view.js" */

/**
 * @typedef {object} SequenceOptions
 * @property {string} url Reference sequence file for the host assembly.
 * @property {"indexedFasta" | "twobit"} [format="indexedFasta"] Indexed FASTA (default) or UCSC 2bit.
 * @property {string} [indexUrl] FASTA index. Defaults to the FASTA URL followed by `.fai`.
 * @property {string} [title] Track label styled by `config.style["track-title"]`.
 */

/**
 * Show reference bases, preserving the original case of masked sequence.
 * Omit options to inherit sequence chunks from the parent view.
 * @param {SequenceOptions} [options]
 * @returns {MultiscaleSpec}
 */
export function sequence(options) {
    return referenceTrack(options, "bases", {
        height: 20,
        encoding: { x: { chrom: "chrom", pos: "pos", type: "locus" } },
        layer: [
            {
                mark: { type: "rect", tooltip: null },
                encoding: {
                    color: {
                        // Only the background treats lowercase and uppercase alike.
                        expr: "indexof('ACGT', upper(datum.base)) >= 0 ? upper(datum.base) : 'N'",
                        type: "nominal",
                        scale: {
                            domain: ["A", "C", "G", "T", "N"],
                            range: [
                                "#7BD56C",
                                "#FF9B9B",
                                "#FFC56C",
                                "#86BBF1",
                                "#E0E0E0",
                            ],
                        },
                        legend: null,
                    },
                },
            },
            {
                name: "baseLabels",
                mark: {
                    type: "text",
                    fitToBand: true,
                    flushX: false,
                    tooltip: null,
                },
                encoding: { text: { field: "base" } },
            },
        ],
    });
}

/**
 * Translate both strands with the standard genetic code. Omit options
 * to inherit the same sequence chunks as a sibling sequence track.
 * @param {SequenceOptions} [options]
 * @returns {MultiscaleSpec}
 */
export function translation(options) {
    return referenceTrack(options, "translation", {
        // Six 17 px lanes collapse to a single hint when zoomed out.
        height: { expr: "span(domain('x')) < width ? 102 : 20" },
        transform: [
            // A single fetch may cover the end of one chromosome and the
            // start of another. Never borrow bases across that boundary.
            {
                type: "window",
                groupby: ["chrom"],
                sort: { field: "pos" },
                ops: ["lead", "lead"],
                fields: ["base", "base"],
                params: [1, 2],
                as: ["base1", "base2"],
            },
            { type: "filter", expr: "isValid(datum.base2)" },
            { type: "formula", expr: "datum.pos + 3", as: "end" },
            {
                type: "formula",
                expr: "upper(datum.base + datum.base1 + datum.base2)",
                as: "codon",
            },
            {
                type: "lookup",
                from: { values: geneticCode() },
                key: "codon",
                default: "?",
            },
        ],
        encoding: {
            x: { chrom: "chrom", pos: "pos", type: "locus", band: 0 },
            x2: { chrom: "chrom", pos: "end", band: 0 },
            y: {
                field: "lane",
                type: "ordinal",
                scale: {
                    domain: [
                        "forward 2",
                        "forward 1",
                        "forward 0",
                        "reverse 0",
                        "reverse 1",
                        "reverse 2",
                    ],
                },
                axis: {
                    title: null,
                    ticks: false,
                    domain: false,
                    labelSqueeze: true,
                },
            },
        },
        layer: [strand("forward"), strand("reverse")],
    });
}

/**
 * Place each triplet in the lane of its leftmost genomic base on either
 * strand. The lane stays the same when panning changes the loaded window.
 * @param {"forward" | "reverse"} direction
 * @returns {LayerSpec}
 */
function strand(direction) {
    return {
        name: direction,
        transform: [
            {
                type: "formula",
                expr: `'${direction} ' + (datum.pos % 3)`,
                as: "lane",
            },
        ],
        layer: [
            {
                mark: {
                    type: "arrow",
                    style: "arrow-block-notch",
                    stroke: "#C0C0C0",
                    strokeWidth: {
                        expr: "1 - smoothstep(0.2, 1, span(domain('x')) / width)",
                    },
                    headAngle: 65,
                    tooltip: null,
                },
                encoding: {
                    direction: { value: direction },
                    color: {
                        expr: `indexof('M*?', datum.${direction}) >= 0 ? datum.${direction} : 'other'`,
                        type: "nominal",
                        scale: {
                            domain: ["M", "*", "other", "?"],
                            range: ["#40B050", "#F06060", "#F8F8F8", "#E0E0E0"],
                        },
                        legend: null,
                    },
                },
            },
            {
                name: "aminoAcids",
                mark: {
                    type: "text",
                    paddingX: 1.5,
                    tooltip: null,
                    opacity: {
                        expr: "1 - smoothstep(0.2, 0.4, span(domain('x')) / width)",
                    },
                },
                encoding: { text: { field: direction } },
            },
        ],
    };
}

/**
 * Both formats emit {chrom, start, sequence} chunks. A parent can own the
 * lazy reader so switching either track off leaves its sibling independent.
 * @param {SequenceOptions | undefined} options
 * @param {string} name
 * @param {LayerSpec} detail
 * @returns {MultiscaleSpec}
 */
function referenceTrack(options, name, { height, ...detail }) {
    if (options !== undefined) {
        const { url, format = "indexedFasta", indexUrl } = options;
        if (typeof url !== "string" || !url.trim()) {
            throw new Error("A reference sequence URL is required.");
        }
        if (format !== "indexedFasta" && format !== "twobit") {
            throw new Error("Expected indexedFasta or twobit.");
        }
        if (format === "twobit" && indexUrl !== undefined) {
            throw new Error("Only indexed FASTA accepts an index URL.");
        }
        detail.data = {
            lazy: {
                type: format,
                url,
                ...(indexUrl !== undefined && { indexUrl }),
            },
        };
    }

    return {
        ...(options?.title && {
            title: { text: options.title, style: "track-title" },
        }),
        height,
        // A short spatial fade keeps the detail and hint from overlapping
        // through a long stretch of the zoom range.
        stops: { channel: "x", values: [1], fade: 0.02 },
        multiscale: [
            {
                data: { values: [{}] },
                mark: {
                    type: "text",
                    style: "zoom-hint",
                    text: "Zoom in to see " + name + ".",
                },
            },
            {
                name,
                ...detail,
                transform: [
                    {
                        type: "flattenSequence",
                        field: "sequence",
                        as: ["offset", "base"],
                    },
                    {
                        type: "formula",
                        expr: "datum.start + datum.offset",
                        as: "pos",
                    },
                    ...(detail.transform ?? []),
                ],
            },
        ],
    };
}

/**
 * Build one lookup row per triplet. Its reverse reading is fixed, so the
 * view needs only one window and one lookup for all six frames.
 */
function geneticCode() {
    const codons = {
        F: "TTT TTC",
        L: "TTA TTG CTT CTC CTA CTG",
        I: "ATT ATC ATA",
        M: "ATG",
        V: "GTT GTC GTA GTG",
        S: "TCT TCC TCA TCG AGT AGC",
        P: "CCT CCC CCA CCG",
        T: "ACT ACC ACA ACG",
        A: "GCT GCC GCA GCG",
        Y: "TAT TAC",
        "*": "TAA TAG TGA",
        H: "CAT CAC",
        Q: "CAA CAG",
        N: "AAT AAC",
        K: "AAA AAG",
        D: "GAT GAC",
        E: "GAA GAG",
        C: "TGT TGC",
        W: "TGG",
        R: "CGT CGC CGA CGG AGA AGG",
        G: "GGT GGC GGA GGG",
    };
    /** @type {Map<string, string>} */
    const code = new Map();
    for (const [acid, triplets] of Object.entries(codons)) {
        for (const triplet of triplets.split(" ")) code.set(triplet, acid);
    }
    const complement = new Map([
        ["A", "T"],
        ["C", "G"],
        ["G", "C"],
        ["T", "A"],
    ]);
    return Array.from(code, ([codon, forward]) => {
        const reverse = Array.from(codon, (base) => complement.get(base))
            .reverse()
            .join("");
        return { codon, forward, reverse: code.get(reverse) };
    });
}

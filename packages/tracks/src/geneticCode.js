/**
 * Build one lookup row per triplet. Its reverse reading is fixed, so the
 * view needs only one window and one lookup for all six frames.
 */
export default function geneticCode() {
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

import { embed } from "@genome-spy/core";
import { formatCoordinates } from "@genome-spy/core/coordinates";
import example from "../../../../examples/docs/tracks/compareBed.js";

const api = await embed(document.getElementById("container"), example);
const genome = api.getScaleResolutionByName("genome");

const locus = document.querySelector("output");
function updateLocus() {
    // The locus domain includes the last base. The formatter expects an exclusive end.
    const [start, end] =
        /** @type {import("@genome-spy/core/types/coordinates.js").CoordinateLocus[]} */ (
            genome.getComplexDomain()
        );
    locus.value = formatCoordinates([
        start,
        { chrom: end.chrom, pos: end.pos + 1 },
    ]);
}
genome.addEventListener("domain", updateLocus);
updateLocus();

// Zoom the shared scale without regenerating the three interval tracks.
document.getElementById("summits").onclick = () =>
    genome.zoomTo(example.scales.x.domain);
document.getElementById("blocks").onclick = () =>
    genome.zoomTo([
        { chrom: "chr16", pos: 176500 },
        { chrom: "chr16", pos: 178000 },
    ]);
document.getElementById("overview").onclick = () =>
    genome.zoomTo([
        { chrom: "chr16", pos: 171000 },
        { chrom: "chr16", pos: 183000 },
    ]);

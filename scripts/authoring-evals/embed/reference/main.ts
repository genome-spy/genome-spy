import { embed } from "@genome-spy/core";
import { cohorts } from "./cohorts.js";
import { spec } from "./spec.js";

const plot = document.querySelector<HTMLElement>("#plot")!;
const cohort = document.querySelector<HTMLSelectElement>("#cohort")!;
const selected =
    document.querySelector<HTMLOutputElement>("#selected-variant")!;

const api = await embed(plot, spec);
const track = api.views.get({ scope: [], view: "variants" });
const stopClick = track.marks.subscribe("click", ({ hit }) => {
    selected.value = String(hit.datum.id);
});

cohort.addEventListener("change", () => {
    api.datasets.set("variants", cohort.value === "b" ? cohorts.b : cohorts.a);
    selected.value = "None";
});

window.addEventListener(
    "pagehide",
    () => {
        stopClick();
        api.finalize();
    },
    { once: true }
);

Object.assign(window, { genomeSpy: api });

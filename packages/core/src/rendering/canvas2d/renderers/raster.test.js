import { expect, test } from "vitest";
import createScale from "../../../scale/scale.js";
import { packCssColor } from "../../color.js";
import { makeCellColorMapper } from "./raster.js";

test("maps clamped contacts without changing the shared log scale", () => {
    const scale = createScale({
        type: "log",
        scheme: "juiceboxred",
        domain: [100, 1],
        clamp: true,
    });
    const color = makeCellColorMapper(scale, false);

    expect([null, NaN, 0, 10, 1000].map(color)).toEqual([
        0,
        0,
        packCssColor("red"),
        packCssColor("rgb(255, 128, 128)"),
        packCssColor("white"),
    ]);
    expect(scale(10)).toBe("rgb(255, 128, 128)");
});

test("preserves extrapolation outside an unclamped color domain", () => {
    const scale = createScale({
        type: "linear",
        domain: [0, 1],
        range: ["#444", "#888"],
        clamp: false,
    });
    const color = makeCellColorMapper(scale, false);

    expect([-1, 2].map(color)).toEqual([
        packCssColor("black"),
        packCssColor("#ccc"),
    ]);
});

test("keeps the first pickable alpha byte on a translucent ramp", () => {
    const scale = createScale({
        type: "linear",
        domain: [0, 1],
        range: ["transparent", "rgba(255,0,0,0.1)"],
    });
    const color = makeCellColorMapper(scale, false);

    // Both positions round to the same palette sample.
    expect(color(0.0196) >>> 24).toBe(0);
    expect(color(0.0197) >>> 24).toBe(1);
});

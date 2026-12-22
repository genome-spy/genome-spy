import { expect, test } from "vitest";
import { indexScale } from "../../../scales/index.js";
import {
    buildPackedSeriesLayout,
    describeSeries,
    inferSeriesFormat,
    packSeriesArrays,
} from "./packedSeriesLayout.js";

test("mixed scalar and vector channels share one record while aliases share an offset", () => {
    const x = new Float32Array([0, 1, 2, 3]).subarray(1);
    const channels =
        /** @type {Record<string, import("../../../index.d.ts").ChannelConfigResolved>} */ ({
            x: { data: x, type: "f32", components: 1 },
            x2: { data: x, type: "f32", components: 1 },
            color: {
                data: new Float32Array([0, 0, 0, 1, 1, 0, 0, 1]),
                type: "f32",
                components: 4,
            },
            id: {
                data: new Uint32Array([16777217, 4294967294]),
                type: "u32",
                components: 1,
            },
            signed: {
                data: new Int32Array([-1, -2147483648]),
                type: "i32",
                components: 1,
            },
        });
    const { fields, arrays } = describeSeries(channels);
    const layout = buildPackedSeriesLayout(
        fields,
        inferSeriesFormat(fields, arrays)
    );
    expect(layout.stride).toBe(7);
    expect(() =>
        packSeriesArrays(layout, { ...arrays, x2: x.subarray() }, 2)
    ).toThrow("must share");
    expect(layout.entries.get("x2")).toBe(layout.entries.get("x"));
    const words = packSeriesArrays(layout, arrays, 2);
    const floats = new Float32Array(words.buffer);
    expect(Array.from(floats.slice(0, 5))).toEqual([1, 0, 0, 0, 1]);
    expect(Array.from(floats.slice(7, 12))).toEqual([2, 1, 0, 0, 1]);
    expect([words[5], words[12]]).toEqual([16777217, 4294967294]);
    expect([words[6], words[13]]).toEqual([4294967295, 2147483648]);
});

test("packing preserves exact floating-point bits, including NaN payloads and negative zero", () => {
    const bits = new Uint32Array([0x7fc00001, 0x80000000]);
    const channels =
        /** @type {Record<string, import("../../../index.d.ts").ChannelConfigResolved>} */ ({
            x: {
                data: new Float32Array(bits.buffer),
                type: "f32",
                components: 1,
            },
        });
    const { fields, arrays } = describeSeries(channels);
    const layout = buildPackedSeriesLayout(
        fields,
        inferSeriesFormat(fields, arrays)
    );
    expect(packSeriesArrays(layout, arrays, 2)).toEqual(bits);
});

test("packs mixed-width categorical fields across words and preserves aliases", () => {
    const groups = new Uint8Array([0x11, 0xcc]);
    /** @type {Record<string, import("../../../index.d.ts").ChannelConfigResolved>} */
    const channels = {
        group: { data: groups, type: "u32" },
        alias: { data: groups, type: "u32" },
        subclass: { data: new Uint16Array([0x1234, 0x5678]), type: "u32" },
        cohort: { data: new Uint8Array([0x22, 0xbb]), type: "u32" },
        region: { data: new Uint8Array([0x33, 0xdd]), type: "u32" },
    };
    const { fields, arrays } = describeSeries(channels);
    const layout = buildPackedSeriesLayout(
        fields,
        inferSeriesFormat(fields, arrays)
    );

    expect(layout.entries.get("alias")).toBe(layout.entries.get("group"));
    expect(packSeriesArrays(layout, arrays, 2)).toEqual(
        new Uint32Array([0x22111234, 0x33, 0xbbcc5678, 0xdd])
    );
    expect(() =>
        packSeriesArrays(
            layout,
            { ...arrays, group: new Uint16Array([256, 1]) },
            2
        )
    ).toThrow("expects a Uint8Array");
});

test("keeps words shared with geometry together when paint is split out", () => {
    const x = new Uint32Array([10, 20]);
    /** @type {Record<string, import("../../../index.d.ts").ChannelConfigResolved>} */
    const channels = {
        x: { data: x, type: "u32" },
        opacity: { data: x, type: "u32" },
        uniqueId: { data: new Uint32Array([7, 9]), type: "u32" },
        shape: { data: new Uint8Array([0x12, 0x34]), type: "u32" },
        colorIndex: { data: new Uint16Array([0x4567, 0x89ab]), type: "u32" },
    };
    const { fields, arrays } = describeSeries(
        channels,
        new Set(["opacity", "uniqueId", "colorIndex"])
    );
    const layout = buildPackedSeriesLayout(
        fields,
        inferSeriesFormat(fields, arrays)
    );

    expect(layout.entries.get("opacity")).toBe(layout.entries.get("x"));
    // Shape and colorIndex share a word. The paint region starts after both
    // geometry records and contains just the IDs.
    expect(packSeriesArrays(layout, arrays, 2)).toEqual(
        new Uint32Array([10, 0x124567, 20, 0x3489ab, 7, 9])
    );
});

test("converts only the live prefix of an index column", () => {
    const { fields, arrays } = describeSeries({
        x: {
            type: "u32",
            inputComponents: 2,
            scale: indexScale(),
            data: new Float64Array([2 ** 33 + 2, NaN]),
        },
    });
    const layout = buildPackedSeriesLayout(
        fields,
        inferSeriesFormat(fields, arrays)
    );
    expect(packSeriesArrays(layout, arrays, 1)).toEqual(
        new Uint32Array([2 ** 21, 2])
    );
});

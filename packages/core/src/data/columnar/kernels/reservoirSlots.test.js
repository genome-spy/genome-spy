import { extent } from "d3-array";
import { expect, onTestFinished, test, vi } from "vitest";
import { sampleIterable } from "./reservoirSlots.js";

test("samples an iterable with a roughly uniform distribution", () => {
    // Fix the random sequence so normal sampling variation cannot fail CI.
    let seed = 123456789;
    const random = vi.spyOn(Math, "random").mockImplementation(() => {
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        return (seed >>> 0) / 2 ** 32;
    });
    onTestFinished(() => random.mockRestore());

    const size = 10;
    const n = 20;
    const rounds = 10000;

    const values = Array.from({ length: n }, (_, i) => i);
    const frequencies = new Uint32Array(n);

    for (let i = 0; i < rounds; i++) {
        for (const value of sampleIterable(size, values, (value) => value)) {
            frequencies[value]++;
        }
    }

    const [min, max] = extent(frequencies);
    expect(min).toBeGreaterThan(4800);
    expect(max).toBeLessThan(5200);
});

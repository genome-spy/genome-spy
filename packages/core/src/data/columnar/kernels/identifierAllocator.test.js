import { expect, test } from "vitest";
import IdentifierAllocator, { BLOCK_SIZE } from "./identifierAllocator.js";

test("reserves disjoint ID blocks and reuses them after reset", () => {
    const first = new IdentifierAllocator();
    const second = new IdentifierAllocator();

    // Interleave allocations so the first allocator must skip an occupied block.
    const start = first.next();
    const other = second.next();
    const ids = [
        start,
        ...Array.from({ length: BLOCK_SIZE }, () => first.next()),
    ];

    expect(start).toBeGreaterThan(0);
    expect(ids[BLOCK_SIZE - 1]).toBe(start + BLOCK_SIZE - 1);
    expect(ids[BLOCK_SIZE]).toBeGreaterThan(other + BLOCK_SIZE - 1);
    expect(new Set([other, ...ids]).size).toBe(BLOCK_SIZE + 2);

    first.reset();
    expect(Array.from({ length: ids.length }, () => first.next())).toEqual(ids);
});

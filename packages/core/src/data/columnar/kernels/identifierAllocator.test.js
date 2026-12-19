import { expect, test } from "vitest";
import IdentifierAllocator, {
    BLOCK_SIZE,
    reserveIdentifierBlocks,
} from "./identifierAllocator.js";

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

test("cloned worker reservations stay disjoint from local and other worker IDs", () => {
    const local = new IdentifierAllocator();
    const first = new IdentifierAllocator(
        structuredClone(reserveIdentifierBlocks(1))
    );
    const second = new IdentifierAllocator(
        structuredClone(reserveIdentifierBlocks(1))
    );
    const start = first.next();
    expect(second.next()).toBeGreaterThanOrEqual(start + BLOCK_SIZE);
    expect(local.next()).toBeGreaterThanOrEqual(start + 2 * BLOCK_SIZE);
    for (let i = 1; i < BLOCK_SIZE; i++) first.next();
    expect(() => first.next()).toThrow(/reserved picking IDs/);
    first.reset();
    expect(first.next()).toBe(start);
});

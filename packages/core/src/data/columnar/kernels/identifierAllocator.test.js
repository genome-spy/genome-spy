import { expect, test } from "vitest";
import IdentifierAllocator, {
    BLOCK_SIZE,
    IdentifierPool,
} from "./identifierAllocator.js";

test("reserves disjoint ID blocks and reuses them after reset", () => {
    const pool = new IdentifierPool();
    const first = new IdentifierAllocator(pool);
    const second = new IdentifierAllocator(pool);

    // Interleave allocations so the first allocator must skip an occupied block.
    const start = first.next();
    const other = second.next();
    const ids = [
        start,
        ...Array.from({ length: BLOCK_SIZE }, () => first.next()),
    ];

    expect(start).toBeGreaterThan(0);
    expect(new Set([other, ...ids]).size).toBe(BLOCK_SIZE + 2);

    // A smaller replay must not surrender the tail to another producer.
    first.reset();
    first.next();
    const more = Array.from({ length: BLOCK_SIZE }, () => second.next());
    first.reset();
    const replay = Array.from({ length: ids.length }, () => first.next());
    expect(new Set(replay)).toEqual(new Set(ids));
    expect(new Set([...replay, other, ...more]).size).toBe(2 * BLOCK_SIZE + 2);
});

test("exhaustion cannot wrap IDs or affect another visualization", () => {
    const pool = new IdentifierPool();
    // Skip to the last complete block without generating billions of IDs.
    const last = Math.floor(0xffff_ffff / BLOCK_SIZE) - 1;
    for (let block = 1; block < last; block++) pool.reserveBlock();

    const allocator = new IdentifierAllocator(pool);
    const ids = Array.from({ length: BLOCK_SIZE }, () => allocator.next());
    expect(Math.max(...ids)).toBeLessThan(0xffff_ffff);
    expect(() => allocator.next()).toThrow(/exhausted/);
    expect(() => allocator.next()).toThrow(/exhausted/);

    allocator.reset();
    expect(ids).toContain(allocator.next());
    expect(
        new IdentifierAllocator(new IdentifierPool()).next()
    ).toBeGreaterThan(0);
});

import { expect, test } from "vitest";
import { BLOCK_SIZE } from "../kernels/identifierAllocator.js";
import { createIdentifier } from "./identifier.js";

test("reserve only for logical rows that need new IDs, including repeats", () => {
    const inherited = {
        length: BLOCK_SIZE,
        columns: { __uniqueId: new Uint32Array(BLOCK_SIZE).fill(42) },
    };
    const repeated = {
        length: 3 * BLOCK_SIZE,
        selection: Uint32Array.of(7, 7, 2),
        columns: {},
    };
    /** @type {import("../block.js").Table} */
    const input = [{ key: null, blocks: [inherited, repeated] }];
    const operator = createIdentifier(undefined, true);
    expect(operator.missingBlocks(input)).toBe(1);

    operator.grant(3, 1);
    const [original, assigned] = operator.run(input)[0].blocks;
    expect(original).toBe(inherited);
    expect(new Set(Array.from(assigned.columns.__uniqueId)).size).toBe(3);
    expect(operator.missingBlocks(input)).toBe(0);
    expect(operator.run(input)[0].blocks[1].columns.__uniqueId).toEqual(
        assigned.columns.__uniqueId
    );
});

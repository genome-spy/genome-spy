export const UNIQUE_ID_KEY = "__uniqueId";
export const BLOCK_SIZE = 10000;

/** One pool per visualization. Zero is a miss and 0xffffffff is a hash sentinel. */
export class IdentifierPool {
    #nextBlock = 1;

    /**
     * Return the first block, or leave the pool intact on exhaustion.
     * @param {number} count
     */
    reserveBlocks(count) {
        if (!Number.isSafeInteger(count) || count < 1)
            throw new RangeError("Invalid record ID block count.");

        // Only hand out complete blocks that fit below the sentinel.
        const first = this.#nextBlock;
        if ((first + count) * BLOCK_SIZE > 0xffff_ffff) return;
        this.#nextBlock += count;
        return first;
    }
}

/**
 * Reserves disjoint blocks of picking IDs and reuses them in encounter order on
 * reset. An allocator belongs to one identifier operation.
 */
export default class IdentifierAllocator {
    /** @type {IdentifierPool | undefined} */
    #pool;

    /** @type {number[]} */
    #blocks = [];

    /** @type {import("../operator.js").SharedIds | undefined} */
    #generation;

    #usedBlocks = 0;
    #id = 0;

    // Only authored identifiers can be shared across collectors. Retain the
    // reserved block numbers, never the source table or its views.
    share() {
        if (this.#generation) this.#generation.expired = true;
        return (this.#generation = {
            expired: false,
            blocks: new Set(this.#blocks),
        });
    }

    /** @param {IdentifierPool | undefined} pool Undefined for externally granted ranges. */
    constructor(pool) {
        this.#pool = pool;
    }

    /** @param {number} rows */
    missingBlocks(rows) {
        return Math.max(0, Math.ceil(rows / BLOCK_SIZE) - this.#blocks.length);
    }

    /** @param {number} first @param {number} count */
    grant(first, count) {
        for (let i = 0; i < count; i++) this.#blocks.push(first + i);
    }

    reset() {
        this.#usedBlocks = 0;
        this.#id = 0;
    }

    next() {
        if (this.#id % BLOCK_SIZE === 0) {
            if (this.#usedBlocks === this.#blocks.length) {
                if (!this.#pool) throw Error("Missing record ID grant.");
                const block = this.#pool.reserveBlocks(1);
                if (block === undefined)
                    throw new RangeError("Record identifier space exhausted.");
                this.#blocks.push(block);
            }
            this.#id = this.#blocks[this.#usedBlocks++] * BLOCK_SIZE;
        }
        return this.#id++;
    }
}

export const UNIQUE_ID_KEY = "__uniqueId";
export const BLOCK_SIZE = 10000;

/** One pool per visualization. Zero is a miss and 0xffffffff is a hash sentinel. */
export class IdentifierPool {
    #nextBlock = 1;

    reserveBlock() {
        // Only hand out complete blocks that fit below the sentinel.
        if ((this.#nextBlock + 1) * BLOCK_SIZE > 0xffff_ffff) {
            throw new RangeError("Record identifier space exhausted.");
        }
        return this.#nextBlock++;
    }
}

/**
 * Reserves disjoint blocks of picking IDs and reuses them in encounter order on
 * reset. An allocator belongs to one identifier operation.
 */
export default class IdentifierAllocator {
    /** @type {IdentifierPool} */
    #pool;

    /** @type {number[]} */
    #blocks = [];

    #usedBlocks = 0;
    #id = 0;

    /** @param {IdentifierPool} pool */
    constructor(pool) {
        this.#pool = pool;
    }

    reset() {
        this.#usedBlocks = 0;
        this.#id = 0;
    }

    next() {
        if (this.#id % BLOCK_SIZE === 0) {
            if (this.#usedBlocks === this.#blocks.length) {
                this.#blocks.push(this.#pool.reserveBlock());
            }
            this.#id = this.#blocks[this.#usedBlocks++] * BLOCK_SIZE;
        }
        return this.#id++;
    }
}

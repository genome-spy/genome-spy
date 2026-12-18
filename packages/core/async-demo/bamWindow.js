/** @typedef {{start:number,end:number,size:number}} Region */
/** @typedef {{region:Region, minMapq:number}} Request */

/** Match the lazy source grid. A viewport straddling a boundary requires
 * both tiles. Prefer already displayed coverage when reversing direction.
 * @param {number[]} domain
 * @param {number} size
 * @param {number[]} limits
 * @param {(Region | undefined)[]} candidates
 * @returns {Region | undefined}
 */
export function chooseRegion([left, right], size, limits, candidates) {
    if (right - left > size) return;
    const start = Math.max(left, limits[0]);
    const end = Math.min(right, limits[1]);
    if (start >= end) return;
    return (
        candidates.find(
            (r) => r && r.size === size && r.start <= start && r.end >= end
        ) ?? {
            start: Math.max(limits[0], Math.floor(start / size) * size),
            end: Math.min(limits[1], Math.ceil(end / size) * size),
            size,
        }
    );
}

/** @param {Region} a @param {Region} b */
export function sameRegion(a, b) {
    return a.start === b.start && a.end === b.end && a.size === b.size;
}

/** One active job, one replaceable demand. The displayed region and the
 * worker's last computed region can differ after a reversal.
 * @template T
 * @param {{
 * run:(request:Request)=>Promise<T>,
 * install:(request:Request,result:T)=>Promise<void>,
 * clear:()=>void,
 * status:(busy:boolean)=>void,
 * fail:(error:unknown)=>void,
 * signal:AbortSignal
 * }} options
 */
export function createScheduler({ run, install, clear, status, fail, signal }) {
    /** @type {Request} */
    let active;
    /** @type {Request} */
    let shown;
    /** @type {Request} */
    let wanted;

    let empty = false;

    /** @param {Request} request */
    function matches(request) {
        return (
            request &&
            wanted &&
            sameRegion(request.region, wanted.region) &&
            request.minMapq === wanted.minMapq
        );
    }

    function pump() {
        if (signal.aborted || !wanted) return;
        const current = matches(shown);
        status(!current);
        if (!current && !active) void execute(wanted);
    }

    /** @param {Request} request */
    async function execute(request) {
        active = request;
        try {
            const result = await run(request);
            if (
                !signal.aborted &&
                wanted &&
                !matches(shown) &&
                sameRegion(request.region, wanted.region)
            ) {
                shown = request;
                await install(request, result);
            }
        } catch (error) {
            if (!signal.aborted && (request === shown || matches(request))) {
                fail(error);
                return;
            }
        }
        active = undefined;
        pump();
    }

    /** @param {number[]} domain @param {number} size @param {number[]} limits @param {number} minMapq */
    return (domain, size, limits, minMapq) => {
        if (signal.aborted) return;
        const region = chooseRegion(domain, size, limits, [
            shown?.region,
            active?.region,
            wanted?.region,
        ]);
        if (!region) {
            shown = wanted = undefined;
            if (!empty) {
                empty = true;
                clear();
            }
            return;
        }
        empty = false;
        wanted = { region, minMapq };
        pump();
    };
}

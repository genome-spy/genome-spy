import assert from "node:assert/strict";
import console from "node:console";
import { performance } from "node:perf_hooks";
import process from "node:process";
import { getHeapStatistics } from "node:v8";
import { createHeadlessEngine } from "../../packages/core/src/genomeSpy/headlessBootstrap.js";
import UnitView from "../../packages/core/src/view/unitView.js";
import { packRows } from "../../packages/core/src/data/columnar/index.js";

/** @param {number[]} values */
function median(values) {
    return values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
}

/** @param {number} layers @param {number} blocks @param {boolean} shared */
async function measure(layers, blocks, shared) {
    const data = (/** @type {number} */ x) => ({ values: [{ x }] });
    const { view } = await createHeadlessEngine({
        ...(shared && { data: data(0) }),
        layer: Array.from({ length: layers }, (_, i) => ({
            name: "track" + i,
            mark: { type: "point", tooltip: null },
            ...(!shared && { data: data(i) }),
        })),
    });
    const units = view.getDescendants().filter((v) => v instanceof UnitView);
    const readouts = units.map((v) => v.getDataReadout());
    const sources = shared
        ? [view.getDataSource()]
        : units.map((v) => v.getDataSource());
    assert.equal(new Set(sources).size, shared ? 1 : layers);
    assert.equal(new Set(readouts).size, layers);
    const size = 32;
    const files = Array.from({ length: blocks }, (_, b) => ({
        file: { type: "file", url: "file" + b },
        block: packRows(
            Array.from({ length: size }, (_, i) => ({ x: b * size + i }))
        ),
    }));
    const runtime = view.paramRuntime;
    const publish = () => {
        for (const source of sources) source.complete();
    };
    let revision = readouts[0].dataRevision;
    let elapsed = 0;
    /** @type {number[]} */
    const deltas = [];

    /** @param {boolean} [sample] */
    function update(sample = false) {
        for (const source of sources)
            for (const { file, block } of files)
                source.publishBlock(file, block);
        const start = sample ? getHeapStatistics().used_heap_size : 0;
        const t = performance.now();
        runtime.runInTransaction(publish);
        runtime.flushNow();
        elapsed += performance.now() - t;
        if (sample) deltas.push(getHeapStatistics().used_heap_size - start);
        assert.equal(readouts[0].dataRevision, ++revision);
    }

    function verify() {
        for (const readout of readouts) {
            const snap = readout.snapshot;
            assert.equal(snap.revision, revision);
            assert.equal(snap.rowCount, size * blocks);
            assert.equal(snap.readRow(snap.rowCount - 1).x, size * blocks - 1);
            assert.equal(snap.facets[0].blocks.at(-1).file, files.at(-1).file);
            if (shared) assert.equal(snap.facets, readouts[0].snapshot.facets);
        }
    }

    const count = Math.max(
        15,
        Math.min(2000, Math.ceil(5000 / (layers + blocks / 2)))
    );
    for (let i = 0; i < Math.max(30, count); i++) update();
    verify();
    const times = [],
        allocations = [];
    for (let sample = 0; sample < 9; sample++) {
        globalThis.gc();
        deltas.length = 0;
        for (let i = 0; i < 3; i++) update(true);
        elapsed = 0;
        for (let i = 0; i < count; i++) update();
        times.push((elapsed * 1000) / count);
        allocations.push(median(deltas) - overhead);
    }
    verify();
    console.log(
        shared ? "shared" : "independent",
        layers,
        blocks,
        count,
        median(times).toFixed(2),
        median(allocations).toFixed(0),
        times[2].toFixed(2),
        times[6].toFixed(2)
    );
    view.disposeSubtree();
}
const overhead = median(
    Array.from({ length: 31 }, () => {
        const before = getHeapStatistics().used_heap_size;
        return getHeapStatistics().used_heap_size - before;
    })
);
console.log(
    process.version,
    process.platform,
    process.arch,
    "probe bytes",
    overhead
);
console.log("source layers blocks repeats median-us bytes p25-us p75-us");
for (const layers of [1, 32, 128, 512]) await measure(layers, 1, false);
for (const blocks of [4, 256, 1024])
    for (const layers of [1, 16]) await measure(layers, blocks, true);

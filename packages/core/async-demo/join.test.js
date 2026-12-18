import { expect, onTestFinished, test, vi } from "vitest";
import {
    createHeadlessEngine,
    createHeadlessViewContext,
} from "../src/genomeSpy/headlessBootstrap.js";
import { intervalSelection } from "../src/selection/index.js";
import { createViewMutationApi } from "../src/view/viewMutationApi.js";
import { delayCount, joinSpec, label } from "./join.js";

test("a delayed named table advances during brushing while its lookup waits for the current selection", async () => {
    const context = createHeadlessViewContext();
    const errors = vi.fn();
    /** @type {PromiseWithResolvers<void>[]} */
    const jobs = [];
    const { view } = await createHeadlessEngine(joinSpec(), {
        context,
        onDataFlowBuilt() {
            delayCount(
                context.columnarBinding,
                () => {
                    const job = Promise.withResolvers();
                    jobs.push(job);
                    return job.promise;
                },
                errors
            );
        },
    });
    onTestFinished(() => view.disposeSubtree());
    const api = createViewMutationApi({ viewRoot: view });
    /** @param {string} name */
    const readout = (name) =>
        context.columnarBinding.readout(
            view.getDescendants().find((v) => v.name === name)
        );
    const fast = readout("fast");
    const slow = readout("slow");
    const comparison = readout("comparison");
    /** @param {[number, number]} x */
    function brush(x) {
        view.paramRuntime.setValue("brush", intervalSelection({ x, y: null }));
        view.paramRuntime.flushNow();
    }
    expect(fast.snapshot.readRow(0).count).toBe(50);
    expect(comparison.completed).toBe(false);
    brush([1, 10.5]);
    expect(fast.snapshot.readRow(0).count).toBe(10);
    jobs[0].resolve();
    await jobs[0].promise;
    expect(slow.snapshot.readRow(0).count).toBe(50);
    expect(comparison.completed).toBe(false);

    const extra = await api.insert(api.root(), label);
    expect(readout("extra").snapshot.readRow(0).text).toBe(
        "Twice the published count = 100"
    );
    // A cached publication with the same count is still for a different brush.
    brush([100, 149.5]);
    expect(comparison.completed).toBe(false);
    await api.remove(extra);
    brush([201, 202]);
    expect(fast.snapshot.readRow(0).count).toBe(0);
    jobs[1].resolve();
    await jobs[1].promise;
    expect(slow.snapshot.readRow(0).count).toBe(10);
    expect(comparison.completed).toBe(false);
    expect(jobs).toHaveLength(3);
    jobs[2].resolve();
    await jobs[2].promise;
    expect(comparison.snapshot.readRow(0)).toMatchObject({
        count: 0,
        other: 0,
    });

    brush([12, 21.5]);
    expect(comparison.completed).toBe(false);
    expect(errors).not.toHaveBeenCalled();
    const failure = new Error("Async count failed");
    jobs[3].reject(failure);
    await expect(jobs[3].promise).rejects.toBe(failure);
    expect(comparison.failure.error).toBe(failure);
    expect(fast.snapshot.readRow(0).count).toBe(10);

    brush([1, 10.5]);
    jobs[4].resolve();
    await jobs[4].promise;
    expect(comparison.snapshot.readRow(0)).toMatchObject({
        count: 10,
        other: 10,
    });
    expect(errors).toHaveBeenCalledWith(failure);
});

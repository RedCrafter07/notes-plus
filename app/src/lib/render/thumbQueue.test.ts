import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createThumbQueue, depsKey, whenIdle } from "./thumbQueue.ts";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** A queue whose "idle" callbacks run on the next timer tick. */
const queue = () => createThumbQueue({ idle: (run) => setTimeout(run, 0) });

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => (resolve = res));
  return { promise, resolve };
}

/** Advances fake time and lets the resulting promise callbacks run. */
const tick = () => vi.advanceTimersByTimeAsync(10);

describe("thumbQueue", () => {
  it("never runs more than two jobs at once", async () => {
    const q = queue();
    const jobs = [0, 1, 2, 3, 4].map(() => deferred<number>());
    const owners = jobs.map(() => ({}));
    const started: number[] = [];
    let active = 0;
    let maxActive = 0;

    jobs.forEach((job, i) =>
      q.request(owners[i], "k", async () => {
        started.push(i);
        active++;
        maxActive = Math.max(maxActive, active);
        const value = await job.promise;
        active--;
        return value;
      }),
    );

    await tick();
    expect(started).toEqual([0, 1]);

    jobs[0].resolve(0);
    await tick();
    expect(started).toEqual([0, 1, 2]);

    jobs[1].resolve(1);
    jobs[2].resolve(2);
    await tick();
    expect(started).toEqual([0, 1, 2, 3, 4]);

    jobs.slice(3).forEach((job, i) => job.resolve(i + 3));
    await tick();
    expect(maxActive).toBe(2);
  });

  it("drops a queued job whose only request is cancelled, and never runs it", async () => {
    const q = queue();
    // Two running jobs fill the slots, so "b" waits in the queue.
    const a = deferred<string>();
    const d = deferred<string>();
    const b = deferred<string>();
    const c = deferred<string>();
    const runB = vi.fn(() => b.promise);

    q.request({}, "a", () => a.promise);
    q.request({}, "d", () => d.promise);
    const requestB = q.request({}, "b", runB);
    q.request({}, "c", () => c.promise);
    await tick();
    expect(runB).not.toHaveBeenCalled();

    requestB.cancel();
    expect(await requestB.promise).toBeUndefined();

    a.resolve("A");
    d.resolve("D");
    c.resolve("C");
    await tick();
    expect(runB).not.toHaveBeenCalled();
  });

  it("lets a running job finish after its request is cancelled, and fills its cache", async () => {
    const q = queue();
    const cache = new Map<string, string>();
    const gate = deferred<void>();
    const request = q.request({}, "k", async () => {
      await gate.promise;
      cache.set("k", "rendered");
      return "rendered";
    });
    await tick();

    request.cancel();
    gate.resolve();

    expect(await request.promise).toBe("rendered");
    expect(cache.get("k")).toBe("rendered");
  });

  it("shares one job between requests for the same owner and key", async () => {
    const q = queue();
    const owner = {};
    const run = vi.fn(async () => "page");

    const first = q.request(owner, "deps", run);
    const second = q.request(owner, "deps", run);
    await tick();

    expect(second.promise).toBe(first.promise);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("keeps a shared job while one of its requests is still wanted", async () => {
    const q = queue();
    const owner = {};
    const gate = deferred<void>();
    const run = vi.fn(async () => {
      await gate.promise;
      return "page";
    });

    const first = q.request(owner, "deps", run);
    const second = q.request(owner, "deps", run);
    await tick();

    first.cancel();
    gate.resolve();
    expect(await second.promise).toBe("page");
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("does not share a job across owners or keys", async () => {
    const q = queue();
    const run = vi.fn(async () => "x");

    q.request({}, "deps", run);
    q.request({}, "deps", run);
    q.request({}, "other", run);
    await tick();

    expect(run).toHaveBeenCalledTimes(3);
  });
});

describe("depsKey", () => {
  it("is the same for the same values, and differs when an object is a new one", () => {
    const blocks = [1, 2];
    expect(depsKey([240, blocks, "x"])).toBe(depsKey([240, blocks, "x"]));
    expect(depsKey([240, blocks])).not.toBe(depsKey([240, [1, 2]]));
  });

  it("tells primitives apart by type and separators", () => {
    expect(depsKey([1])).not.toBe(depsKey(["1"]));
    expect(depsKey(["a|b"])).not.toBe(depsKey(["a", "b"]));
    expect(depsKey([undefined])).not.toBe(depsKey([null]));
  });
});

describe("whenIdle", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("waits for requestIdleCallback where the browser has it", () => {
    const idle = vi.fn();
    const frame = vi.fn();
    vi.stubGlobal("requestIdleCallback", idle);
    vi.stubGlobal("requestAnimationFrame", frame);
    const run = vi.fn();
    whenIdle(run);
    expect(idle).toHaveBeenCalledWith(expect.any(Function), { timeout: 200 });
    expect(frame).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
    idle.mock.calls[0][0]();
    expect(run).toHaveBeenCalledOnce();
  });

  it("without requestIdleCallback, waits a frame, then a timer tick, so a frame is painted between jobs", async () => {
    const frames: (() => void)[] = [];
    vi.stubGlobal("requestIdleCallback", undefined);
    vi.stubGlobal("requestAnimationFrame", (cb: () => void) => frames.push(cb));
    const run = vi.fn();
    whenIdle(run);
    expect(frames).toHaveLength(1);
    expect(run).not.toHaveBeenCalled();
    frames[0]();
    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledOnce();
  });

  it("falls back to a plain timer where there is no animation frame either", async () => {
    vi.stubGlobal("requestIdleCallback", undefined);
    vi.stubGlobal("requestAnimationFrame", undefined);
    const run = vi.fn();
    whenIdle(run);
    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledOnce();
  });
});

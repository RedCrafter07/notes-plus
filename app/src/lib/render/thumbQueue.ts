/*
 * Thumbnail renders, a few at a time and only while the browser is idle.
 * Without this, opening the overview or the side panel rendered every page
 * on the main thread at once, and each render decoded its images at full
 * size. A job that nothing wants any more (the thumbnail scrolled out of
 * view) is dropped before it starts; a job that already runs finishes, and
 * its owner still fills its cache.
 *
 * No DOM here: the idle scheduler is injected, so tests use fake timers.
 */

export type Idle = (run: () => void) => void;

/**
 * Runs `run` when the browser is idle. Without `requestIdleCallback` (WebKitGTK)
 * it waits for a frame first, so the browser paints between two jobs instead
 * of running them back to back.
 */
export const whenIdle: Idle = (run) => {
  if (typeof requestIdleCallback === "function") requestIdleCallback(() => run(), { timeout: 200 });
  else if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => setTimeout(run, 0));
  else setTimeout(run, 0);
};

export interface ThumbRequest<T> {
  /** Resolves with the job's value, or `undefined` if every request was cancelled before it started. */
  promise: Promise<T | undefined>;
  /** Withdraws this request. A queued job with no requests left is dropped. */
  cancel(): void;
}

export interface ThumbQueue {
  /**
   * Queues `run` for `owner` and `key`. Requests with the same owner and key
   * while the job is still pending share it, so the same page is rendered
   * once however many thumbnails show it.
   */
  request<T>(owner: object, key: string, run: () => Promise<T>): ThumbRequest<T>;
}

interface Job {
  owner: object;
  key: string;
  run: () => Promise<unknown>;
  requests: number;
  state: "waiting" | "running" | "done";
  promise: Promise<unknown>;
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
}

export function createThumbQueue({
  concurrency = 2,
  idle = whenIdle,
}: { concurrency?: number; idle?: Idle } = {}): ThumbQueue {
  const byOwner = new WeakMap<object, Map<string, Job>>();
  const waiting: Job[] = [];
  let running = 0;
  /** Starts scheduled with `idle` that have not fired yet. */
  let starting = 0;

  function pump() {
    while (running + starting < concurrency && waiting.length > starting) {
      starting++;
      idle(startNext);
    }
  }

  function startNext() {
    starting--;
    if (running >= concurrency) return;
    const job = waiting.shift();
    if (!job) return;
    running++;
    job.state = "running";
    let result: Promise<unknown>;
    try {
      result = job.run();
    } catch (e) {
      result = Promise.reject(e);
    }
    result.then(
      (value) => {
        finish(job);
        job.resolve(value);
      },
      (reason) => {
        finish(job);
        job.reject(reason);
      },
    );
  }

  function finish(job: Job) {
    job.state = "done";
    running--;
    forget(job);
    pump();
  }

  function forget(job: Job) {
    const jobs = byOwner.get(job.owner);
    if (jobs?.get(job.key) === job) jobs.delete(job.key);
  }

  function cancel(job: Job) {
    job.requests--;
    if (job.requests > 0 || job.state !== "waiting") return;
    const at = waiting.indexOf(job);
    if (at >= 0) waiting.splice(at, 1);
    job.state = "done";
    forget(job);
    job.resolve(undefined);
    pump();
  }

  return {
    request<T>(owner: object, key: string, run: () => Promise<T>): ThumbRequest<T> {
      let jobs = byOwner.get(owner);
      if (!jobs) {
        jobs = new Map();
        byOwner.set(owner, jobs);
      }
      let job = jobs.get(key);
      if (job) {
        job.requests++;
      } else {
        let resolve!: (value: unknown) => void;
        let reject!: (reason: unknown) => void;
        const promise = new Promise<unknown>((res, rej) => {
          resolve = res;
          reject = rej;
        });
        job = { owner, key, run, requests: 1, state: "waiting", promise, resolve, reject };
        jobs.set(key, job);
        waiting.push(job);
        pump();
      }
      const shared = job;
      let withdrawn = false;
      return {
        promise: shared.promise as Promise<T | undefined>,
        cancel: () => {
          if (withdrawn) return;
          withdrawn = true;
          cancel(shared);
        },
      };
    },
  };
}

const tokens = new WeakMap<object, number>();
let lastToken = 0;

/**
 * A string that tells apart a list of render dependencies: primitives by
 * value, objects by identity (blocks arrays are replaced, never edited).
 * Two requests for the same page share a job only when this matches.
 */
export function depsKey(values: readonly unknown[]): string {
  return values
    .map((v) => {
      if (v !== null && (typeof v === "object" || typeof v === "function")) {
        let token = tokens.get(v);
        if (token === undefined) {
          token = ++lastToken;
          tokens.set(v, token);
        }
        return `#${token}`;
      }
      return `${typeof v}:${JSON.stringify(String(v))}`;
    })
    .join("|");
}

/** The queue the page thumbnails share, so the panel, overview and rail draw each page once. */
export const thumbQueue: ThumbQueue = createThumbQueue();

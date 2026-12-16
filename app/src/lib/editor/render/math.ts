import type { Page } from "#lib/tauri/bindings.ts";
import { t } from "#lib/i18n/index.svelte.ts";
import { ByteLru } from "./byteLru";
import { invalidateInk } from "./scheduler";
import { bumpMathEpoch, mathEpoch } from "#lib/editor/render/mathEpoch.svelte.ts";
import { cleanInlineLatex } from "#lib/editor/math/inlineMath.ts";
import {
  MAX_MATH_SOURCE,
  type MathErrorCode,
  type MathRequest,
  type MathResult,
  type MathShape,
  type MathWorkerMessage,
} from "#lib/editor/math/mathShape.ts";

/*
 * Formulas as vector shapes, typeset in a worker (editor/math/math.worker.ts)
 * and cached here by source, the way images.ts caches decoded images.
 *
 * `getMathShape` never waits: a miss starts the work and returns `pending`,
 * and the shape arrives later through `invalidateInk()` and `mathEpoch()`.
 * Requests run one at a time, so a formula that takes too long can be
 * stopped without affecting the ones queued behind it.
 */

export type MathState =
  | { status: "ready"; shape: MathShape }
  | { status: "pending" }
  | { status: "failed"; error: string };

/** A formula's source: a Math block (`inline` absent means display style) or an inline run. */
export interface MathSource {
  latex: string;
  inline?: boolean | null;
}

/** A formula that is still typesetting after this long is abandoned and the worker restarted. */
export const MATH_TIMEOUT_MS = 2000;
/** The worker's first start imports MathJax; a formula waiting for it gets this much longer. */
export const MATH_STARTUP_TIMEOUT_MS = 10_000;
/** The failure text of a formula that ran out of time, in the current language. */
export function mathTimeoutMessage(): string {
  return t("misc.math.timeout");
}

/** Shapes are path strings, so the budget counts bytes, not entries. */
const CACHE_BUDGET = 8 * 1024 * 1024;

interface Job {
  id: number;
  key: string;
  latex: string;
  inline: boolean;
  waiters: (() => void)[];
  timer?: ReturnType<typeof setTimeout>;
}

/** What the cache needs from a worker: the part of `Worker` used here, so tests can stand in. */
export interface MathWorkerLike {
  onmessage: ((event: MessageEvent<MathWorkerMessage>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  postMessage(message: MathRequest): void;
  terminate(): void;
}

const defaultWorker = (): MathWorkerLike =>
  new Worker(new URL("../math/math.worker.ts", import.meta.url), { type: "module" });

let makeWorker: () => MathWorkerLike = defaultWorker;
let cache = new ByteLru<MathState>(CACHE_BUDGET, () => {});
/** Queued or running, by key: a formula asked for twice is typeset once. */
let jobs = new Map<string, Job>();
let queue: Job[] = [];
let running: Job | undefined;
let worker: MathWorkerLike | undefined;
let workerReady = false;
let nextId = 1;

function keyOf(latex: string, inline: boolean): string {
  return `${inline ? 1 : 0}\0${latex}`;
}

/** The state of a formula. A miss starts typesetting it and reads `mathEpoch()`, so the caller re-runs when it lands. */
export function getMathShape(latex: string, inline = false): MathState {
  const key = keyOf(latex, inline);
  const settled = cache.get(key);
  if (settled) return settled;
  mathEpoch();
  if (jobs.has(key)) return { status: "pending" };
  if (latex.length > MAX_MATH_SOURCE) {
    const state: MathState = { status: "failed", error: failureText({ code: "too-long" }) };
    cache.set(key, state, stateBytes(key, state));
    return state;
  }
  const job: Job = { id: nextId++, key, latex, inline, waiters: [] };
  jobs.set(key, job);
  queue.push(job);
  pump();
  return { status: "pending" };
}

/** Resolves once every formula in `blocks` is ready or failed, for one-off renders such as export. */
export async function loadMath(blocks: readonly MathSource[]): Promise<void> {
  const waits: Promise<void>[] = [];
  for (const block of blocks) {
    const inline = block.inline ?? false;
    if (getMathShape(block.latex, inline).status === "pending") {
      waits.push(whenSettled(keyOf(block.latex, inline)));
    }
  }
  await Promise.all(waits);
}

/**
 * The formulas on a page, as `loadMath` takes them: Math blocks, and formula runs
 * inside text blocks. A run's source is cleaned as layout cleans it (text.ts), so
 * the typeset source is the one drawn, and an empty one is skipped as layout skips it.
 */
export function mathSourcesOfPage(page: Page): MathSource[] {
  const sources: MathSource[] = [];
  for (const layer of page.layers)
    for (const b of layer.blocks) {
      if (b.type === "Math") sources.push({ latex: b.latex, inline: b.inline });
      else if (b.type === "Text")
        for (const r of b.runs ?? []) {
          const latex = r.math ? cleanInlineLatex(r.text) : "";
          if (latex) sources.push({ latex, inline: true });
        }
    }
  return sources;
}

/** Path2D of each part of a shape, made once per shape object (shapes are never edited). */
const partPaths = new WeakMap<MathShape, Path2D[]>();
export function shapePaths(shape: MathShape): Path2D[] {
  let paths = partPaths.get(shape);
  if (!paths) {
    paths = shape.parts.map((part) => new Path2D(part.d));
    partPaths.set(shape, paths);
  }
  return paths;
}

/** Catppuccin Mocha red, the `--destructive` token in mocha.css. Canvas, SVG and PDF need the hex itself. */
export const MATH_ERROR_COLOR = "#f38ba8";
/** Font of a formula's source when it failed to typeset. */
export const MATH_SOURCE_FONT = "monospace";
/** Font of the text items a shape carries (see `MathText`). */
export const MATH_TEXT_FONT = "sans-serif";

function whenSettled(key: string): Promise<void> {
  const job = jobs.get(key);
  if (!job) return Promise.resolve();
  return new Promise((resolve) => job.waiters.push(resolve));
}

function pump(): void {
  if (running) return;
  const job = queue.shift();
  if (!job) return;
  running = job;
  worker ??= startWorker();
  arm(job, workerReady ? MATH_TIMEOUT_MS : MATH_STARTUP_TIMEOUT_MS);
  worker.postMessage({ id: job.id, latex: job.latex, inline: job.inline });
}

function startWorker(): MathWorkerLike {
  const w = makeWorker();
  workerReady = false;
  w.onmessage = (event) => {
    if (w !== worker) return;
    const data = event.data;
    if ("ready" in data) {
      workerReady = true;
      if (running) arm(running, MATH_TIMEOUT_MS);
      return;
    }
    // A reply for a job already abandoned (its worker was restarted) is dropped.
    if (!running || running.id !== data.id) return;
    const job = running;
    running = undefined;
    settle(job, data.result);
    pump();
  };
  w.onerror = (event) => {
    if (w !== worker) return;
    const job = running;
    stopWorker();
    if (!job) return;
    running = undefined;
    settle(job, { error: event.message || t("misc.math.engine-failed") });
    pump();
  };
  return w;
}

function arm(job: Job, ms: number): void {
  clearTimeout(job.timer);
  job.timer = setTimeout(() => {
    if (running !== job) return;
    // A worker that never started will not start for the next formula either:
    // the queue fails with this one, so a page of formulas waits once, not once
    // each (a save waits for its preview).
    const dead = workerReady ? [] : queue.splice(0);
    stopWorker();
    running = undefined;
    for (const failed of [job, ...dead]) settle(failed, { error: mathTimeoutMessage() });
    pump();
  }, ms);
}

function stopWorker(): void {
  worker?.terminate();
  worker = undefined;
  workerReady = false;
}

/** The words for a failed formula: MathJax's message as it is, or a code said in the current language. */
function failureText(failure: { error: string } | { code: MathErrorCode }): string {
  if ("error" in failure) return failure.error;
  return failure.code === "too-long"
    ? t("misc.math.too-long", { max: MAX_MATH_SOURCE })
    : t("misc.math.too-deep");
}

function settle(job: Job, result: MathResult): void {
  clearTimeout(job.timer);
  const state: MathState = "shape" in result
    ? { status: "ready", shape: result.shape }
    : { status: "failed", error: failureText(result) };
  jobs.delete(job.key);
  cache.set(job.key, state, stateBytes(job.key, state));
  for (const wake of job.waiters) wake();
  bumpMathEpoch();
  invalidateInk();
}

function stateBytes(key: string, state: MathState): number {
  let bytes = key.length * 2 + 64;
  if (state.status === "ready") {
    for (const part of state.shape.parts) bytes += part.d.length * 2 + 32;
    bytes += state.shape.texts.length * 128;
  } else if (state.status === "failed") {
    bytes += state.error.length * 2;
  }
  return bytes;
}

/** Tests: replaces the worker with `make`, or with the real one. Call before the first formula. */
export function setMathWorkerForTests(make: (() => MathWorkerLike) | undefined): void {
  makeWorker = make ?? defaultWorker;
}

/** Tests: forgets every formula and stops the worker, so each test starts cold. */
export function resetMathForTests(): void {
  for (const job of jobs.values()) clearTimeout(job.timer);
  jobs = new Map();
  queue = [];
  running = undefined;
  stopWorker();
  cache = new ByteLru<MathState>(CACHE_BUDGET, () => {});
}

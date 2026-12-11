import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MathRequest, MathShape, MathWorkerMessage } from "#lib/editor/math/mathShape.ts";
import { MAX_MATH_SOURCE } from "#lib/editor/math/mathShape.ts";
import {
  getMathShape,
  loadMath,
  mathSourcesOfPage,
  MATH_STARTUP_TIMEOUT_MS,
  MATH_TIMEOUT_MESSAGE,
  MATH_TIMEOUT_MS,
  resetMathForTests,
  setMathWorkerForTests,
  type MathWorkerLike,
} from "./math";
import { mathEpoch } from "#lib/editor/render/mathEpoch.svelte.ts";
import { inkGeneration } from "./scheduler";
import type { Block, Page, TextRun } from "#lib/tauri/bindings.ts";

describe("mathSourcesOfPage", () => {
  // Export and page renders typeset these sources, so each must be the source layout uses (text.ts cleans it).
  const run = (text: string, math: boolean): TextRun => ({
    text,
    bold: false,
    italic: false,
    underline: false,
    strikethrough: false,
    math,
  });

  const pageWith = (blocks: Block[]): Page =>
    ({ layers: [{ id: "l", name: "L", visible: true, locked: false, blocks }] }) as unknown as Page;

  it("lists a formula run with the source layout uses: comments dropped, lines joined", () => {
    const text = { type: "Text", runs: [run("a % note\n+ b", true), run("plain", false)] } as unknown as Block;
    expect(mathSourcesOfPage(pageWith([text]))).toEqual([{ latex: "a + b", inline: true }]);
  });

  it("skips a formula run whose source cleans to nothing, as layout skips it", () => {
    const text = { type: "Text", runs: [run("\n ", true), run("x", true)] } as unknown as Block;
    expect(mathSourcesOfPage(pageWith([text]))).toEqual([{ latex: "x", inline: true }]);
  });

  it("lists Math blocks with their own source and inline flag", () => {
    const block = { type: "Math", latex: "\\frac{a}{b}", inline: null } as unknown as Block;
    expect(mathSourcesOfPage(pageWith([block]))).toEqual([{ latex: "\\frac{a}{b}", inline: null }]);
  });
});

/* The worker is replaced by one the test drives: it records what it was sent
 * and answers when told to. MathJax itself is covered by typeset.test.ts. */

class FakeWorker implements MathWorkerLike {
  onmessage: MathWorkerLike["onmessage"] = null;
  onerror: MathWorkerLike["onerror"] = null;
  sent: MathRequest[] = [];
  terminated = false;

  postMessage(message: MathRequest): void {
    this.sent.push(message);
  }

  terminate(): void {
    this.terminated = true;
  }

  reply(data: MathWorkerMessage): void {
    this.onmessage?.({ data } as MessageEvent<MathWorkerMessage>);
  }

  ready(): void {
    this.reply({ ready: true });
  }

  answer(request: MathRequest, shape: MathShape): void {
    this.reply({ id: request.id, result: { shape } });
  }
}

const SHAPE: MathShape = {
  width: 1000,
  ascent: 700,
  descent: 200,
  bounds: { x0: 0, y0: -700, x1: 1000, y1: 200 },
  parts: [{ color: null, d: "M0 0Z" }],
  texts: [],
};

let workers: FakeWorker[];

function latest(): FakeWorker {
  const w = workers.at(-1);
  if (!w) throw new Error("no worker started");
  return w;
}

beforeEach(() => {
  vi.useFakeTimers();
  workers = [];
  setMathWorkerForTests(() => {
    const w = new FakeWorker();
    workers.push(w);
    return w;
  });
});

afterEach(() => {
  resetMathForTests();
  setMathWorkerForTests(undefined);
  vi.useRealTimers();
});

describe("getMathShape", () => {
  it("is pending on a miss, then ready once the worker answers", () => {
    const before = mathEpoch();
    const gen = inkGeneration();
    expect(getMathShape("x^2")).toEqual({ status: "pending" });

    const w = latest();
    w.ready();
    expect(w.sent).toEqual([{ id: expect.any(Number), latex: "x^2", inline: false }]);
    w.answer(w.sent[0], SHAPE);

    expect(getMathShape("x^2")).toEqual({ status: "ready", shape: SHAPE });
    expect(mathEpoch()).not.toBe(before);
    expect(inkGeneration()).not.toBe(gen);
  });

  it("caches a failure with the engine's message and does not send it again", () => {
    getMathShape("\\frac{");
    const w = latest();
    w.ready();
    w.reply({ id: w.sent[0].id, result: { error: "Missing close brace" } });

    expect(getMathShape("\\frac{")).toEqual({ status: "failed", error: "Missing close brace" });
    expect(w.sent).toHaveLength(1);
  });

  it("keeps inline and display forms apart", () => {
    getMathShape("a", true);
    getMathShape("a", false);
    expect(latest().sent.map((r) => r.inline)).toEqual([true]);
    expect(workers).toHaveLength(1);
    // Both are queued: one in flight, one behind it.
    latest().ready();
    latest().answer(latest().sent[0], SHAPE);
    expect(latest().sent.map((r) => r.inline)).toEqual([true, false]);
  });

  it("asks for a formula once however often it is read while pending", () => {
    getMathShape("q");
    getMathShape("q");
    getMathShape("q");
    expect(latest().sent).toHaveLength(1);
  });

  it("keeps one request in flight, and starts the next when the first is answered", () => {
    getMathShape("a");
    getMathShape("b");
    const w = latest();
    w.ready();
    expect(w.sent.map((r) => r.latex)).toEqual(["a"]);
    w.answer(w.sent[0], SHAPE);
    expect(w.sent.map((r) => r.latex)).toEqual(["a", "b"]);
  });

  it("refuses a source over the limit without starting a worker", () => {
    expect(getMathShape("x".repeat(MAX_MATH_SOURCE + 1))).toEqual({
      status: "failed",
      error: `Formula is longer than ${MAX_MATH_SOURCE} characters`,
    });
    expect(workers).toHaveLength(0);
  });

  it("fails a formula whose worker errors, and starts a new worker for the next", () => {
    getMathShape("a");
    const w = latest();
    w.ready();
    w.onerror?.({ message: "boom" } as ErrorEvent);

    expect(w.terminated).toBe(true);
    expect(getMathShape("a")).toEqual({ status: "failed", error: "boom" });
    getMathShape("b");
    expect(workers).toHaveLength(2);
  });
});

describe("timeouts", () => {
  it("abandons a formula that takes too long, restarts the worker and sends the queue on", () => {
    getMathShape("slow");
    getMathShape("next");
    const first = latest();
    first.ready();

    vi.advanceTimersByTime(MATH_TIMEOUT_MS - 1);
    expect(getMathShape("slow")).toEqual({ status: "pending" });

    vi.advanceTimersByTime(1);
    expect(getMathShape("slow")).toEqual({ status: "failed", error: MATH_TIMEOUT_MESSAGE });
    expect(first.terminated).toBe(true);

    // The formula behind it was not at fault: it goes to a fresh worker.
    expect(workers).toHaveLength(2);
    expect(latest().sent.map((r) => r.latex)).toEqual(["next"]);
    latest().ready();
    latest().answer(latest().sent[0], SHAPE);
    expect(getMathShape("next")).toEqual({ status: "ready", shape: SHAPE });
  });

  it("allows a worker that has not started yet more time, and then gives up on it", () => {
    getMathShape("a");
    vi.advanceTimersByTime(MATH_STARTUP_TIMEOUT_MS - 1);
    expect(getMathShape("a")).toEqual({ status: "pending" });

    vi.advanceTimersByTime(1);
    expect(getMathShape("a")).toEqual({ status: "failed", error: MATH_TIMEOUT_MESSAGE });
  });

  it("fails the whole queue when the worker never starts, so the wait is not repeated", () => {
    getMathShape("a");
    getMathShape("b");
    vi.advanceTimersByTime(MATH_STARTUP_TIMEOUT_MS);
    expect(getMathShape("a")).toEqual({ status: "failed", error: MATH_TIMEOUT_MESSAGE });
    expect(getMathShape("b")).toEqual({ status: "failed", error: MATH_TIMEOUT_MESSAGE });
    expect(workers).toHaveLength(1);
  });

  it("ignores a reply that arrives after its formula was abandoned", () => {
    getMathShape("slow");
    const first = latest();
    first.ready();
    vi.advanceTimersByTime(MATH_TIMEOUT_MS);

    first.answer(first.sent[0], SHAPE);
    expect(getMathShape("slow")).toEqual({ status: "failed", error: MATH_TIMEOUT_MESSAGE });
  });
});

describe("loadMath", () => {
  it("resolves once every formula is ready or failed", async () => {
    const done = loadMath([{ latex: "a" }, { latex: "b", inline: true }]);
    let finished = false;
    void done.then(() => (finished = true));

    const w = latest();
    w.ready();
    w.answer(w.sent[0], SHAPE);
    await vi.advanceTimersByTimeAsync(0);
    expect(finished).toBe(false);

    w.answer(w.sent[1], SHAPE);
    await done;
    expect(finished).toBe(true);
  });

  it("resolves at once when every formula is already settled", async () => {
    getMathShape("x^2");
    latest().ready();
    latest().answer(latest().sent[0], SHAPE);
    await expect(loadMath([{ latex: "x^2" }])).resolves.toBeUndefined();
  });
});

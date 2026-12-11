/*
 * Formula fixtures for tests: a worker the test answers by hand, and a shape
 * to answer with. Only tests import this.
 */
import type { MathRequest, MathResult, MathShape, MathWorkerMessage } from "#lib/editor/math/mathShape.ts";
import { resetMathForTests, setMathWorkerForTests, type MathWorkerLike } from "./math";

/** A 1000-unit square on the baseline: a formula whose ink is one part. */
export const SQUARE: MathShape = {
  width: 1000,
  ascent: 700,
  descent: 200,
  bounds: { x0: 0, y0: -700, x1: 1000, y1: 200 },
  parts: [{ color: null, d: "M0 0L1000 0L1000 -700L0 -700Z" }],
  texts: [],
};

/** Holds each request until the test answers it, as the real worker does after typesetting. */
export class FakeMathWorker implements MathWorkerLike {
  onmessage: ((event: MessageEvent<MathWorkerMessage>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  requests: MathRequest[] = [];
  #answered = new Set<number>();

  postMessage(request: MathRequest): void {
    this.requests.push(request);
  }

  terminate(): void {}

  /** Answers the first request for `latex` that is still open. */
  answer(latex: string, result: MathResult): void {
    const request = this.requests.find((r) => r.latex === latex && !this.#answered.has(r.id));
    if (!request) throw new Error(`no open request for ${latex}`);
    this.#answered.add(request.id);
    this.onmessage?.({ data: { id: request.id, result } } as MessageEvent<MathWorkerMessage>);
  }
}

/** Routes the formula cache to a fake worker. Pair with `uninstallFakeMath` after each test. */
export function installFakeMath(): FakeMathWorker {
  const worker = new FakeMathWorker();
  setMathWorkerForTests(() => worker);
  return worker;
}

export function uninstallFakeMath(): void {
  resetMathForTests();
  setMathWorkerForTests(undefined);
}

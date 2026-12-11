// Typesets formulas off the main thread. Requests are handled one at a time
// in the order they come; render/math.ts keeps at most one in flight, so the
// time limit it sets applies to this formula alone.
import { typesetLatex } from "./typeset";
import type { MathRequest, MathWorkerMessage } from "./mathShape";

self.onmessage = (event: MessageEvent<MathRequest>) => {
  const { id, latex, inline } = event.data;
  // typesetLatex never throws, so every request gets a reply.
  const reply: MathWorkerMessage = { id, result: typesetLatex(latex, inline) };
  self.postMessage(reply);
};

// Posted after the module has loaded (MathJax is imported above), so the
// main thread starts its time limit only once the typesetter can run.
self.postMessage({ ready: true } satisfies MathWorkerMessage);

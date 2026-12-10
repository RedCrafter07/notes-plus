import { channel, commands, events } from "#lib/platform/index.ts";
import { popupManager } from "#lib/state/popupManager.svelte.ts";
import type { Page } from "#lib/tauri/bindings.ts";
import { makePatch } from "./delta";
import { AUDIENCE, PRESENT_EVENT, READY_EVENT, type PresentMessage, type ViewMode } from "./protocol";

/** A page to send. `send` turns it into a page or a patch at flush time. */
type PageInput = { kind: "page"; page: Page; assets: string };
type Queued = Exclude<PresentMessage, { kind: "page" | "patch" }> | PageInput;

/*
 * Editor-side presenter state. The audience window is a plain viewer: it
 * holds no note, only what it is sent. `usePresenterSync` (in the editor
 * page) decides what to send; this class owns the window and the channel.
 */
class Presenter {
  active = $state(false);
  /** Where the audience view is, e.g. "HDMI-1" or "Window". */
  display = $state("");
  secondDisplay = $state(false);
  mode = $state<ViewMode>("fit");
  /** Freeze: the audience keeps showing the last frame while you navigate. */
  frozen = $state(false);
  /** Blank: the audience sees a black screen. */
  blank = $state(false);
  /** Spotlight: dims the audience view except around the laser pointer tip. */
  spotlight = $state(false);
  /** Presentation timer (seconds elapsed since start/reset). */
  elapsed = $state(0);
  timerPaused = $state(false);
  /** Bumped when the audience (re)loads and needs everything resent. */
  resync = $state(0);

  #listening = false;
  #timer: ReturnType<typeof setInterval> | undefined;
  /** The last page sent in full or as a patch: the base for the next patch. */
  #sent: Page | undefined;
  #seq = 0;

  async #listen() {
    if (this.#listening) return;
    this.#listening = true;
    await channel.listen(READY_EVENT, () => {
      this.#sent = undefined;
      this.resync++;
    });
    await events.presentEnded(() => this.#reset());
  }

  async start() {
    await this.#listen();
    const r = await commands.startPresenting();
    if (!r) return;
    this.active = true;
    this.display = r.display;
    this.secondDisplay = r.second_display;
    this.frozen = false;
    this.blank = false;
    this.spotlight = false;
    this.elapsed = 0;
    this.timerPaused = false;
    this.#startTimer();
    // Taking over from another window: the audience needs everything again.
    this.#sent = undefined;
    this.resync++;
    popupManager.add({
      type: "info",
      message: r.second_display
        ? `Presenting on ${r.display}. Press F5 or Stop to end.`
        : "No second display found: the audience view opened as a window behind this one, to share or move.",
    });
  }

  async stop() {
    await commands.stopPresenting();
    this.#reset();
  }

  toggle() {
    return this.active ? this.stop() : this.start();
  }

  toggleTimer() {
    this.timerPaused = !this.timerPaused;
  }

  resetTimer() {
    this.elapsed = 0;
  }

  #startTimer() {
    clearInterval(this.#timer);
    this.#timer = setInterval(() => {
      if (this.active && !this.timerPaused) this.elapsed++;
    }, 1000);
  }

  #reset() {
    clearInterval(this.#timer);
    this.#timer = undefined;
    this.#sent = undefined;
    this.active = false;
    this.frozen = false;
    this.blank = false;
    this.spotlight = false;
    this.elapsed = 0;
    this.timerPaused = false;
  }

  #queue = new Map<Queued["kind"], Queued>();
  #frame = 0;

  /**
   * Queues a message; at most one per kind is sent per animation frame (the
   * latest), so a 240 Hz pen does not flood the IPC channel.
   */
  send(msg: Queued) {
    if (!this.active) return;
    this.#queue.set(msg.kind, msg);
    if (this.#frame) return;
    this.#frame = requestAnimationFrame(() => {
      this.#frame = 0;
      const batch = [...this.#queue.values()];
      this.#queue.clear();
      for (const m of batch) {
        const out = m.kind === "page" ? this.#pageMessage(m) : m;
        const isPage = out.kind === "page" || out.kind === "patch";
        // A page the audience may not have got: the next one must be whole.
        channel.emitTo(AUDIENCE, PRESENT_EVENT, out).catch(() => {
          if (isPage) this.#sent = undefined;
        });
      }
    });
  }

  /**
   * Made at flush, not at queue time, so it is against the page actually
   * sent: a page queued and then dropped by the coalescing above is not lost.
   */
  #pageMessage(m: PageInput): PresentMessage {
    const seq = ++this.#seq;
    const patch = this.#sent ? makePatch(this.#sent, m.page) : null;
    this.#sent = m.page;
    return patch
      ? { kind: "patch", patch, assets: m.assets, seq }
      : { kind: "page", page: m.page, assets: m.assets, seq };
  }
}

export const presenter = new Presenter();

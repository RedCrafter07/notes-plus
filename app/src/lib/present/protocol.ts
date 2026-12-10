import type { Page, Point } from "#lib/tauri/bindings.ts";
import type { PagePatch } from "./delta";

/*
 * Messages from the editor window to the presenter-mode audience window,
 * sent with Tauri's `emitTo("audience", PRESENT_EVENT, msg)`. The audience
 * asks for a full resend by emitting READY_EVENT to the editor when it loads.
 */

export const PRESENT_EVENT = "present";
export const READY_EVENT = "present-ready";
export const AUDIENCE = "audience";

export type ViewMode = "fit" | "follow";

export interface LaserStroke {
  id: string;
  points: Point[];
  /** 0..1, fades out after the pen lifts. */
  opacity: number;
}

export type PresentMessage =
  /**
   * The page being shown, in full. Sent whenever it changes (per committed
   * edit) unless a patch will do. `assets` is the note's attachment session,
   * for loading its images. `seq` numbers the page and patch messages.
   */
  | { kind: "page"; page: Page; assets: string; seq: number }
  /** The page as a change to the last page sent; see `delta.ts`. */
  | { kind: "patch"; patch: PagePatch; assets: string; seq: number }
  /** The editor's visible area, for "follow" mode. */
  | { kind: "view"; zoom: number; panX: number; panY: number; width: number; height: number }
  /** The stroke being drawn right now (no strokes when none). */
  | {
      kind: "ink";
      /** One stroke, or a shape's strokes (an arrow, axes). */
      strokes: Point[][];
      color: string;
      thickness: number;
      opacity: number;
      thinning: number;
      /** A shape: the points are its outline, drawn as they are. */
      shape: boolean;
    }
  | { kind: "laser"; strokes: LaserStroke[] }
  /**
   * The card ids of the tapes revealed in the editor's note. Tape is drawn
   * over the page by the audience, so a change here redraws it; the
   * audience keeps it while the presenter is frozen, like the page.
   */
  | { kind: "tapes"; revealed: string[] }
  | { kind: "state"; mode: ViewMode; blank: boolean; pageDates: boolean; spotlight: boolean };

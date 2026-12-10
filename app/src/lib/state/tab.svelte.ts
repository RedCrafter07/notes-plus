import { seedPlain } from "#lib/editor/plain.svelte.ts";
import type { SaveGuard } from "#lib/editor/saveGuard.ts";
import type { SavedPages } from "#lib/editor/savedPages.ts";
import type { NoteData } from "#lib/tauri/bindings.ts";
import { HistoryManager } from "./historyManager.svelte";

/** What was saved: compared against the live state to decide "unsaved". */
export interface SaveToken {
  edits: number;
  content: number;
}

export class Tab {
  note = $state<NoteData>()!;
  path = $state<string>();
  /**
   * The file is outside the notebooks folder (opened from Downloads, a
   * drop, "Open with"): the editor offers to save it to the library.
   */
  external = $state(false);
  /** The "save to library" banner was closed for this tab. */
  externalDismissed = $state(false);
  /**
   * When set, this tab is a linked mirror of the same notebook owned by the
   * named window, which saves it (undo stays per window). Undefined means this
   * window owns the notebook.
   */
  linkedOwner = $state<string>();
  /** Window labels of linked mirrors currently viewing this owned notebook. */
  linkedMirrors = $state<string[]>([]);
  /**
   * This window is a view-only guest of a live session. The notebook is the
   * host's, so nothing here is ever unsaved (set by `collabManager`).
   */
  viewOnlyGuest = $state(false);
  history = new HistoryManager();
  /** True while a save of this tab is in flight. */
  saving = $state(false);
  /** The currently running save promise, if any, so quit can await it. */
  savePromise?: Promise<boolean>;
  /**
   * The file as this window last read or wrote it, as page keys (see
   * `savedPages.ts` and `savePlan.ts`). Plain, not `$state`: only saves read
   * it. Undefined: the next save writes the whole note.
   */
  savedPages?: SavedPages;
  /** Dev builds only: the pages as the file holds them, to check the change detector against (`saveGuard.ts`). */
  saveGuard?: SaveGuard;
  /**
   * The note's attachment session in the backend (see `assets.rs`): its
   * images are served at URLs containing it, and saves name it. A new note
   * gets a fresh id; the backend creates the session on first use.
   */
  readonly assets: string;
  /** Counts edits history does not track (title, folder). */
  #edits = $state(0);
  #savedEdits = $state(0);

  constructor(data: NoteData, path?: string, assets: string = crypto.randomUUID(), external = false) {
    // While `data` is still plain: the hot paths read its blocks as they are.
    seedPlain(data);
    this.note = data;
    this.path = path;
    this.assets = assets;
    this.external = external;
  }

  get isLinked() {
    return !!this.linkedOwner || this.linkedMirrors.length > 0;
  }

  /** Opened from an exported file (`open_embedded_note`) or imported: in no file at all yet. */
  get unfiled() {
    return this.external && !this.path;
  }

  get unsaved() {
    if (this.linkedOwner || this.viewOnlyGuest) return false;
    // Closing it would lose it, edited or not.
    if (this.unfiled) return true;
    return this.#edits !== this.#savedEdits || this.history.isDirty;
  }

  /** Changes whenever anything that gets saved changes. Autosave watches it. */
  get version() {
    if (this.linkedOwner) return "linked";
    return `${this.#edits}:${this.history.contentId}`;
  }

  markEdited() {
    this.#edits++;
  }

  /**
   * Take this *before* an async save starts, and pass it to `markSaved` when
   * the save finishes. Edits made while the file was being written then stay
   * unsaved instead of being silently marked as saved.
   */
  saveToken(): SaveToken {
    return { edits: this.#edits, content: this.history.contentId };
  }

  /**
   * `saved` is the file as this save left it: its path and the page keys taken
   * with the token. Without it the next save writes the whole note.
   */
  markSaved(token: SaveToken = this.saveToken(), saved?: SavedPages) {
    this.#savedEdits = token.edits;
    this.history.markSaved(token.content);
    this.savedPages = saved;
  }
}

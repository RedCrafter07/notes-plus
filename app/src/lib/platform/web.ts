import type {
  Backlink,
  CoverPicture,
  CoverStyle,
  Defaults,
  DialogData,
  DroppedFile,
  DroppedFiles,
  EntryType,
  ExportedFile,
  File as IndexFile,
  FileProblem,
  JotNote,
  LibraryEntry,
  Meta,
  NoteData,
  Notebooks,
  NotebooksChange,
  NotebooksFolderSummary,
  NotebooksLocation,
  NotebooksTransfer,
  OpenData,
  PagesSaveResult,
  SearchHit,
  Settings,
} from "#lib/tauri/bindings.ts";
import type { PlatformBackend, PlatformCommands, Unlisten } from "./types";
import { base64ToBytes, bytesToBase64, WebAssetManager } from "./webAssets";
import { classifyDroppedFile } from "./webDrop";
import { migrateLegacySettings } from "./webSettings";
import {
  FsAccessBlobStore,
  pickDirectoryHandle,
  queryDirectoryPermission,
  requestDirectoryPermission,
  supportsDirectoryPicker,
  type FsDirectoryHandle,
} from "./webFsStore";
import { createDefaultBlobStore, type BlobStore } from "./webStorage";
import { chooseSaveFile, writeFileCopy } from "./webSaveFile";
import { loadCommonWasm, type CommonWasm } from "./webWasm";
import { t } from "#lib/i18n/index.svelte.ts";
import type { MessageKey } from "#lib/i18n/en.ts";

/*
 * Web / PWA backend target (`TARGET=web`).
 *
 * Uses IndexedDB (`webStorage.ts`) for `.rnpf` archives and metadata,
 * `blob:` URLs (`webAssets.ts`) for per-tab attachment sessions, and
 * `common-wasm` (`webWasm.ts`) for archive I/O, migrations, and search.
 */

interface ParsedNotePayload {
  data: NoteData;
  preview: string | null;
  assets: Record<string, string>;
}

/** What `inspect_rnpf_meta` returns: a listing reads this and never the `text` entry. */
interface NoteMetaPayload {
  meta: Meta;
  preview: string | null;
  /** The cover picture as a data URL, if it reads within the cap. */
  cover_image?: string | null;
}

interface InspectedNotePayload extends NoteMetaPayload {
  text: unknown;
}

const DEFAULT_SETTINGS: Settings = {
  sidebar_collapsed: false,
  use_last_page_settings: true,
  colors: ["#000000", "#f22e2e", "#55ea41"],
  highlighter_colors: ["#ffe600", "#7ae25b", "#4cd6ff", "#ff6fb5", "#ff9f40"],
  shift_swaps_scroll_axes: true,
  disable_tool_switch: false,
  autosave: true,
  system_title_bar: false,
  language: "system",
  toolbar_dock: "top",
  page_rail: "off",
  present_fullscreen: true,
  pen_pressure: "light",
  transform_anywhere: false,
  pen_presets: [],
  barrel_button: "lasso",
  barrel_double_press: "last_tool",
  barrel_tool_a: "pen",
  barrel_tool_b: "lasso",
  shape_snap: true,
  dark_pages: false,
  page_dates: false,
  compact_page_list: false,
  ruler_grid: true,
  touch_draw: false,
  prompt_save_external: false,
  update_checks: null,
  attachments_own_layer: false,
  pen_size_presets: [2, 4, 8],
  highlighter_size_presets: [12, 20, 32],
  shape_size_presets: [2, 3, 6],
  version_history: true,
  version_history_days: 30,
  collab_relay_url: null,
  collab_name: "",
  export_name: "{notebook}",
  theme: "mocha",
  custom_themes: [],
};

const MAX_RECENT = 20;
const SEED_RECENT = 6;
const KV_SETTINGS = "settings";
const KV_RECENT = "recent";
const KV_PINNED = "pinned";
const KV_FOLDER_ORDERS = "folderOrders";
const KV_JOT_NOTES = "jotNotes";
const KV_NOTEBOOKS_DIR = "notebooksDirHandle";

const noop = () => {};
const noopUnlisten = async (): Promise<Unlisten> => noop;

function triggerDownload(bytes: Uint8Array, fileName: string, mime = "application/octet-stream") {
  if (typeof document === "undefined") return;
  const copy = new Uint8Array(bytes);
  const url = URL.createObjectURL(new Blob([copy], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function pickRnpfFiles(): Promise<Array<{ name: string; bytes: Uint8Array }>> {
  if (typeof document === "undefined") return Promise.resolve([]);
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".rnpf";
    input.multiple = true;
    input.style.display = "none";
    let settled = false;
    const finish = (files: Array<{ name: string; bytes: Uint8Array }>) => {
      if (settled) return;
      settled = true;
      window.removeEventListener("focus", onFocus);
      input.remove();
      resolve(files);
    };
    // Not every browser fires `cancel`. When the picker closes with nothing
    // chosen the window regains focus, so an empty input then means "cancelled".
    const onFocus = () => {
      setTimeout(() => {
        if (!input.files?.length) finish([]);
      }, 1000);
    };
    window.addEventListener("focus", onFocus);
    input.addEventListener("change", async () => {
      try {
        const selected = Array.from(input.files ?? []);
        const settledReads = await Promise.allSettled(
          selected.map(async (f) => ({
            name: f.name,
            bytes: new Uint8Array(await f.arrayBuffer()),
          })),
        );
        const loaded: Array<{ name: string; bytes: Uint8Array }> = [];
        for (const r of settledReads) {
          if (r.status === "fulfilled") loaded.push(r.value);
        }
        finish(loaded);
      } catch {
        finish([]);
      }
    });
    input.addEventListener("cancel", () => finish([]));
    document.body.appendChild(input);
    input.click();
  });
}

function sanitizeFileName(title: string): string {
  const cleaned = title.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim();
  return cleaned || "note";
}

// The library copy is saved, so a failed file copy is a warning, not an error.
function fileCopyWarning(reason: string): string {
  return t("exporting.store.file-copy-failed", { reason });
}

/*
 * Store actions that can be refused or fail. Each message names its action as
 * a whole sentence, so the German word order is right ("Could not X" is not
 * built from a fragment).
 */
type StoreAction =
  | "rename-note"
  | "move-note"
  | "change-tags"
  | "change-cover"
  | "delete-note"
  | "duplicate-note"
  | "rename-folder"
  | "open-notes"
  | "save-note";
/** The actions that can also fail with a reason (opening notes reports per path). */
type FailedAction = Exclude<StoreAction, "open-notes">;

/** Said when the notebooks folder needs access granted again; `{label}` is its name. */
const LOCKED_MESSAGES: Record<StoreAction, MessageKey> = {
  "rename-note": "exporting.store.rename-note.locked",
  "move-note": "exporting.store.move-note.locked",
  "change-tags": "exporting.store.change-tags.locked",
  "change-cover": "exporting.store.change-cover.locked",
  "delete-note": "exporting.store.delete-note.locked",
  "duplicate-note": "exporting.store.duplicate-note.locked",
  "rename-folder": "exporting.store.rename-folder.locked",
  "open-notes": "exporting.store.open-notes.locked",
  "save-note": "exporting.store.save-note.locked",
};

/** Said when the action failed; `{reason}` is the error's message. */
const FAILED_MESSAGES: Record<FailedAction, MessageKey> = {
  "rename-note": "exporting.store.rename-note.failed",
  "move-note": "exporting.store.move-note.failed",
  "change-tags": "exporting.store.change-tags.failed",
  "change-cover": "exporting.store.change-cover.failed",
  "delete-note": "exporting.store.delete-note.failed",
  "duplicate-note": "exporting.store.duplicate-note.failed",
  "rename-folder": "exporting.store.rename-folder.failed",
  "save-note": "exporting.store.save-note.failed",
};

// Mirrors `NoteData::used_assets`: what a save keeps. The cover picture is
// counted here too, because it is referred to from meta and not from a page.
function usedAssetIds(note: NoteData): Set<string> {
  const ids = new Set<string>();
  if (note.meta.cover?.image) ids.add(note.meta.cover.image);
  for (const page of note.content.pages) {
    if (page.background_asset) ids.add(page.background_asset);
    for (const layer of page.layers) {
      for (const block of layer.blocks) {
        if (block.type === "Image") ids.add(block.asset);
      }
    }
  }
  return ids;
}

function rebaseFolderPath(folder: string, from: string, to: string): string | null {
  if (folder === from) return to;
  if (folder.startsWith(`${from}/`)) return `${to}${folder.slice(from.length)}`;
  return null;
}

/** Same rule as desktop `sanitize_note_id`: the id becomes a file name. */
export function isSafeNoteId(id: string): boolean {
  return /^[A-Za-z0-9_-]{1,128}$/.test(id);
}

type FolderOrders = Record<string, string[]>;

/**
 * A folder-order map with no prototype, so a folder named `__proto__` or
 * `constructor` is an ordinary key.
 */
function folderOrderMap(from?: Partial<FolderOrders> | null): FolderOrders {
  return Object.assign(Object.create(null) as FolderOrders, from ?? {});
}

/** The orders with `path` taken out; a folder left with no notes is dropped. */
function ordersWithout(orders: FolderOrders | null, path: string): FolderOrders {
  const next = folderOrderMap();
  for (const [folder, paths] of Object.entries(orders ?? {})) {
    const rest = paths.filter((p) => p !== path);
    if (rest.length > 0) next[folder] = rest;
  }
  return next;
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Browsers drop all but the first of a quick burst of downloads. */
const DOWNLOAD_GAP_MS = 400;

const ALLOWED_LINK_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);


// Injected by vite (`define` in vite.config.ts); absent under vitest.
declare const __APP_VERSION__: string | undefined;

export interface WebBackendOptions {
  store?: BlobStore;
  assets?: WebAssetManager;
  getWasm?: () => Promise<CommonWasm>;
  /** BroadcastChannel name for cross-tab sync, or `null` to disable. */
  channelName?: string | null;
  /** Override File System Access directory picker (for tests). */
  pickDirectory?: () => Promise<FsDirectoryHandle | null>;
  /** Override File System Access support detection (for tests). */
  supportsFsAccess?: boolean;
}

/**
 * The browser has no path to a folder it was given, so it cannot move or copy
 * notebooks: a folder switch here reports that the folder holds none (the
 * transfer dialog never opens) and only switches.
 */
function webFolderSummary(path: string): NotebooksFolderSummary {
  return { path, target_count: 0, current_count: 0, open_count: 0, relation: "Separate" };
}

function webChange(location: NotebooksLocation): NotebooksChange {
  return { location, copied: 0, present: 0, conflicts: [], removed: 0, left: [] };
}

export function createWebBackend(options: WebBackendOptions = {}): PlatformBackend {
  const baseStore = options.store ?? createDefaultBlobStore();
  const assetManager = options.assets ?? new WebAssetManager();
  const getWasm = options.getWasm ?? loadCommonWasm;
  const channelName = options.channelName === undefined ? "rednotes-plus" : options.channelName;
  const pickDirectory = options.pickDirectory ?? pickDirectoryHandle;
  const isFsSupported = () => options.supportsFsAccess ?? supportsDirectoryPicker();
  const tabLabel = `web-${crypto.randomUUID()}`;

  type StoreResolution =
    | { kind: "ready"; store: BlobStore }
    | { kind: "locked"; label: string };

  let activeFsStore: FsAccessBlobStore | null = null;
  let resolvingStore: Promise<StoreResolution> | null = null;
  /**
   * Counts changes of the notebooks folder. A lookup that began before a change
   * must not commit the folder it found: it would bring back the old one.
   */
  let storeEpoch = 0;
  /** Originating store per open asset session so folder switches never cross-write open tabs. */
  const sessionStores = new Map<string, BlobStore>();
  /** The folder `pickNotebooksFolder` chose, until `changeNotebooksFolder` adopts it. */
  let pendingFolder: FsDirectoryHandle | null = null;

  function invalidateFolderCache() {
    storeEpoch += 1;
    activeFsStore = null;
    resolvingStore = null;
  }

  function adoptFolder(dir: FsDirectoryHandle): FsAccessBlobStore {
    storeEpoch += 1;
    activeFsStore = new FsAccessBlobStore(dir, baseStore);
    resolvingStore = Promise.resolve({ kind: "ready", store: activeFsStore });
    return activeFsStore;
  }

  function isPermissionError(err: unknown): boolean {
    if (err instanceof DOMException) {
      return err.name === "NotAllowedError" || err.name === "SecurityError";
    }
    if (typeof err === "object" && err !== null) {
      const name = (err as { name?: string }).name;
      return name === "NotAllowedError" || name === "SecurityError";
    }
    return false;
  }

  function handleStoreError(err: unknown) {
    if (isPermissionError(err)) {
      invalidateFolderCache();
    }
  }

  async function resolveSavedFolder(): Promise<StoreResolution> {
    const epoch = storeEpoch;
    const saved = await baseStore.getKv<FsDirectoryHandle | null>(KV_NOTEBOOKS_DIR);
    if (!saved) return { kind: "ready", store: baseStore };
    const perm = await queryDirectoryPermission(saved);
    // The folder was switched while this ran: answer for the folder now chosen.
    if (epoch !== storeEpoch) return resolveActiveStore();
    if (perm === "granted") return { kind: "ready", store: adoptFolder(saved) };
    return { kind: "locked", label: saved.name };
  }

  async function resolveActiveStore(): Promise<StoreResolution> {
    if (activeFsStore) return { kind: "ready", store: activeFsStore };
    if (!resolvingStore) {
      const pending = resolveSavedFolder();
      resolvingStore = pending;
      // A failed or locked answer is not kept: the next call asks again, so
      // granting access later takes effect without a reload.
      void pending.then(noop, noop).then(() => {
        if (resolvingStore === pending) resolvingStore = null;
      });
    }
    return resolvingStore;
  }

  /**
   * Every saved note as `{ path, meta, text }`, the JSON the wasm search and
   * backlink functions read. Like the desktop's search cache, the text comes
   * from the note's own `text` entry.
   */
  async function indexedNotesJson(store: BlobStore, wasm: CommonWasm): Promise<string> {
    const paths = await store.listNotePaths();
    const entries: Array<{ path: string; meta: Meta; text: unknown }> = [];
    for (const path of paths) {
      try {
        const bytes = await store.getNote(path);
        if (!bytes) continue;
        const inspected = JSON.parse(wasm.inspect_rnpf(bytes)) as InspectedNotePayload;
        entries.push({ path, meta: inspected.meta, text: inspected.text });
      } catch (err) {
        if (isPermissionError(err)) throw err;
        // Skip damaged or unreadable notes.
      }
    }
    return JSON.stringify(entries);
  }

  async function requireReadyStore(action: StoreAction): Promise<BlobStore | null> {
    const res = await resolveActiveStore();
    if (res.kind === "locked") {
      emitError(t(LOCKED_MESSAGES[action], { label: res.label }));
      return null;
    }
    return res.store;
  }

  async function currentNotebooksLocation(): Promise<NotebooksLocation> {
    const supported = isFsSupported();
    if (activeFsStore) {
      const perm = await queryDirectoryPermission(activeFsStore.dir);
      if (perm === "granted") {
        return {
          label: activeFsStore.dir.name,
          is_custom: true,
          supported,
          needs_permission: false,
        };
      }
      const label = activeFsStore.dir.name;
      invalidateFolderCache();
      return {
        label,
        is_custom: true,
        supported,
        needs_permission: true,
      };
    }
    const saved = await baseStore.getKv<FsDirectoryHandle | null>(KV_NOTEBOOKS_DIR);
    if (saved) {
      const epoch = storeEpoch;
      const perm = await queryDirectoryPermission(saved);
      if (perm === "granted") {
        if (epoch === storeEpoch) adoptFolder(saved);
        return {
          label: saved.name,
          is_custom: true,
          supported,
          needs_permission: false,
        };
      }
      return {
        label: saved.name,
        is_custom: true,
        supported,
        needs_permission: true,
      };
    }
    return {
      label: "Browser storage",
      is_custom: false,
      supported,
      needs_permission: false,
    };
  }

  const settingsListeners = new Set<(s: Settings) => void>();
  const dialogListeners = new Set<(d: DialogData) => void>();
  const openListeners = new Set<(payload: OpenData) => void>();
  const droppedListeners = new Set<(payload: DroppedFiles) => void>();
  const channelListeners = new Map<string, Set<(payload: unknown) => void>>();

  let bc: BroadcastChannel | null = null;
  function getChannel(): BroadcastChannel | null {
    if (!channelName || typeof BroadcastChannel === "undefined") return null;
    if (!bc) {
      bc = new BroadcastChannel(channelName);
      bc.addEventListener("message", (ev: MessageEvent) => {
        const msg = ev.data as {
          kind?: string;
          event?: string;
          payload?: unknown;
          target?: string;
        } | null;
        if (!msg) return;
        if (msg.kind === "settings" && msg.payload) {
          for (const cb of settingsListeners) cb(msg.payload as Settings);
        } else if (msg.kind === "channel" && msg.event) {
          // `emitTo` names one window: every other tab hears the channel but drops it.
          if (msg.target !== undefined && msg.target !== tabLabel) return;
          for (const cb of channelListeners.get(msg.event) ?? []) cb(msg.payload);
        } else if (msg.kind === "folderChanged") {
          invalidateFolderCache();
        }
      });
    }
    return bc;
  }

  function emitDialog(dialog_type: DialogData["dialog_type"], message: string) {
    const data: DialogData = { dialog_type, title: null, message };
    for (const cb of dialogListeners) cb(data);
  }

  function emitError(message: string) {
    emitDialog("Error", message);
  }

  // A file dropped on the page would otherwise open in the browser tab and end
  // the session, so the default is always stopped. What happens to the files
  // is `handleDrop`, as on desktop (`handle_drag_drop.rs`).
  if (typeof window !== "undefined") {
    const carriesFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");
    window.addEventListener("dragover", (e) => {
      if (carriesFiles(e)) e.preventDefault();
    });
    window.addEventListener("drop", (e) => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      const files = Array.from(e.dataTransfer?.files ?? []);
      void handleDrop(files, e.clientX, e.clientY);
    });
  }

  /**
   * Notes that were picked or dropped, opened as unfiled copies with a fresh
   * id, so they never silently overwrite a notebook with the same id.
   */
  async function openPickedNotes(
    picked: Array<{ name: string; bytes: Uint8Array }>,
  ): Promise<OpenData[]> {
    if (picked.length === 0) return [];
    const wasm = await getWasm();
    const opened: OpenData[] = [];
    for (const file of picked) {
      try {
        const parsed = JSON.parse(wasm.parse_rnpf(file.bytes)) as ParsedNotePayload;
        parsed.data.meta.id = crypto.randomUUID();
        const assets = seedSessionFromArchive(wasm, file.bytes, true);
        opened.push({
          note_data: parsed.data,
          path: "",
          assets,
          is_external: true,
        });
      } catch (err) {
        emitError(
          t("exporting.store.open-file-failed", { name: file.name, reason: err instanceof Error ? err.message : String(err) }),
        );
      }
    }
    return opened;
  }

  /**
   * Files dropped on the page. Notes open as notebooks; images and PDFs are
   * staged in a temporary asset session for the editor to insert, which closes
   * it once it has them. Other files cannot be used on the web.
   */
  async function handleDrop(files: File[], x: number, y: number): Promise<void> {
    const notes: Array<{ name: string; bytes: Uint8Array }> = [];
    const attachments: DroppedFile[] = [];
    let session: string | null = null;
    let refused = 0;
    for (const file of files) {
      const kind = classifyDroppedFile(file.name, file.type);
      if (kind.kind === "other") {
        refused += 1;
        continue;
      }
      let bytes: Uint8Array;
      try {
        bytes = new Uint8Array(await file.arrayBuffer());
      } catch (err) {
        // A folder, or a file the OS will not give up: nothing to import.
        emitError(
          t("exporting.store.read-file-failed", { name: file.name, reason: err instanceof Error ? err.message : String(err) }),
        );
        continue;
      }
      if (kind.kind === "notebook") {
        notes.push({ name: file.name, bytes });
        continue;
      }
      session ??= assetManager.createSession();
      const id = crypto.randomUUID();
      assetManager.putBytes(session, id, kind.mime, bytes, true);
      attachments.push({ id, name: file.name, mime: kind.mime });
    }

    for (const note of await openPickedNotes(notes)) {
      for (const cb of openListeners) cb(note);
    }
    if (session) {
      if (attachments.length > 0 && droppedListeners.size > 0) {
        for (const cb of droppedListeners) cb({ session, files: attachments, x, y });
      } else {
        // Nobody will take them: free the session now rather than leak it.
        assetManager.closeSession(session);
      }
    }
    if (refused > 0) {
      emitDialog("Info", t("exporting.store.drop-refused"));
    }
  }

  /**
   * Best effort: the recent list is a convenience, and a full IndexedDB must
   * not turn a save that already wrote the note into a failure.
   */
  async function recordRecent(path: string) {
    try {
      await baseStore.updateKv<string[]>(KV_RECENT, (prev) =>
        [path, ...(prev ?? []).filter((p) => p !== path)].slice(0, MAX_RECENT),
      );
    } catch {
      // Nothing to report: the note itself was saved.
    }
  }

  function seedSessionFromArchive(
    wasm: CommonWasm,
    bytes: Uint8Array,
    markDirty: boolean,
  ): string {
    const session = assetManager.createSession();
    try {
      const all = JSON.parse(wasm.read_rnpf_all_assets(bytes)) as Record<
        string,
        { mime: string; base64: string }
      >;
      for (const [id, entry] of Object.entries(all)) {
        assetManager.putBytes(session, id, entry.mime, base64ToBytes(entry.base64), markDirty);
      }
      return session;
    } catch (err) {
      assetManager.closeSession(session);
      throw err;
    }
  }

  async function openStoredPath(
    wasm: CommonWasm,
    store: BlobStore,
    path: string,
    markRecent: boolean,
  ): Promise<OpenData | null> {
    const bytes = await store.getNote(path);
    if (!bytes) return null;
    const parsed = JSON.parse(wasm.parse_rnpf(bytes)) as ParsedNotePayload;
    const assets = seedSessionFromArchive(wasm, bytes, false);
    sessionStores.set(assets, store);
    try {
      if (markRecent) await recordRecent(path);
      return {
        note_data: parsed.data,
        path,
        assets,
        is_external: false,
      };
    } catch (err) {
      sessionStores.delete(assets);
      assetManager.closeSession(assets);
      throw err;
    }
  }

  async function resolveLibraryEntries(
    paths: string[],
    pruneMissing: boolean,
  ): Promise<LibraryEntry[]> {
    const res = await resolveActiveStore();
    if (res.kind === "locked") return [];
    const store = res.store;
    try {
      const wasm = await getWasm();
      const out: LibraryEntry[] = [];
      const missing = new Set<string>();
      for (const path of paths) {
        let bytes: Uint8Array | null;
        try {
          bytes = await store.getNote(path);
        } catch (err) {
          // One unreadable file must not hide the rest; only a lost folder permission stops the scan.
          if (isPermissionError(err)) throw err;
          continue;
        }
        if (!bytes) {
          missing.add(path);
          continue;
        }
        try {
          const inspected = JSON.parse(wasm.inspect_rnpf_meta(bytes)) as NoteMetaPayload;
          out.push({
            file: {
              id: inspected.meta.id,
              title: inspected.meta.title,
              folder: inspected.meta.folder,
              path,
              created_at: inspected.meta.created_at,
              edited_at: inspected.meta.edited_at,
              preview: inspected.preview,
              tags: inspected.meta.tags,
              cover_color: inspected.meta.cover?.color ?? null,
              cover_image: inspected.cover_image ?? null,
              cover_title: inspected.meta.cover?.title ?? null,
              cover_subtitle: inspected.meta.cover?.subtitle ?? null,
              cover_icon: inspected.meta.cover?.icon ?? null,
            },
            external: false,
          });
        } catch {
          // Unreadable note: omit from listing, matching desktop.
        }
      }
      // Only prune missing files when using the default store and not switching folders.
      // Remove just the paths found missing: a note opened during this scan stays.
      if (pruneMissing && store === baseStore && missing.size > 0) {
        await baseStore.updateKv<string[]>(KV_RECENT, (cur) =>
          (cur ?? []).filter((p) => !missing.has(p)),
        );
      }
      return out;
    } catch (err) {
      handleStoreError(err);
      return [];
    }
  }

  async function patchMeta(
    path: string,
    patch: { title?: string; folder?: string | null; tags?: string[] },
    what: FailedAction,
  ): Promise<boolean> {
    const store = await requireReadyStore(what);
    if (!store) return false;
    try {
      const bytes = await store.getNote(path);
      if (!bytes) return false;
      const wasm = await getWasm();
      const updated = wasm.update_rnpf_meta(bytes, JSON.stringify(patch));
      await store.putNote(path, updated);
      return true;
    } catch (err) {
      handleStoreError(err);
      emitError(t(FAILED_MESSAGES[what], { reason: err instanceof Error ? err.message : String(err) }));
      return false;
    }
  }

  // The web twin of `set_note_cover`: `update_rnpf_meta` writes the whole note,
  // with a new picture under a fresh id and the old one dropped.
  async function setCover(
    path: string,
    style: CoverStyle,
    picture: CoverPicture,
  ): Promise<boolean> {
    const what = "change-cover";
    const store = await requireReadyStore(what);
    if (!store) return false;
    try {
      const bytes = await store.getNote(path);
      if (!bytes) return false;
      const wasm = await getWasm();
      let image: string | null = null;
      let coverImage: { mime: string; base64: string } | undefined;
      if (picture.kind === "Keep") {
        const inspected = JSON.parse(wasm.inspect_rnpf_meta(bytes)) as NoteMetaPayload;
        image = inspected.meta.cover?.image ?? null;
      } else if (picture.kind === "Replace") {
        const parts = /^data:([^;,]+);base64,(.*)$/s.exec(picture.data_url);
        if (!parts) throw new Error("The picture is not a data URL.");
        image = crypto.randomUUID();
        coverImage = { mime: parts[1], base64: parts[2] };
      }
      // No part set is no cover, as `coverFor` decides on the desktop.
      const cover = { ...style, image };
      const hasPart = Object.values(cover).some((part) => part);
      const patch = JSON.stringify({ cover: hasPart ? cover : null, cover_image: coverImage });
      await store.putNote(path, wasm.update_rnpf_meta(bytes, patch));
      return true;
    } catch (err) {
      handleStoreError(err);
      emitError(t(FAILED_MESSAGES[what], { reason: err instanceof Error ? err.message : String(err) }));
      return false;
    }
  }

  const webCommands = {
    // Lifecycle & desktop-only plumbing (safe no-ops on web).
    ready: async () => {},
    quit: async () => {},
    openInNewWindow: async () => false,
    openLinkedWindow: async () => null,
    leaveLinkedNote: async () => false,
    registerOpenFile: async () => {},
    unregisterOpenFile: async () => {},
    focusFileWindow: async () => false,
    startPresenting: async () => null,
    stopPresenting: async () => {},
    updateSupport: async () => "unsupported" as const,
    listPlugins: async () => [],
    enabledPlugins: async () => [],
    safeMode: async () => false,
    pluginsFolder: async () => null,
    enablePlugin: async () => false,
    disablePlugin: async () => {},
    pluginConsentRequest: async () => null,
    answerPluginConsent: async () => {},
    installPluginDialog: async () => ({
      status: "error" as const,
      error: "Plugins are not supported on web.",
    }),
    installPluginFile: async () => ({
      status: "error" as const,
      error: "Plugins are not supported on web.",
    }),
    getPluginData: async () => null,
    setPluginData: async () => ({
      status: "error" as const,
      error: "Plugins are not supported on web.",
    }),
    uninstallPlugin: async () => ({
      status: "error" as const,
      error: "Plugins are not supported on web.",
    }),
    pluginDetails: async () => null,
    clearPluginData: async () => ({
      status: "error" as const,
      error: "Plugins are not supported on web.",
    }),

    // Defaults & note creation.
    getDefaults: async (): Promise<Defaults> => {
      const wasm = await getWasm();
      return JSON.parse(wasm.defaults_json()) as Defaults;
    },

    newNote: async (): Promise<NoteData> => {
      const wasm = await getWasm();
      return JSON.parse(wasm.new_note_json()) as NoteData;
    },

    // Library index & metadata.
    getNotebooksLocation: async (): Promise<NotebooksLocation> => currentNotebooksLocation(),

    pickNotebooksFolder: async (): Promise<NotebooksFolderSummary | null> => {
      try {
        const handle = await pickDirectory();
        if (!handle) return null;
        pendingFolder = handle;
        return webFolderSummary(handle.name);
      } catch (err) {
        emitError(
          t("exporting.store.open-folder-failed", { reason: err instanceof Error ? err.message : String(err) }),
        );
        return null;
      }
    },

    grantNotebooksAccess: async (): Promise<NotebooksLocation | null> => {
      const saved = await baseStore.getKv<FsDirectoryHandle | null>(KV_NOTEBOOKS_DIR);
      if (!saved) return currentNotebooksLocation();
      const perm = await requestDirectoryPermission(saved);
      if (perm !== "granted") {
        emitError(t("exporting.store.access-denied", { name: saved.name }));
        return null;
      }
      adoptFolder(saved);
      getChannel()?.postMessage({ kind: "folderChanged" });
      return {
        label: saved.name,
        is_custom: true,
        supported: isFsSupported(),
        needs_permission: false,
      };
    },

    inspectNotebooksFolder: async (target: string | null) => ({
      status: "ok" as const,
      data: webFolderSummary(target ?? "Browser storage"),
    }),

    // The browser keeps one folder handle, so Settings shows no folder list here.
    getNotebooksFolders: async () => [],
    forgetNotebooksFolder: async () => ({ status: "ok" as const, data: null }),

    changeNotebooksFolder: async (target: string | null, _transfer: NotebooksTransfer) => {
      try {
        if (target === null) {
          await baseStore.setKv(KV_NOTEBOOKS_DIR, null);
          invalidateFolderCache();
          resolvingStore = Promise.resolve({ kind: "ready", store: baseStore });
          getChannel()?.postMessage({ kind: "folderChanged" });
          return {
            status: "ok" as const,
            data: webChange({ label: "Browser storage", is_custom: false, supported: isFsSupported(), needs_permission: false }),
          };
        }
        const handle = pendingFolder;
        if (!handle || handle.name !== target) {
          return { status: "error" as const, error: t("settings.saving.folder.pick-again") };
        }
        await baseStore.setKv(KV_NOTEBOOKS_DIR, handle);
        adoptFolder(handle);
        pendingFolder = null;
        getChannel()?.postMessage({ kind: "folderChanged" });
        return {
          status: "ok" as const,
          data: webChange({ label: handle.name, is_custom: true, supported: isFsSupported(), needs_permission: false }),
        };
      } catch (err) {
        return { status: "error" as const, error: err instanceof Error ? err.message : String(err) };
      }
    },

    getNotebooks: async (): Promise<Notebooks | null> => {
      try {
        const res = await resolveActiveStore();
        if (res.kind === "locked") {
          return { root: { Folder: { name: "root", content: [] } }, problems: [] };
        }
        const store = res.store;
        const wasm = await getWasm();
        const paths = await store.listNotePaths();
        const files: IndexFile[] = [];
        const problems: FileProblem[] = [];

        for (const path of paths) {
          let bytes: Uint8Array | null;
          try {
            bytes = await store.getNote(path);
          } catch (err) {
            if (isPermissionError(err)) throw err;
            // A file the OS refuses to read (locked, moved mid-scan) is a problem, not a reason to drop the index.
            problems.push({
              path,
              name: path,
              kind: "unreadable",
              detail: err instanceof Error ? err.message : String(err),
            });
            continue;
          }
          if (!bytes) continue;
          try {
            const inspected = JSON.parse(wasm.inspect_rnpf_meta(bytes)) as NoteMetaPayload;
            files.push({
              id: inspected.meta.id,
              title: inspected.meta.title,
              folder: inspected.meta.folder,
              path,
              created_at: inspected.meta.created_at,
              edited_at: inspected.meta.edited_at,
              preview: inspected.preview,
              tags: inspected.meta.tags,
              cover_color: inspected.meta.cover?.color ?? null,
              cover_image: inspected.cover_image ?? null,
              cover_title: inspected.meta.cover?.title ?? null,
              cover_subtitle: inspected.meta.cover?.subtitle ?? null,
              cover_icon: inspected.meta.cover?.icon ?? null,
            });
          } catch {
            const problemJson = wasm.classify_rnpf_error(path, bytes);
            if (problemJson) problems.push(JSON.parse(problemJson) as FileProblem);
          }
        }

        const root = JSON.parse(wasm.organize_index_json(JSON.stringify(files))) as EntryType;
        return { root, problems };
      } catch (err) {
        handleStoreError(err);
        emitError(t("exporting.store.index-failed", { reason: err instanceof Error ? err.message : String(err) }));
        return null;
      }
    },

    getRecentFiles: async (): Promise<LibraryEntry[]> => {
      const res = await resolveActiveStore();
      if (res.kind === "locked") return [];
      const store = res.store;
      try {
        const stored = await baseStore.getKv<string[]>(KV_RECENT);
        if (stored !== null) return resolveLibraryEntries(stored, true);
        // First use: seed from existing library notes ordered by edited_at desc.
        const paths = await store.listNotePaths();
        const entries = await resolveLibraryEntries(paths, false);
        entries.sort((a, b) => Number(b.file.edited_at) - Number(a.file.edited_at));
        const seeded = entries.slice(0, SEED_RECENT);
        await baseStore.setKv(
          KV_RECENT,
          seeded.map((e) => e.file.path),
        );
        return seeded;
      } catch (err) {
        handleStoreError(err);
        return [];
      }
    },

    removeRecentFile: async (path: string) => {
      await baseStore.updateKv<string[]>(KV_RECENT, (prev) => (prev ?? []).filter((p) => p !== path));
    },

    clearRecentFiles: async () => {
      await baseStore.setKv(KV_RECENT, []);
    },

    getPinnedFiles: async (): Promise<LibraryEntry[]> => {
      const pinned = (await baseStore.getKv<string[]>(KV_PINNED)) ?? [];
      return resolveLibraryEntries(pinned, false);
    },

    setPinnedFile: async (path: string, pinned: boolean) => {
      await baseStore.updateKv<string[]>(KV_PINNED, (prev) => {
        const list = prev ?? [];
        return pinned ? (list.includes(path) ? list : [...list, path]) : list.filter((p) => p !== path);
      });
    },

    getFolderOrders: async () => {
      return folderOrderMap(await baseStore.getKv<FolderOrders>(KV_FOLDER_ORDERS));
    },

    setFolderOrder: async (folder: string, paths: string[]) => {
      const wasm = await getWasm();
      const key = wasm.normalize_folder(folder);
      await baseStore.updateKv<FolderOrders>(KV_FOLDER_ORDERS, (prev) => {
        const orders = folderOrderMap(prev);
        if (paths.length === 0) {
          delete orders[key];
        } else {
          orders[key] = paths;
        }
        return orders;
      });
    },

    trashNoteFile: async (path: string): Promise<boolean> => {
      const store = await requireReadyStore("delete-note");
      if (!store) return false;
      try {
        const deleted = await store.deleteNote(path);
        if (!deleted) return false;
        await baseStore.updateKv<string[]>(KV_RECENT, (prev) => (prev ?? []).filter((p) => p !== path));
        await baseStore.updateKv<string[]>(KV_PINNED, (prev) => (prev ?? []).filter((p) => p !== path));
        await baseStore.updateKv<FolderOrders>(KV_FOLDER_ORDERS, (prev) => ordersWithout(prev, path));
        return true;
      } catch (err) {
        handleStoreError(err);
        emitError(t(FAILED_MESSAGES["delete-note"], { reason: err instanceof Error ? err.message : String(err) }));
        return false;
      }
    },

    renameNote: async (path: string, title: string) => {
      const trimmed = title.trim();
      if (!trimmed) return false;
      return patchMeta(path, { title: trimmed }, "rename-note");
    },

    moveNote: (path: string, folder: string | null) =>
      patchMeta(path, { folder }, "move-note"),

    setNoteTags: (path: string, tags: string[]) =>
      patchMeta(path, { tags }, "change-tags"),

    setNoteCover: (path: string, style: CoverStyle, picture: CoverPicture) =>
      setCover(path, style, picture),

    duplicateNote: async (path: string): Promise<string | null> => {
      const store = await requireReadyStore("duplicate-note");
      if (!store) return null;
      try {
        const bytes = await store.getNote(path);
        if (!bytes) return null;
        const wasm = await getWasm();
        const parsed = JSON.parse(wasm.parse_rnpf(bytes)) as ParsedNotePayload;
        const newId = crypto.randomUUID();
        const now = String(Math.floor(Date.now() / 1000));
        parsed.data.meta.id = newId;
        parsed.data.meta.title = `${parsed.data.meta.title} (copy)`;
        parsed.data.meta.created_at = now;
        parsed.data.meta.edited_at = now;
        const copyBytes = wasm.write_rnpf(
          JSON.stringify(parsed.data),
          parsed.preview,
          "{}",
          bytes,
        );
        const target = `${newId}.rnpf`;
        await store.putNote(target, copyBytes);
        return target;
      } catch (err) {
        handleStoreError(err);
        emitError(t(FAILED_MESSAGES["duplicate-note"], { reason: err instanceof Error ? err.message : String(err) }));
        return null;
      }
    },

    renameFolder: async (from: string, to: string, skip: string[]): Promise<number> => {
      const store = await requireReadyStore("rename-folder");
      if (!store) return 0;
      try {
        const wasm = await getWasm();
        const normFrom = wasm.normalize_folder(from);
        const normTo = wasm.normalize_folder(to);
        if (!normFrom || !normTo || normFrom === normTo) return 0;

        const skipSet = new Set(skip);
        const paths = await store.listNotePaths();
        let changed = 0;

        for (const path of paths) {
          if (skipSet.has(path)) continue;
          try {
            const bytes = await store.getNote(path);
            if (!bytes) continue;
            const inspected = JSON.parse(wasm.inspect_rnpf_meta(bytes)) as NoteMetaPayload;
            const folder = inspected.meta.folder;
            if (!folder) continue;
            const nextFolder = rebaseFolderPath(folder, normFrom, normTo);
            if (nextFolder === null) continue;
            const updated = wasm.update_rnpf_meta(bytes, JSON.stringify({ folder: nextFolder }));
            await store.putNote(path, updated);
            changed += 1;
          } catch (err) {
            if (isPermissionError(err)) throw err;
            // Skip damaged or unreadable notes.
          }
        }

        if (changed > 0 || skip.length > 0) {
          await baseStore.updateKv<FolderOrders>(KV_FOLDER_ORDERS, (prev) => {
            const next = folderOrderMap();
            for (const [k, v] of Object.entries(prev ?? {})) {
              next[rebaseFolderPath(k, normFrom, normTo) ?? k] = v;
            }
            return next;
          });
        }

        return changed;
      } catch (err) {
        handleStoreError(err);
        emitError(t(FAILED_MESSAGES["rename-folder"], { reason: err instanceof Error ? err.message : String(err) }));
        return 0;
      }
    },

    isLibraryNote: async () => true,

    searchNotes: async (query: string): Promise<SearchHit[]> => {
      if (!query.trim()) return [];
      const res = await resolveActiveStore();
      if (res.kind === "locked") return [];
      try {
        const wasm = await getWasm();
        const entries = await indexedNotesJson(res.store, wasm);
        return JSON.parse(wasm.search_notes_json(entries, query, 50)) as SearchHit[];
      } catch (err) {
        handleStoreError(err);
        return [];
      }
    },

    noteBacklinks: async (noteId: string): Promise<Backlink[]> => {
      const res = await resolveActiveStore();
      if (res.kind === "locked") return [];
      try {
        const wasm = await getWasm();
        const entries = await indexedNotesJson(res.store, wasm);
        return JSON.parse(wasm.backlinks_json(entries, noteId, 200)) as Backlink[];
      } catch (err) {
        handleStoreError(err);
        return [];
      }
    },

    // Opening & saving notes.
    openNotes: async (paths: string[]): Promise<OpenData[]> => {
      const store = await requireReadyStore("open-notes");
      if (!store) return [];
      const wasm = await getWasm();
      const opened: OpenData[] = [];
      for (const path of paths) {
        try {
          const note = await openStoredPath(wasm, store, path, true);
          if (note) opened.push(note);
        } catch (err) {
          handleStoreError(err);
          emitError(t("exporting.store.open-path-failed", { path, reason: err instanceof Error ? err.message : String(err) }));
        }
      }
      return opened;
    },

    openNotesDialog: async (): Promise<OpenData[]> => openPickedNotes(await pickRnpfFiles()),

    peekNote: async (path: string): Promise<OpenData | null> => {
      const res = await resolveActiveStore();
      if (res.kind === "locked") return null;
      try {
        const wasm = await getWasm();
        return await openStoredPath(wasm, res.store, path, false);
      } catch (err) {
        handleStoreError(err);
        return null;
      }
    },

    saveNote: async (
      assets: string,
      noteData: NoteData,
      path: string,
      preview: string | null,
    ): Promise<boolean> => {
      const targetStore = sessionStores.get(assets) ?? (await requireReadyStore("save-note"));
      if (!targetStore) return false;
      try {
        const wasm = await getWasm();
        const existing = await targetStore.getNote(path);
        const used = usedAssetIds(noteData);
        const assetsJson = assetManager.exportAssetsJson(assets, {
          onlyDirty: existing !== null,
          onlyIds: used,
        });
        const bytes = wasm.write_rnpf(JSON.stringify(noteData), preview, assetsJson, existing);
        await targetStore.putNote(path, bytes);
        sessionStores.set(assets, targetStore);
        assetManager.markSaved(assets, used);
        await recordRecent(path);
        return true;
      } catch (err) {
        handleStoreError(err);
        emitError(t(FAILED_MESSAGES["save-note"], { reason: err instanceof Error ? err.message : String(err) }));
        return false;
      }
    },

    // The web build writes whole notes only and tracks no revision, so a
    // partial save always asks for a whole one. The frontend never calls this
    // on the web: `capabilities.partialSave` is false there.
    saveNotePages: async (): Promise<PagesSaveResult> => ({
      status: "needsFull",
      reason: "UnknownRevision",
    }),

    saveNoteToStorage: async (
      assets: string,
      noteData: NoteData,
      preview: string | null,
    ): Promise<string | null> => {
      if (!isSafeNoteId(noteData.meta.id)) {
        emitError(t("exporting.store.invalid-id"));
        return null;
      }
      const path = `${noteData.meta.id}.rnpf`;
      const ok = await webCommands.saveNote(assets, noteData, path, preview);
      return ok ? path : null;
    },

    saveNoteDialog: async (
      assets: string,
      noteData: NoteData,
      preview: string | null,
    ): Promise<string | null> => {
      if (!isSafeNoteId(noteData.meta.id)) {
        emitError(t("exporting.store.invalid-id"));
        return null;
      }
      // The picker goes first, before any await, while the click's user
      // activation still holds. Cancelling it saves nothing, as on desktop.
      const fileName = `${sanitizeFileName(noteData.meta.title)}.rnpf`;
      const target = await chooseSaveFile(fileName);
      if (target.kind === "cancelled") return null;
      const targetStore = sessionStores.get(assets) ?? (await requireReadyStore("save-note"));
      if (!targetStore) return null;
      const path = `${noteData.meta.id}.rnpf`;
      const used = usedAssetIds(noteData);
      // Built before the library is written, so that a failed library write can still
      // fill the picked file: Chromium creates that file, empty, when the picker is confirmed.
      let bytes: Uint8Array;
      try {
        const wasm = await getWasm();
        const existing = await targetStore.getNote(path);
        const assetsJson = assetManager.exportAssetsJson(assets, {
          onlyDirty: existing !== null,
          onlyIds: used,
        });
        bytes = wasm.write_rnpf(JSON.stringify(noteData), preview, assetsJson, existing);
      } catch (err) {
        handleStoreError(err);
        const reason = err instanceof Error ? err.message : String(err);
        emitError(t(FAILED_MESSAGES["save-note"], { reason }));
        if (target.kind === "file") {
          emitDialog("Warning", t("exporting.store.file-left-empty", { reason }));
        }
        return null;
      }
      try {
        await targetStore.putNote(path, bytes);
        sessionStores.set(assets, targetStore);
        assetManager.markSaved(assets, used);
        await recordRecent(path);
      } catch (err) {
        handleStoreError(err);
        emitError(t(FAILED_MESSAGES["save-note"], { reason: err instanceof Error ? err.message : String(err) }));
        if (target.kind === "file") {
          try {
            await writeFileCopy(target.handle, bytes);
            emitDialog("Warning", t("exporting.store.file-copy-written"));
          } catch (copyErr) {
            const reason = copyErr instanceof Error ? copyErr.message : String(copyErr);
            emitDialog("Warning", t("exporting.store.library-and-file-failed", { reason }));
          }
        }
        return null;
      }
      if (target.kind === "download") {
        triggerDownload(bytes, fileName);
      } else if (target.kind === "file") {
        try {
          await writeFileCopy(target.handle, bytes);
        } catch (err) {
          emitDialog("Warning", fileCopyWarning(err instanceof Error ? err.message : String(err)));
        }
      } else {
        emitDialog("Warning", fileCopyWarning(target.message));
      }
      return path;
    },

    shareNote: async (
      assets: string,
      noteData: NoteData,
      preview: string | null,
      fileName: string,
    ): Promise<string | null> => {
      try {
        const wasm = await getWasm();
        const used = usedAssetIds(noteData);
        const bytes = wasm.write_rnpf(
          JSON.stringify(noteData),
          preview,
          assetManager.exportAssetsJson(assets, { onlyIds: used }),
          null,
        );
        const name = fileName.endsWith(".rnpf") ? fileName : `${fileName}.rnpf`;
        triggerDownload(bytes, name);
        return name;
      } catch (err) {
        emitError(t("exporting.store.share-failed", { reason: err instanceof Error ? err.message : String(err) }));
        return null;
      }
    },

    packNoteBytes: async (assets: string, noteData: NoteData): Promise<string | null> => {
      try {
        const wasm = await getWasm();
        const used = usedAssetIds(noteData);
        const bytes = wasm.write_rnpf(
          JSON.stringify(noteData),
          null,
          assetManager.exportAssetsJson(assets, { onlyIds: used }),
          null,
        );
        return bytesToBase64(bytes);
      } catch {
        return null;
      }
    },

    openEmbeddedNote: async (dataBase64: string): Promise<OpenData | null> => {
      try {
        const wasm = await getWasm();
        const bytes = base64ToBytes(dataBase64);
        const parsed = JSON.parse(wasm.parse_rnpf(bytes)) as ParsedNotePayload;
        parsed.data.meta.id = crypto.randomUUID();
        const assets = seedSessionFromArchive(wasm, bytes, true);
        return {
          note_data: parsed.data,
          path: "",
          assets,
          is_external: true,
        };
      } catch (err) {
        emitError(
          t("exporting.store.embedded-failed", { reason: err instanceof Error ? err.message : String(err) }),
        );
        return null;
      }
    },

    // Attachment sessions.
    addAsset: async (session: string, id: string, dataUrl: string) =>
      assetManager.addDataUrl(session, id, dataUrl),

    copyAssets: async (from: string, to: string, ids: string[]) =>
      assetManager.copyAssets(from, to, ids),

    closeAssetSession: async (session: string) => {
      sessionStores.delete(session);
      assetManager.closeSession(session);
    },

    // Export & clipboard.
    exportFile: async (
      dataBase64: string,
      fileName: string,
      _filterName: string,
      extension: string,
    ): Promise<string | null> => {
      try {
        const bytes = base64ToBytes(dataBase64);
        const name = fileName.endsWith(`.${extension}`) ? fileName : `${fileName}.${extension}`;
        triggerDownload(bytes, name);
        return name;
      } catch (err) {
        emitError(t("exporting.store.export-file-failed", { reason: err instanceof Error ? err.message : String(err) }));
        return null;
      }
    },

    exportFiles: async (files: ExportedFile[]): Promise<string | null> => {
      if (files.length === 0) return null;
      try {
        for (const [i, f] of files.entries()) {
          if (i > 0) await pause(DOWNLOAD_GAP_MS);
          triggerDownload(base64ToBytes(f.data_base64), f.name);
        }
        return files[0].name;
      } catch (err) {
        emitError(t("exporting.store.export-files-failed", { reason: err instanceof Error ? err.message : String(err) }));
        return null;
      }
    },

    copyText: async (text: string) => {
      try {
        await navigator.clipboard.writeText(text);
        return { status: "ok" as const, data: null };
      } catch (e) {
        return { status: "error" as const, error: String(e) };
      }
    },

    copyImage: async (pngBase64: string) => {
      try {
        const bytes = base64ToBytes(pngBase64);
        const copy = new Uint8Array(bytes);
        const blob = new Blob([copy], { type: "image/png" });
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        return { status: "ok" as const, data: null };
      } catch (e) {
        return { status: "error" as const, error: String(e) };
      }
    },

    // Settings & jot notes.
    getSettings: async (): Promise<Settings> => {
      const saved = await baseStore.getKv<Partial<Settings>>(KV_SETTINGS);
      return { ...DEFAULT_SETTINGS, ...migrateLegacySettings(saved ?? {}) };
    },

    setSettings: async (settings: Settings) => {
      await baseStore.setKv(KV_SETTINGS, settings);
      for (const cb of settingsListeners) cb(settings);
      getChannel()?.postMessage({ kind: "settings", payload: settings });
    },

    listJotNotes: async (): Promise<JotNote[]> => {
      return (await baseStore.getKv<JotNote[]>(KV_JOT_NOTES)) ?? [];
    },

    setJotNotes: async (content: JotNote[]) => {
      await baseStore.setKv(KV_JOT_NOTES, content);
    },

    // Version history (not yet persisted on web; safe empty list).
    listVersions: async () => [],
    restoreVersion: async () => false,
    openVersionCopy: async () => null,

    // Collaboration & P2P sharing (lazy-loads `collab-wasm` only on demand).
    collabHostRoom: async () => ({
      status: "error" as const,
      error: t("exporting.collab.web.host"),
    }),
    // Answered without loading collab-wasm: the UI is hidden by `capabilities.collab`.
    collabJoinRoom: async () => ({
      status: "error" as const,
      error: t("exporting.collab.web.join"),
    }),
    collabSendChange: async () => ({ status: "ok" as const, data: null }),
    collabSendPresence: async () => ({ status: "ok" as const, data: null }),
    collabKickPeer: async () => ({
      status: "error" as const,
      error: t("exporting.collab.web.moderation"),
    }),
    collabSetRoomRole: async () => ({
      status: "error" as const,
      error: t("exporting.collab.web.moderation"),
    }),
    collabSetPeerRole: async () => ({
      status: "error" as const,
      error: t("exporting.collab.web.moderation"),
    }),
    collabLeaveRoom: async () => ({ status: "ok" as const, data: null }),
    collabShareNotebook: async () => ({
      status: "error" as const,
      error: t("exporting.collab.web.share"),
    }),
    collabReceiveNotebook: async () => ({
      status: "error" as const,
      error: t("exporting.collab.web.receive"),
    }),
  } satisfies PlatformCommands;

  return {
    capabilities: {
      multiWindow: false,
      presenter: false,
      updater: false,
      plugins: false,
      nativeTitleBar: false,
      revealInFolder: false,
      penWindowDrag: false,
      collab: false,
      versionHistory: false,
      systemTrash: false,
      unloadGuard: true,
      partialSave: false,
    },

    commands: webCommands,

    events: {
      open: async (cb) => {
        openListeners.add(cb);
        return () => {
          openListeners.delete(cb);
        };
      },
      droppedFiles: async (cb) => {
        droppedListeners.add(cb);
        return () => {
          droppedListeners.delete(cb);
        };
      },
      // The drop overlay previews a drag only on desktop, which knows the names
      // before the drop; a browser shows nothing until the files land.
      dragDropFileEvent: noopUnlisten,
      settingsUpdate: async (cb) => {
        getChannel();
        settingsListeners.add(cb);
        return () => {
          settingsListeners.delete(cb);
        };
      },
      dialogEvent: async (cb) => {
        dialogListeners.add(cb);
        return () => {
          dialogListeners.delete(cb);
        };
      },
      pluginsChanged: noopUnlisten,
      pluginInstalled: noopUnlisten,
      presentEnded: noopUnlisten,
      // Only the desktop has several windows to follow a link across.
      goToPage: noopUnlisten,
      // A browser handles a pinch itself, and reports a stylus's buttons and pressure.
      pinchZoom: noopUnlisten,
      stylusState: noopUnlisten,
    },

    channel: {
      label: () => tabLabel,
      listen: async <T = unknown>(event: string, cb: (payload: T) => void) => {
        getChannel();
        let set = channelListeners.get(event);
        if (!set) {
          set = new Set();
          channelListeners.set(event, set);
        }
        const wrapped = cb as (payload: unknown) => void;
        set.add(wrapped);
        return () => {
          set.delete(wrapped);
        };
      },
      emit: async <T = unknown>(event: string, payload?: T) => {
        getChannel()?.postMessage({ kind: "channel", event, payload });
      },
      emitTo: async <T = unknown>(target: string, event: string, payload?: T) => {
        getChannel()?.postMessage({ kind: "channel", event, payload, target });
      },
    },

    window: {
      isMaximized: async () => false,
      onResized: noopUnlisten,
      minimize: async () => {},
      toggleMaximize: async () => {},
      close: async () => {},
      setDecorations: async () => {},
      onCloseRequested: noopUnlisten,
      outerPosition: async () => ({ x: 0, y: 0 }),
      scaleFactor: async () => (typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1),
      setPosition: async () => {},
    },

    assets: {
      assetUrl: (session, id) => assetManager.assetUrl(session, id),
      pluginUrl: () => "",
    },

    shell: {
      openUrl: async (url) => {
        // Only web and mail links: anything else (javascript:, file:, custom schemes) could run or reveal local data.
        const { protocol } = new URL(url);
        if (!ALLOWED_LINK_PROTOCOLS.has(protocol)) {
          throw new Error(`Refusing to open a ${protocol} link.`);
        }
        window.open(url, "_blank", "noopener,noreferrer");
      },
      revealItemInDir: async () => {},
      appVersion: async () => (typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "web"),
    },

    updater: {
      check: async () => null,
      relaunch: async () => {},
    },
  } satisfies PlatformBackend;
}

export const platform: PlatformBackend = createWebBackend();

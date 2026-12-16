import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  base64ToBytes,
  bytesToBase64,
  decodeDataUrl,
  isValidAssetId,
  WebAssetManager,
} from "./webAssets";
import {
  FsAccessBlobStore,
  isSafeNoteFilename,
  type FsDirectoryHandle,
  type FsPermissionState,
} from "./webFsStore";
import { MemoryBlobStore } from "./webStorage";
import { createWebBackend, isSafeNoteId } from "./web";
import type { CommonWasm } from "./webWasm";
import type { CoverStyle, DialogData, DroppedFiles, OpenData } from "#lib/tauri/bindings.ts";

/** A cover style with only a colour: the title, subtitle and icon are none. */
function colorOnly(color: string | null): CoverStyle {
  return { color, title: null, subtitle: null, icon: null };
}

function makeFakeUrls() {
  let seq = 0;
  const live = new Set<string>();
  return {
    live,
    api: {
      createObjectURL: () => {
        const url = `blob:test/${++seq}`;
        live.add(url);
        return url;
      },
      revokeObjectURL: (url: string) => {
        live.delete(url);
      },
    },
  };
}

describe("webAssets", () => {
  it("validates asset ids and round-trips base64 / data URLs", () => {
    expect(isValidAssetId("abc-123")).toBe(true);
    expect(isValidAssetId("../escape")).toBe(false);
    expect(isValidAssetId("")).toBe(false);

    const bytes = new Uint8Array([0, 1, 2, 250, 255]);
    expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes);

    const decoded = decodeDataUrl("data:image/png;base64,aGk=");
    expect(decoded?.mime).toBe("image/png");
    expect(decoded?.bytes).toEqual(new Uint8Array([104, 105]));
    expect(decodeDataUrl("not-a-data-url")).toBeNull();
  });

  it("manages sessions, copies atomically, and revokes object URLs on overwrite and close", () => {
    const urls = makeFakeUrls();
    const mgr = new WebAssetManager(urls.api);
    const s1 = mgr.createSession();
    const s2 = mgr.createSession();

    expect(mgr.addDataUrl(s1, "img-1", "data:image/png;base64,aGk=")).toBe(true);
    const firstUrl = mgr.assetUrl(s1, "img-1");
    expect(firstUrl).toMatch(/^blob:test\//);
    expect(urls.live.has(firstUrl)).toBe(true);

    // Overwriting revokes the previous object URL.
    expect(mgr.addDataUrl(s1, "img-1", "data:image/png;base64,eW8=")).toBe(true);
    expect(urls.live.has(firstUrl)).toBe(false);
    const secondUrl = mgr.assetUrl(s1, "img-1");
    expect(urls.live.has(secondUrl)).toBe(true);

    // Copy fails atomically without mutating `s2` when any id is missing.
    expect(mgr.copyAssets(s1, s2, ["img-1", "missing"])).toBe(false);
    expect(mgr.assetUrl(s2, "img-1")).toBe("");

    expect(mgr.copyAssets(s1, s2, ["img-1"])).toBe(true);
    expect(mgr.assetUrl(s2, "img-1")).not.toBe(secondUrl);

    // Closing revokes only that session's URLs.
    mgr.closeSession(s1);
    expect(mgr.assetUrl(s1, "img-1")).toBe("");
    expect(urls.live.has(secondUrl)).toBe(false);
    expect(urls.live.has(mgr.assetUrl(s2, "img-1"))).toBe(true);
    mgr.closeSession(s2);
    expect(urls.live.size).toBe(0);
  });

  it("serves only raster MIME types as blobs; anything else is an opaque download", () => {
    const types: string[] = [];
    let seq = 0;
    const mgr = new WebAssetManager({
      createObjectURL: (blob) => {
        types.push(blob.type);
        return `blob:test/${++seq}`;
      },
      revokeObjectURL: () => {},
    });
    const s = mgr.createSession();
    mgr.putBytes(s, "a", "image/png", new Uint8Array([1]));
    mgr.putBytes(s, "b", "text/html", new Uint8Array([2]));
    // With no DOM to clean an SVG (node), it is refused and kept as an opaque download.
    mgr.putBytes(s, "c", "image/svg+xml", new Uint8Array([3]));
    expect(types).toEqual(["image/png", "application/octet-stream", "application/octet-stream"]);
    expect(JSON.parse(mgr.exportAssetsJson(s))).toMatchObject({
      b: { mime: "application/octet-stream" },
    });
  });

  it("serves an SVG only as the bytes its cleaner returns, and an uncleanable one as an opaque download", () => {
    const blobs: Array<{ type: string; size: number }> = [];
    let seq = 0;
    const cleanerInputs: string[] = [];
    const mgr = new WebAssetManager(
      {
        createObjectURL: (blob) => {
          blobs.push({ type: blob.type, size: blob.size });
          return `blob:test/${++seq}`;
        },
        revokeObjectURL: () => {},
      },
      (bytes) => {
        const text = new TextDecoder().decode(bytes);
        cleanerInputs.push(text);
        return text.startsWith("<svg") ? new TextEncoder().encode('<svg cleaned="1"/>') : null;
      },
    );
    const s = mgr.createSession();
    const raw = new TextEncoder().encode("<svg><script>alert(1)</script></svg>");
    mgr.putBytes(s, "ok", "image/svg+xml", raw);
    mgr.putBytes(s, "bad", "image/svg+xml", new TextEncoder().encode("not svg"));
    mgr.putBytes(s, "png", "image/png", new Uint8Array([1, 2]));

    expect(cleanerInputs).toEqual(["<svg><script>alert(1)</script></svg>", "not svg"]);
    expect(blobs).toEqual([
      { type: "image/svg+xml", size: '<svg cleaned="1"/>'.length },
      { type: "application/octet-stream", size: "not svg".length },
      { type: "image/png", size: 2 },
    ]);

    // The archive gets what is served: the cleaned SVG, never the original.
    const exported = JSON.parse(mgr.exportAssetsJson(s)) as Record<string, { mime: string; base64: string }>;
    expect(exported.ok.mime).toBe("image/svg+xml");
    expect(new TextDecoder().decode(base64ToBytes(exported.ok.base64))).toBe('<svg cleaned="1"/>');
    expect(exported.bad.mime).toBe("application/octet-stream");
  });

  it("marks assets a save leaves out dirty again, and never replaces an asset the target has", () => {
    const urls = makeFakeUrls();
    const mgr = new WebAssetManager(urls.api);
    const s1 = mgr.createSession();
    const s2 = mgr.createSession();
    mgr.putBytes(s1, "img-1", "image/png", new Uint8Array([1]));
    mgr.markSaved(s1, new Set(["img-1"]));
    expect(JSON.parse(mgr.exportAssetsJson(s1, { onlyDirty: true }))).toEqual({});

    // The block was deleted, so this save's archive leaves img-1 out. Undo
    // brings the block back: img-1 must be exported again on the next save.
    mgr.markSaved(s1, new Set());
    expect(Object.keys(JSON.parse(mgr.exportAssetsJson(s1, { onlyDirty: true })))).toEqual([
      "img-1",
    ]);

    expect(mgr.copyAssets(s1, s2, ["img-1"])).toBe(true);
    const url = mgr.assetUrl(s2, "img-1");
    expect(mgr.copyAssets(s1, s2, ["img-1"])).toBe(true);
    expect(mgr.assetUrl(s2, "img-1")).toBe(url);
    expect(urls.live.has(url)).toBe(true);
  });
});

const wasmBinaryPath = resolve(import.meta.dirname, "wasm/common_wasm_bg.wasm");
const hasWasmBuild = existsSync(wasmBinaryPath);

async function loadTestWasm(): Promise<CommonWasm> {
  const mod = await import("#lib/platform/wasm/common_wasm.js");
  mod.initSync({ module: readFileSync(wasmBinaryPath) });
  return mod;
}

describe.skipIf(!hasWasmBuild)("createWebBackend (real common-wasm)", () => {
  it("creates, saves, reopens, updates metadata, searches, duplicates, and trashes notes", async () => {
    const wasm = await loadTestWasm();
    const store = new MemoryBlobStore();
    const urls = makeFakeUrls();
    const backend = createWebBackend({
      store,
      assets: new WebAssetManager(urls.api),
      getWasm: async () => wasm,
      channelName: null,
    });

    const otherBackend = createWebBackend({
      store,
      getWasm: async () => wasm,
      channelName: null,
    });
    expect(backend.channel.label()).not.toBe(otherBackend.channel.label());

    const errors: string[] = [];
    const unlistenDialog = await backend.events.dialogEvent((d) => errors.push(d.message));

    // Defaults + newNote
    const defaults = await backend.commands.getDefaults();
    expect(defaults.note.meta).toBeDefined();
    const note = await backend.commands.newNote();
    note.meta.title = "Linear Algebra";
    note.meta.folder = "Uni/Maths";
    note.content.pages[0].layers[1].blocks.push({
      type: "Text",
      id: "t1",
      x: 10,
      y: 20,
      width: 200,
      text: "Eigenvalues and eigenvectors",
      font_size: 16,
      color: "#000000",
    });
    note.content.pages[0].layers[1].blocks.push({
      type: "Image",
      id: "i1",
      x: 0,
      y: 0,
      width: 50,
      height: 50,
      asset: "pic-1",
    });

    const session = crypto.randomUUID();
    expect(await backend.commands.addAsset(session, "pic-1", "data:image/png;base64,aGk=")).toBe(
      true,
    );
    const savedPath = await backend.commands.saveNoteToStorage(
      session,
      note,
      "data:image/png;base64,aGk=",
    );
    expect(savedPath).toBe(`${note.meta.id}.rnpf`);

    // Reopen and verify exact `OpenData` shape + attachment URL seeded.
    const [opened] = await backend.commands.openNotes([savedPath!]);
    expect(opened.note_data.meta.title).toBe("Linear Algebra");
    expect(opened.is_external).toBe(false);
    expect(backend.assets.assetUrl(opened.assets, "pic-1")).toMatch(/^blob:test\//);

    // Blank rename is rejected; valid rename trims whitespace.
    expect(await backend.commands.renameNote(savedPath!, "   ")).toBe(false);
    expect(await backend.commands.renameNote(savedPath!, "  Linear Algebra II  ")).toBe(true);
    expect(await backend.commands.setNoteTags(savedPath!, ["#exam", "Exam"])).toBe(true);
    expect(await backend.commands.moveNote(savedPath!, null)).toBe(true);

    let nb = await backend.commands.getNotebooks();
    expect(nb?.problems).toEqual([]);
    expect(nb?.root).toMatchObject({ Folder: { name: "root" } });

    // Folder rename guards empty `to`, avoids prefix collisions, and rebases folderOrders.
    const otherNote = await backend.commands.newNote();
    otherNote.meta.title = "University Guide";
    otherNote.meta.folder = "University";
    const otherPath = await backend.commands.saveNoteToStorage(
      crypto.randomUUID(),
      otherNote,
      null,
    );

    expect(await backend.commands.moveNote(savedPath!, "Uni/Maths")).toBe(true);
    await backend.commands.setFolderOrder("/Uni//Maths/", [savedPath!]);
    expect(await backend.commands.renameFolder("Uni", "", [])).toBe(0);
    expect(await backend.commands.renameFolder("Uni", "College", [])).toBe(1);

    const orders = await backend.commands.getFolderOrders();
    expect(orders["College/Maths"]).toEqual([savedPath]);
    expect(orders["Uni/Maths"]).toBeUndefined();

    const hits = await backend.commands.searchNotes("eigenvectors");
    expect(hits.length).toBe(1);
    expect(hits[0].title).toBe("Linear Algebra II");
    expect(hits[0].folder).toBe("College/Maths");

    // Prefix collision check: "University" must remain untouched.
    const uniHits = await backend.commands.searchNotes("University Guide");
    expect(uniHits[0].folder).toBe("University");
    expect(await backend.commands.trashNoteFile(otherPath!)).toBe(true);

    // Duplicate preserves attachments and gets a fresh id.
    const dupPath = await backend.commands.duplicateNote(savedPath!);
    expect(dupPath).toBeTruthy();
    expect(dupPath).not.toBe(savedPath);
    const dupPeek = await backend.commands.peekNote(dupPath!);
    expect(dupPeek?.note_data.meta.title).toBe("Linear Algebra II (copy)");
    expect(backend.assets.assetUrl(dupPeek!.assets, "pic-1")).toMatch(/^blob:test\//);

    // Pack + openEmbeddedNote round-trip (external unfiled tab with path "").
    const packed = await backend.commands.packNoteBytes(opened.assets, opened.note_data);
    expect(packed).toBeTruthy();
    const embedded = await backend.commands.openEmbeddedNote(packed!);
    expect(embedded?.path).toBe("");
    expect(embedded?.is_external).toBe(true);
    expect(embedded?.note_data.meta.id).not.toBe(opened.note_data.meta.id);
    expect(backend.assets.assetUrl(embedded!.assets, "pic-1")).toMatch(/^blob:test\//);

    // Save error (missing asset) emits a dialogEvent error.
    const brokenNote = await backend.commands.newNote();
    brokenNote.content.pages[0].layers[1].blocks.push({
      type: "Image",
      id: "bad-img",
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      asset: "missing-asset",
    });
    expect(await backend.commands.saveNoteToStorage(crypto.randomUUID(), brokenNote, null)).toBeNull();
    expect(errors.length).toBe(1);
    expect(errors[0]).toContain("Could not save");

    // Corrupt file surfaces in getNotebooks().problems instead of crashing.
    await store.putNote("corrupt.rnpf", new Uint8Array([1, 2, 3, 4]));
    nb = await backend.commands.getNotebooks();
    expect(nb?.problems.length).toBe(1);
    expect(nb?.problems[0].kind).toBe("not_a_note");

    // Pin (`external: false`), recent, settings listener, and trash.
    await backend.commands.setPinnedFile(savedPath!, true);
    const pinned = await backend.commands.getPinnedFiles();
    expect(pinned.map((e) => ({ path: e.file.path, external: e.external }))).toEqual([
      { path: savedPath, external: false },
    ]);
    expect(await backend.commands.trashNoteFile(savedPath!)).toBe(true);
    expect(await backend.commands.getPinnedFiles()).toEqual([]);

    const received: boolean[] = [];
    const unlisten = await backend.events.settingsUpdate((s) => received.push(s.dark_pages));
    const current = await backend.commands.getSettings();
    await backend.commands.setSettings({ ...current, dark_pages: true });
    expect(received).toEqual([true]);
    expect((await backend.commands.getSettings()).dark_pages).toBe(true);
    unlisten();
    unlistenDialog();

    // Clean up sessions -> all object URLs revoked.
    await backend.commands.closeAssetSession(session);
    await backend.commands.closeAssetSession(opened.assets);
    await backend.commands.closeAssetSession(dupPeek!.assets);
    await backend.commands.closeAssetSession(embedded!.assets);
    expect(urls.live.size).toBe(0);
  });

  it("lists the pages that link to a note, as the desktop does", async () => {
    const wasm = await loadTestWasm();
    const store = new MemoryBlobStore();
    const backend = createWebBackend({
      store,
      getWasm: async () => wasm,
      channelName: null,
    });
    const textWithLink = (id: string, link: { id: string; note: string | null; page: string | null; label: string }) => ({
      type: "Text" as const,
      id,
      x: 0,
      y: 0,
      width: 100,
      text: "typed words",
      font_size: 16,
      color: "#000000",
      link,
    });

    const target = await backend.commands.newNote();
    target.meta.title = "Lecture";
    const targetPage = target.content.pages[0].id;
    const targetPath = await backend.commands.saveNoteToStorage(crypto.randomUUID(), target, null);

    const source = await backend.commands.newNote();
    source.meta.title = "Summary";
    const sourcePage = source.content.pages[0].id;
    source.content.pages[0].layers[1].blocks.push(
      textWithLink("t1", { id: "g1", note: target.meta.id, page: targetPage, label: "Lecture" }),
      textWithLink("t2", { id: "g2", note: target.meta.id, page: null, label: "Lecture" }),
      // A link with no note id points at the note it is in.
      textWithLink("t3", { id: "g3", note: null, page: null, label: "This note" }),
    );
    const sourcePath = await backend.commands.saveNoteToStorage(crypto.randomUUID(), source, null);
    expect(targetPath).not.toBeNull();

    const rows = await backend.commands.noteBacklinks(target.meta.id);
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.path === sourcePath && r.note_id === source.meta.id)).toBe(true);
    expect(rows.every((r) => r.title === "Summary" && r.page_id === sourcePage)).toBe(true);
    expect(rows.map((r) => r.target_page)).toEqual(expect.arrayContaining([targetPage, null]));

    // Its own link is a backlink of the source, and nothing else points there.
    const own = await backend.commands.noteBacklinks(source.meta.id);
    expect(own).toHaveLength(1);
    expect(own[0].path).toBe(sourcePath);
    expect(await backend.commands.noteBacklinks("no-such-note")).toEqual([]);
  });

  it("offloads notes to a File System Access directory and handles reload permissions", async () => {
    const wasm = await loadTestWasm();
    const baseStore = new MemoryBlobStore();
    const diskFiles = new Map<string, Uint8Array>();
    let permission: FsPermissionState = "granted";
    let failNextWrite = false;
    let aborted = 0;

    const fakeDir: FsDirectoryHandle = {
      kind: "directory",
      name: "MyNotes",
      async getFileHandle(name, opts) {
        if (!diskFiles.has(name)) {
          if (!opts?.create) {
            const err = new Error("Not found");
            err.name = "NotFoundError";
            throw err;
          }
        }
        return {
          kind: "file",
          name,
          async getFile() {
            const bytes = diskFiles.get(name) ?? new Uint8Array();
            return {
              async arrayBuffer() {
                return bytes.slice().buffer;
              },
            };
          },
          async createWritable() {
            let staged: Uint8Array | null = null;
            return {
              async write(data) {
                if (failNextWrite) {
                  failNextWrite = false;
                  throw new Error("Disk full");
                }
                staged = data instanceof Uint8Array ? new Uint8Array(data) : new Uint8Array();
              },
              async close() {
                if (staged) diskFiles.set(name, staged);
              },
              async abort() {
                aborted += 1;
              },
            };
          },
        };
      },
      async removeEntry(name) {
        diskFiles.delete(name);
      },
      async *entries() {
        for (const name of diskFiles.keys()) {
          yield [name, { kind: "file", name }];
        }
      },
      async queryPermission() {
        return permission;
      },
      async requestPermission() {
        permission = "granted";
        return permission;
      },
    };

    // Filename validation & atomic abort + 0-byte cleanup on brand-new file write failure.
    expect(isSafeNoteFilename("ok-1.rnpf")).toBe(true);
    expect(isSafeNoteFilename("Lecture 1..3.rnpf")).toBe(true);
    expect(isSafeNoteFilename("../evil.rnpf")).toBe(false);
    expect(isSafeNoteFilename("sub/a.rnpf")).toBe(false);
    expect(isSafeNoteFilename("note.txt")).toBe(false);

    const fsStore = new FsAccessBlobStore(fakeDir, baseStore);
    await fsStore.putNote("keep.rnpf", new Uint8Array([1, 2, 3]));
    failNextWrite = true;
    await expect(fsStore.putNote("keep.rnpf", new Uint8Array([9, 9]))).rejects.toThrow("Disk full");
    expect(aborted).toBe(1);
    expect(await fsStore.getNote("keep.rnpf")).toEqual(new Uint8Array([1, 2, 3]));

    failNextWrite = true;
    await expect(fsStore.putNote("brand-new.rnpf", new Uint8Array([7]))).rejects.toThrow(
      "Disk full",
    );
    expect(diskFiles.has("brand-new.rnpf")).toBe(false);
    expect(await fsStore.deleteNote("keep.rnpf")).toBe(true);

    // Pick custom folder -> note writes to OS folder, not IndexedDB baseStore.
    const backend = createWebBackend({
      store: baseStore,
      assets: new WebAssetManager(makeFakeUrls().api),
      getWasm: async () => wasm,
      channelName: null,
      supportsFsAccess: true,
      pickDirectory: async () => fakeDir,
    });

    expect(await backend.commands.getNotebooksLocation()).toEqual({
      label: "Browser storage",
      is_custom: false,
      supported: true,
      needs_permission: false,
    });

    // The browser keeps one folder handle: Settings shows no list of folders.
    expect(await backend.commands.getNotebooksFolders()).toEqual([]);

    // The browser picks, then switches: it never offers to move notebooks.
    const picked = await backend.commands.pickNotebooksFolder();
    expect(picked).toMatchObject({ path: "MyNotes", current_count: 0, relation: "Separate" });
    const changed = await backend.commands.changeNotebooksFolder("MyNotes", "Keep");
    expect(changed).toMatchObject({
      status: "ok",
      data: { location: { label: "MyNotes", is_custom: true, supported: true, needs_permission: false } },
    });

    const note = await backend.commands.newNote();
    note.meta.title = "On Disk";
    const path = await backend.commands.saveNoteToStorage(crypto.randomUUID(), note, null);
    expect(path).toBe(`${note.meta.id}.rnpf`);
    expect(diskFiles.has(path!)).toBe(true);
    expect(await baseStore.getNote(path!)).toBeNull();

    // Simulate reload: browser returns "prompt" until user clicks Grant access.
    permission = "prompt";
    const reloaded = createWebBackend({
      store: baseStore,
      assets: new WebAssetManager(makeFakeUrls().api),
      getWasm: async () => wasm,
      channelName: null,
      supportsFsAccess: true,
      pickDirectory: async () => fakeDir,
    });
    const lockedErrors: string[] = [];
    const unlistenLocked = await reloaded.events.dialogEvent((d) => lockedErrors.push(d.message));

    // While locked: getNotebooks returns empty, recent is NOT pruned, saves are refused (not written to IndexedDB).
    const lockedNb = await reloaded.commands.getNotebooks();
    expect(lockedNb).toEqual({ root: { Folder: { name: "root", content: [] } }, problems: [] });
    expect(await reloaded.commands.getRecentFiles()).toEqual([]);
    const blockedNote = await reloaded.commands.newNote();
    expect(
      await reloaded.commands.saveNoteToStorage(crypto.randomUUID(), blockedNote, null),
    ).toBeNull();
    expect(await baseStore.listNotePaths()).toEqual([]);
    expect(lockedErrors.length).toBe(1);

    expect(await reloaded.commands.getNotebooksLocation()).toEqual({
      label: "MyNotes",
      is_custom: true,
      supported: true,
      needs_permission: true,
    });

    // Grant access -> recent list survived and note opens from disk.
    const granted = await reloaded.commands.grantNotebooksAccess();
    expect(granted?.needs_permission).toBe(false);
    expect((await reloaded.commands.getRecentFiles()).map((r) => r.file.path)).toEqual([path]);
    const [reopened] = await reloaded.commands.openNotes([path!]);
    expect(reopened.note_data.meta.title).toBe("On Disk");

    // Concurrent startup calls with "granted" all resolve to the custom folder (no race).
    const freshGranted = createWebBackend({
      store: baseStore,
      assets: new WebAssetManager(makeFakeUrls().api),
      getWasm: async () => wasm,
      channelName: null,
      supportsFsAccess: true,
      pickDirectory: async () => fakeDir,
    });
    const [rRecent, , rNb] = await Promise.all([
      freshGranted.commands.getRecentFiles(),
      freshGranted.commands.getPinnedFiles(),
      freshGranted.commands.getNotebooks(),
    ]);
    expect(rRecent.map((r) => r.file.path)).toEqual([path]);
    expect(rNb?.root).toMatchObject({ Folder: { name: "root" } });
    if (rNb && "Folder" in rNb.root) {
      expect(rNb.root.Folder.content.length).toBe(1);
    }

    // Resetting switches back to browser storage without deleting disk files,
    // and an already-open tab still saves back to its originating disk store.
    const reset = await reloaded.commands.changeNotebooksFolder(null, "Keep");
    expect(reset).toMatchObject({ status: "ok", data: { location: { is_custom: false } } });
    expect(diskFiles.has(path!)).toBe(true);
    reopened.note_data.meta.title = "Still On Disk";
    expect(
      await reloaded.commands.saveNote(reopened.assets, reopened.note_data, path!, null),
    ).toBe(true);
    expect(await baseStore.getNote(path!)).toBeNull();
    unlistenLocked();
  });
});

/** A directory handle in memory, with switches for permission and failing writes. */
function fakeDirectory(name = "MyNotes") {
  const files = new Map<string, Uint8Array>();
  const state = {
    permission: "granted" as FsPermissionState,
    failWritable: false,
  };
  const dir: FsDirectoryHandle = {
    kind: "directory",
    name,
    async getFileHandle(fileName, opts) {
      if (!files.has(fileName)) {
        if (!opts?.create) {
          const err = new Error("Not found");
          err.name = "NotFoundError";
          throw err;
        }
        // Creating a file is visible at once, as on disk, even if the write fails later.
        files.set(fileName, new Uint8Array());
      }
      return {
        kind: "file",
        name: fileName,
        async getFile() {
          const bytes = files.get(fileName) ?? new Uint8Array();
          return { async arrayBuffer() { return bytes.slice().buffer; } };
        },
        async createWritable() {
          if (state.failWritable) throw new Error("Writable refused");
          let staged: Uint8Array | null = null;
          return {
            async write(data) {
              staged = data instanceof Uint8Array ? new Uint8Array(data) : new Uint8Array();
            },
            async close() {
              if (staged) files.set(fileName, staged);
            },
          };
        },
      };
    },
    async removeEntry(fileName) {
      files.delete(fileName);
    },
    async *entries() {
      for (const n of files.keys()) yield [n, { kind: "file", name: n }];
    },
    async queryPermission() {
      return state.permission;
    },
    async requestPermission() {
      state.permission = "granted";
      return state.permission;
    },
  };
  return { dir, files, state };
}

describe("webFsStore hardening", () => {
  it("refuses file names Windows cannot create, and keeps ordinary names that look alike", () => {
    for (const bad of ["CON.rnpf", "nul.rnpf", "com1.rnpf", "lpt9.x.rnpf", "a:b.rnpf", "a|b.rnpf", "a?.rnpf", "a\u0001.rnpf"]) {
      expect(isSafeNoteFilename(bad), bad).toBe(false);
    }
    expect(isSafeNoteFilename("CONSOLE.rnpf")).toBe(true);
    expect(isSafeNoteFilename("COM10.rnpf")).toBe(true);
  });

  it("leaves no empty file behind when a new note's writable cannot be opened", async () => {
    const fake = fakeDirectory();
    const fsStore = new FsAccessBlobStore(fake.dir, new MemoryBlobStore());
    fake.state.failWritable = true;
    await expect(fsStore.putNote("new.rnpf", new Uint8Array([1]))).rejects.toThrow("Writable refused");
    expect(fake.files.has("new.rnpf")).toBe(false);
  });

  it("validates note ids like the desktop does before they become file names", () => {
    expect(isSafeNoteId("3f2c9a1e-0b7d-4c55-9a7e-1d2f3a4b5c6d")).toBe(true);
    expect(isSafeNoteId("../escape")).toBe(false);
    expect(isSafeNoteId("")).toBe(false);
    expect(isSafeNoteId("a".repeat(129))).toBe(false);
  });
});

describe.skipIf(!hasWasmBuild)("web backend hardening (real common-wasm)", () => {
  it("re-exports an image that an undo brings back after a save had dropped it", async () => {
    const wasm = await loadTestWasm();
    const errors: string[] = [];
    const backend = createWebBackend({
      store: new MemoryBlobStore(),
      assets: new WebAssetManager(makeFakeUrls().api),
      getWasm: async () => wasm,
      channelName: null,
    });
    const unlisten = await backend.events.dialogEvent((d) => errors.push(d.message));

    const note = await backend.commands.newNote();
    const session = crypto.randomUUID();
    const image = { type: "Image" as const, id: "i1", x: 0, y: 0, width: 50, height: 50, asset: "pic-1" };
    await backend.commands.addAsset(session, "pic-1", "data:image/png;base64,aGk=");
    note.content.pages[0].layers[1].blocks.push(image);
    const path = await backend.commands.saveNoteToStorage(session, note, null);

    // Delete the image and save: the archive leaves its asset out.
    note.content.pages[0].layers[1].blocks = [];
    expect(await backend.commands.saveNoteToStorage(session, note, null)).toBe(path);

    // Undo: the block is back, so the next save must write the asset again.
    note.content.pages[0].layers[1].blocks = [image];
    expect(await backend.commands.saveNoteToStorage(session, note, null)).toBe(path);
    expect(errors).toEqual([]);

    const [reopened] = await backend.commands.openNotes([path!]);
    expect(backend.assets.assetUrl(reopened.assets, "pic-1")).toMatch(/^blob:test\//);
    unlisten();
  });

  it("sets, keeps and removes a closed notebook's cover", async () => {
    const wasm = await loadTestWasm();
    const store = new MemoryBlobStore();
    const errors: string[] = [];
    const backend = createWebBackend({
      store,
      assets: new WebAssetManager(makeFakeUrls().api),
      getWasm: async () => wasm,
      channelName: null,
    });
    const unlisten = await backend.events.dialogEvent((d) => errors.push(d.message));
    const note = await backend.commands.newNote();
    const path = (await backend.commands.saveNoteToStorage(crypto.randomUUID(), note, null))!;
    const coverOf = async () => {
      const bytes = (await store.getNote(path))!;
      const listed = JSON.parse(wasm.inspect_rnpf_meta(bytes)) as {
        meta: { cover?: { color?: string | null; image?: string | null } | null };
        cover_image?: string | null;
      };
      return { cover: listed.meta.cover ?? null, image: listed.cover_image ?? null };
    };

    const jpeg = "data:image/jpeg;base64,anBlZw==";
    expect(
      await backend.commands.setNoteCover(path, colorOnly("mauve"), { kind: "Replace", data_url: jpeg }),
    ).toBe(true);
    const set = await coverOf();
    expect(set.cover?.color).toBe("mauve");
    expect(set.image).toBe(jpeg);

    // A colour change keeps the picture.
    expect(await backend.commands.setNoteCover(path, colorOnly("teal"), { kind: "Keep" })).toBe(true);
    const kept = await coverOf();
    expect(kept.cover).toEqual({ color: "teal", image: set.cover?.image });
    expect(kept.image).toBe(jpeg);

    expect(await backend.commands.setNoteCover(path, colorOnly(null), { kind: "Remove" })).toBe(true);
    expect(await coverOf()).toEqual({ cover: null, image: null });
    expect(errors).toEqual([]);

    // A picture the format would not keep is refused, and the note stays.
    const before = await store.getNote(path);
    const svg = "data:image/svg+xml;base64,PHN2Zy8+";
    expect(await backend.commands.setNoteCover(path, colorOnly(null), { kind: "Replace", data_url: svg })).toBe(
      false,
    );
    expect(errors).toHaveLength(1);
    expect(await store.getNote(path)).toEqual(before);
    unlisten();
  });

  it("lists a cover's title, subtitle and icon, and keeps them when only the colour changes", async () => {
    const wasm = await loadTestWasm();
    const backend = createWebBackend({
      store: new MemoryBlobStore(),
      assets: new WebAssetManager(makeFakeUrls().api),
      getWasm: async () => wasm,
      channelName: null,
    });
    const path = (await backend.commands.saveNoteToStorage(
      crypto.randomUUID(),
      await backend.commands.newNote(),
      null,
    ))!;
    const text = { color: null, title: "Physik", subtitle: "Sem 3", icon: "flask" };
    expect(await backend.commands.setNoteCover(path, text, { kind: "Keep" })).toBe(true);
    const [first] = await backend.commands.getRecentFiles();
    expect(first.file).toMatchObject({ cover_title: "Physik", cover_subtitle: "Sem 3", cover_icon: "flask" });

    // The cover dialog sends the text back with the new colour.
    expect(await backend.commands.setNoteCover(path, { ...text, color: "teal" }, { kind: "Keep" })).toBe(true);
    const [second] = await backend.commands.getRecentFiles();
    expect(second.file).toMatchObject({
      cover_color: "teal",
      cover_title: "Physik",
      cover_subtitle: "Sem 3",
      cover_icon: "flask",
    });
  });

  // The cover picture is referred to from meta, not from a page: every
  // write must count it, or the save fails or drops it.
  const jpeg = "data:image/jpeg;base64,anBlZw==";
  const coverImageOf = (wasm: CommonWasm, bytes: Uint8Array) =>
    (JSON.parse(wasm.inspect_rnpf_meta(bytes)) as { cover_image?: string | null }).cover_image ?? null;

  it("saves a cover picture set in an open tab and keeps it on later saves", async () => {
    const wasm = await loadTestWasm();
    const store = new MemoryBlobStore();
    const errors: string[] = [];
    const backend = createWebBackend({
      store,
      assets: new WebAssetManager(makeFakeUrls().api),
      getWasm: async () => wasm,
      channelName: null,
    });
    const unlisten = await backend.events.dialogEvent((d) => errors.push(d.message));
    const path = (await backend.commands.saveNoteToStorage(
      crypto.randomUUID(),
      await backend.commands.newNote(),
      null,
    ))!;

    // As the cover dialog does with an open tab: add the picture to the
    // tab's session, point meta at it, save over the existing file.
    const [tab] = await backend.commands.openNotes([path]);
    expect(await backend.commands.addAsset(tab.assets, "cover-1", jpeg)).toBe(true);
    tab.note_data.meta.cover = { color: "teal", image: "cover-1" };
    expect(await backend.commands.saveNote(tab.assets, tab.note_data, path, null)).toBe(true);
    expect(coverImageOf(wasm, (await store.getNote(path))!)).toBe(jpeg);

    // The next save writes no dirty asset: the picture comes from the file.
    tab.note_data.meta.title = "Renamed";
    expect(await backend.commands.saveNote(tab.assets, tab.note_data, path, null)).toBe(true);
    expect(coverImageOf(wasm, (await store.getNote(path))!)).toBe(jpeg);
    expect(errors).toEqual([]);

    const [reopened] = await backend.commands.openNotes([path]);
    expect(reopened.note_data.meta.cover).toEqual({ color: "teal", image: "cover-1" });
    expect(backend.assets.assetUrl(reopened.assets, "cover-1")).toMatch(/^blob:test\//);
    unlisten();
  });

  it("packs and shares a note whose cover was set while it was closed", async () => {
    const wasm = await loadTestWasm();
    const store = new MemoryBlobStore();
    const errors: string[] = [];
    const backend = createWebBackend({
      store,
      assets: new WebAssetManager(makeFakeUrls().api),
      getWasm: async () => wasm,
      channelName: null,
    });
    const unlisten = await backend.events.dialogEvent((d) => errors.push(d.message));
    const path = (await backend.commands.saveNoteToStorage(
      crypto.randomUUID(),
      await backend.commands.newNote(),
      null,
    ))!;
    expect(
      await backend.commands.setNoteCover(path, colorOnly("mauve"), { kind: "Replace", data_url: jpeg }),
    ).toBe(true);

    // A copy is written with no file to take attachments from: only the
    // tab's session can give it the picture.
    const [tab] = await backend.commands.openNotes([path]);
    const packed = await backend.commands.packNoteBytes(tab.assets, tab.note_data);
    expect(packed).not.toBeNull();
    expect(coverImageOf(wasm, base64ToBytes(packed!))).toBe(jpeg);
    expect(await backend.commands.shareNote(tab.assets, tab.note_data, null, "Copy")).toBe("Copy.rnpf");
    expect(errors).toEqual([]);
    unlisten();
  });

  it("lists the cover in recent files and the notebook index", async () => {
    const wasm = await loadTestWasm();
    const backend = createWebBackend({
      store: new MemoryBlobStore(),
      assets: new WebAssetManager(makeFakeUrls().api),
      getWasm: async () => wasm,
      channelName: null,
    });
    const path = (await backend.commands.saveNoteToStorage(
      crypto.randomUUID(),
      await backend.commands.newNote(),
      null,
    ))!;
    expect(
      await backend.commands.setNoteCover(path, colorOnly("peach"), { kind: "Replace", data_url: jpeg }),
    ).toBe(true);

    const [recent] = await backend.commands.getRecentFiles();
    expect(recent.file).toMatchObject({ cover_color: "peach", cover_image: jpeg });
    const nb = await backend.commands.getNotebooks();
    const listed = nb && "Folder" in nb.root ? nb.root.Folder.content[0] : null;
    expect(listed).toMatchObject({ File: { cover_color: "peach", cover_image: jpeg } });

    // Duplicate copies the source whole, picture included.
    const copy = (await backend.commands.duplicateNote(path))!;
    const [copied] = await backend.commands.openNotes([copy]);
    expect(copied.note_data.meta.cover?.color).toBe("peach");
    expect(backend.assets.assetUrl(copied.assets, copied.note_data.meta.cover!.image!)).toMatch(/^blob:/);
  });

  it("saves a note when the recent list cannot be written", async () => {
    const wasm = await loadTestWasm();
    const store = new MemoryBlobStore();
    store.updateKv = async () => {
      throw new DOMException("Quota exceeded", "QuotaExceededError");
    };
    const errors: string[] = [];
    const backend = createWebBackend({
      store,
      assets: new WebAssetManager(makeFakeUrls().api),
      getWasm: async () => wasm,
      channelName: null,
    });
    const unlisten = await backend.events.dialogEvent((d) => errors.push(d.message));
    const note = await backend.commands.newNote();
    expect(await backend.commands.saveNoteToStorage(crypto.randomUUID(), note, null)).toBe(
      `${note.meta.id}.rnpf`,
    );
    expect(errors).toEqual([]);
    unlisten();
  });

  it("lists the other notes when one file cannot be read, and keeps that file in recents", async () => {
    const wasm = await loadTestWasm();
    const store = new MemoryBlobStore();
    const backend = createWebBackend({
      store,
      assets: new WebAssetManager(makeFakeUrls().api),
      getWasm: async () => wasm,
      channelName: null,
    });
    const note = await backend.commands.newNote();
    note.meta.title = "Readable";
    const goodPath = await backend.commands.saveNoteToStorage(crypto.randomUUID(), note, null);

    const locked = "locked.rnpf";
    await store.putNote(locked, new Uint8Array([1, 2, 3]));
    await store.setKv("recent", [locked, goodPath]);
    const readBytes = store.getNote.bind(store);
    store.getNote = async (path: string) => {
      if (path === locked) throw new DOMException("The file is locked", "NotReadableError");
      return readBytes(path);
    };

    const nb = await backend.commands.getNotebooks();
    expect(nb?.problems).toEqual([
      expect.objectContaining({ path: locked, name: locked, kind: "unreadable" }),
    ]);
    expect(JSON.stringify(nb?.root)).toContain("Readable");

    const recent = await backend.commands.getRecentFiles();
    expect(recent.map((r) => r.file.path)).toEqual([goodPath]);
    expect(await store.getKv<string[]>("recent")).toEqual([locked, goodPath]);
  });

  it("asks the browser again for a notebooks folder that was refused, once access is granted", async () => {
    const wasm = await loadTestWasm();
    const baseStore = new MemoryBlobStore();
    const fake = fakeDirectory();
    const make = () =>
      createWebBackend({
        store: baseStore,
        assets: new WebAssetManager(makeFakeUrls().api),
        getWasm: async () => wasm,
        channelName: null,
        supportsFsAccess: true,
        pickDirectory: async () => fake.dir,
      });

    const picking = make();
    const picked = await picking.commands.pickNotebooksFolder();
    await picking.commands.changeNotebooksFolder(picked!.path, "Keep");
    const note = await make().commands.newNote();
    note.meta.title = "Kept";
    await make().commands.saveNoteToStorage(crypto.randomUUID(), note, null);

    // A later start: the folder is still remembered but needs permission.
    fake.state.permission = "prompt";
    const reloaded = make();
    expect(await reloaded.commands.getNotebooks()).toEqual({
      root: { Folder: { name: "root", content: [] } },
      problems: [],
    });

    fake.state.permission = "granted";
    expect(JSON.stringify((await reloaded.commands.getNotebooks())?.root)).toContain("Kept");
  });

  it("keeps folder orders free of prototype keys and drops a trashed note from them", async () => {
    const wasm = await loadTestWasm();
    const backend = createWebBackend({
      store: new MemoryBlobStore(),
      assets: new WebAssetManager(makeFakeUrls().api),
      getWasm: async () => wasm,
      channelName: null,
    });
    const note = await backend.commands.newNote();
    const path = await backend.commands.saveNoteToStorage(crypto.randomUUID(), note, null);
    await backend.commands.setFolderOrder("Uni", [path!]);
    await backend.commands.setFolderOrder("__proto__", [path!]);

    const orders = await backend.commands.getFolderOrders();
    expect(Object.getPrototypeOf(orders)).toBeNull();
    expect(orders["__proto__"]).toEqual([path]);

    expect(await backend.commands.trashNoteFile(path!)).toBe(true);
    expect(Object.keys(await backend.commands.getFolderOrders())).toEqual([]);
  });

  it("refuses to save a note whose id is not a safe file name", async () => {
    const wasm = await loadTestWasm();
    const errors: string[] = [];
    const backend = createWebBackend({
      store: new MemoryBlobStore(),
      assets: new WebAssetManager(makeFakeUrls().api),
      getWasm: async () => wasm,
      channelName: null,
    });
    const unlisten = await backend.events.dialogEvent((d) => errors.push(d.message));
    const note = await backend.commands.newNote();
    note.meta.id = "../escape";
    expect(await backend.commands.saveNoteToStorage(crypto.randomUUID(), note, null)).toBeNull();
    expect(errors).toEqual(["Could not save the note: its id is not a valid file name."]);
    unlisten();
  });

  it("opens a dropped notebook, stages dropped images, and refuses other files", async () => {
    const wasm = await loadTestWasm();
    // The page's listeners: the backend registers its drop handler on `window` when created.
    const listeners = new Map<string, (e: unknown) => void>();
    const host = globalThis as { window?: unknown };
    const previous = host.window;
    host.window = {
      addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(type, fn),
    };
    try {
      const assets = new WebAssetManager(makeFakeUrls().api, () => null);
      const backend = createWebBackend({
        store: new MemoryBlobStore(),
        assets,
        getWasm: async () => wasm,
        channelName: null,
      });
      const note = await backend.commands.newNote();
      note.meta.title = "Dropped notebook";
      const rnpf = wasm.write_rnpf(JSON.stringify(note), null, "{}", null);

      const opened: OpenData[] = [];
      const dropped: DroppedFiles[] = [];
      const dialogs: DialogData[] = [];
      await backend.events.open((o) => opened.push(o));
      await backend.events.droppedFiles((d) => dropped.push(d));
      await backend.events.dialogEvent((d) => dialogs.push(d));

      let prevented = false;
      listeners.get("drop")!({
        preventDefault: () => {
          prevented = true;
        },
        clientX: 12,
        clientY: 34,
        dataTransfer: {
          types: ["Files"],
          files: [
            new File([new Uint8Array(rnpf)], "Dropped.rnpf"),
            new File([new Uint8Array([137, 80, 78, 71])], "pic.png", { type: "image/png" }),
            new File(["plain text"], "notes.txt", { type: "text/plain" }),
          ],
        },
      });
      await vi.waitFor(() => expect(dialogs).toHaveLength(1));

      expect(prevented).toBe(true);
      expect(opened).toHaveLength(1);
      expect(opened[0]).toMatchObject({ path: "", is_external: true });
      expect(opened[0].note_data.meta.title).toBe("Dropped notebook");

      expect(dropped).toHaveLength(1);
      const [drop] = dropped;
      expect(drop).toMatchObject({ x: 12, y: 34, files: [{ name: "pic.png", mime: "image/png" }] });
      expect(assets.assetUrl(drop.session, drop.files[0].id)).toMatch(/^blob:/);

      expect(dialogs[0]).toMatchObject({
        dialog_type: "Info",
        message: "Only notebooks (.rnpf), images and PDFs can be dropped in the browser.",
      });
      await backend.commands.closeAssetSession(drop.session);
    } finally {
      if (previous === undefined) delete host.window;
      else host.window = previous;
    }
  });

  it("refuses to open links other than web and mail links", async () => {
    const backend = createWebBackend({ store: new MemoryBlobStore(), channelName: null });
    await expect(backend.shell.openUrl("javascript:alert(1)")).rejects.toThrow("Refusing");
    await expect(backend.shell.openUrl("file:///C:/secret.rnpf")).rejects.toThrow("Refusing");
  });

  it("saves an SVG attachment as its cleaned bytes and serves it again after reopening", async () => {
    const wasm = await loadTestWasm();
    const store = new MemoryBlobStore();
    const cleaned = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>');
    const backend = createWebBackend({
      store,
      assets: new WebAssetManager(makeFakeUrls().api, () => cleaned),
      getWasm: async () => wasm,
      channelName: null,
    });
    const note = await backend.commands.newNote();
    const session = crypto.randomUUID();
    const dirty = `data:image/svg+xml;base64,${btoa("<svg><script>alert(1)</script></svg>")}`;
    expect(await backend.commands.addAsset(session, "logo-1", dirty)).toBe(true);
    note.content.pages[0].layers[1].blocks.push({
      type: "Image",
      id: "svg-img",
      x: 0,
      y: 0,
      width: 50,
      height: 50,
      asset: "logo-1",
    });
    const path = await backend.commands.saveNoteToStorage(session, note, null);
    expect(path).toBe(`${note.meta.id}.rnpf`);

    // The file holds the cleaned SVG, not the script it came with.
    const archived = JSON.parse(wasm.read_rnpf_all_assets((await store.getNote(path!))!)) as Record<
      string,
      { mime: string; base64: string }
    >;
    expect(archived["logo-1"].mime).toBe("image/svg+xml");
    expect(base64ToBytes(archived["logo-1"].base64)).toEqual(cleaned);

    const [reopened] = await backend.commands.openNotes([path!]);
    expect(backend.assets.assetUrl(reopened.assets, "logo-1")).toMatch(/^blob:test\//);
    await backend.commands.closeAssetSession(session);
    await backend.commands.closeAssetSession(reopened.assets);
  });
});

describe.skipIf(!hasWasmBuild)("web Save as file copy (real common-wasm)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  // The download fallback needs a DOM; a stub records the anchor clicked.
  function stubDocument() {
    const clicks: Array<{ download: string; href: string }> = [];
    const anchor = {
      href: "",
      download: "",
      style: {},
      click: () => clicks.push({ download: anchor.download, href: anchor.href }),
      remove: () => {},
    };
    vi.stubGlobal("document", {
      createElement: () => anchor,
      body: { appendChild: () => {} },
    });
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:download/1");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    return clicks;
  }

  async function setup() {
    const wasm = await loadTestWasm();
    const store = new MemoryBlobStore();
    // Once `failWasm` is called, the wasm module stops loading, so no notebook can be built.
    let wasmFails = false;
    const backend = createWebBackend({
      store,
      assets: new WebAssetManager(makeFakeUrls().api),
      getWasm: async () => {
        if (wasmFails) throw new Error("wasm unavailable");
        return wasm;
      },
      channelName: null,
    });
    const errors: DialogData[] = [];
    await backend.events.dialogEvent((d) => errors.push(d));
    const note = await backend.commands.newNote();
    note.meta.title = "Linear Algebra";
    return {
      backend,
      store,
      errors,
      note,
      session: crypto.randomUUID(),
      failWasm: () => {
        wasmFails = true;
      },
    };
  }

  it("writes the note bytes to the picked file and does not download", async () => {
    const { backend, store, errors, note, session } = await setup();
    const pickerOptions: unknown[] = [];
    const written: Uint8Array[] = [];
    vi.stubGlobal("showSaveFilePicker", async (options: unknown) => {
      pickerOptions.push(options);
      return {
        createWritable: async () => ({
          write: async (data: Uint8Array) => {
            written.push(data);
          },
          close: async () => {},
        }),
      };
    });
    const clicks = stubDocument();

    const path = await backend.commands.saveNoteDialog(session, note, null);

    expect(path).toBe(`${note.meta.id}.rnpf`);
    expect(pickerOptions).toEqual([
      expect.objectContaining({ suggestedName: "Linear Algebra.rnpf" }),
    ]);
    expect(written).toHaveLength(1);
    expect(written[0]).toEqual(await store.getNote(path!));
    expect(clicks).toEqual([]);
    expect(errors).toEqual([]);
  });

  it("treats a cancelled picker as a cancelled Save as: nothing is stored", async () => {
    const { backend, store, errors, note, session } = await setup();
    vi.stubGlobal("showSaveFilePicker", async () => {
      throw new DOMException("The user aborted a request.", "AbortError");
    });
    const clicks = stubDocument();

    expect(await backend.commands.saveNoteDialog(session, note, null)).toBeNull();

    expect(await store.listNotePaths()).toEqual([]);
    expect(clicks).toEqual([]);
    expect(errors).toEqual([]);
  });

  it("downloads a copy when the browser has no save picker", async () => {
    const { backend, store, errors, note, session } = await setup();
    vi.stubGlobal("showSaveFilePicker", undefined);
    const clicks = stubDocument();

    const path = await backend.commands.saveNoteDialog(session, note, null);

    expect(path).toBe(`${note.meta.id}.rnpf`);
    expect(clicks).toEqual([{ download: "Linear Algebra.rnpf", href: "blob:download/1" }]);
    expect(await store.getNote(path!)).not.toBeNull();
    expect(errors).toEqual([]);
  });

  it("keeps the library copy and warns when the file copy fails", async () => {
    const { backend, store, errors, note, session } = await setup();
    const clicks = stubDocument();

    // A write that fails after the picker chose a file.
    vi.stubGlobal("showSaveFilePicker", async () => ({
      createWritable: async () => ({
        write: async () => {
          throw new Error("disk full");
        },
        close: async () => {},
      }),
    }));
    expect(await backend.commands.saveNoteDialog(session, note, null)).toBe(
      `${note.meta.id}.rnpf`,
    );
    expect(await store.getNote(`${note.meta.id}.rnpf`)).not.toBeNull();

    // A picker that fails to open at all, not a cancel.
    vi.stubGlobal("showSaveFilePicker", async () => {
      throw new TypeError("picker unavailable");
    });
    expect(await backend.commands.saveNoteDialog(session, note, null)).toBe(
      `${note.meta.id}.rnpf`,
    );

    expect(errors.map((e) => [e.dialog_type, e.message])).toEqual([
      [
        "Warning",
        "The notebook was saved in the library, but the file copy could not be written: disk full",
      ],
      [
        "Warning",
        "The notebook was saved in the library, but the file copy could not be written: picker unavailable",
      ],
    ]);
    expect(clicks).toEqual([]);
  });

  it("fills the picked file when the library write fails, and says so", async () => {
    const { backend, store, errors, note, session } = await setup();
    const wasm = await loadTestWasm();
    const written: Uint8Array[] = [];
    vi.stubGlobal("showSaveFilePicker", async () => ({
      createWritable: async () => ({
        write: async (data: Uint8Array) => {
          written.push(data);
        },
        close: async () => {},
      }),
    }));
    stubDocument();
    vi.spyOn(store, "putNote").mockRejectedValueOnce(new Error("quota exceeded"));

    expect(await backend.commands.saveNoteDialog(session, note, null)).toBeNull();

    // The picked file holds the note, not nothing: Chromium created it empty.
    expect(written).toHaveLength(1);
    expect(JSON.parse(wasm.parse_rnpf(written[0])).data.meta.id).toBe(note.meta.id);
    expect(await store.listNotePaths()).toEqual([]);
    expect(errors.map((e) => [e.dialog_type, e.message])).toEqual([
      ["Error", "Could not save the note: quota exceeded"],
      [
        "Warning",
        "The notebook was not saved in the library. A copy was written to the file you chose.",
      ],
    ]);
  });

  it("says the picked file is empty when the notebook cannot be built", async () => {
    const { backend, store, errors, note, session, failWasm } = await setup();
    const written: Uint8Array[] = [];
    vi.stubGlobal("showSaveFilePicker", async () => ({
      createWritable: async () => ({
        write: async (data: Uint8Array) => {
          written.push(data);
        },
        close: async () => {},
      }),
    }));
    stubDocument();
    failWasm();

    expect(await backend.commands.saveNoteDialog(session, note, null)).toBeNull();

    expect(written).toEqual([]);
    expect(await store.listNotePaths()).toEqual([]);
    expect(errors.map((e) => [e.dialog_type, e.message])).toEqual([
      ["Error", "Could not save the note: wasm unavailable"],
      [
        "Warning",
        "The file you chose was left empty, because the notebook could not be built: wasm unavailable",
      ],
    ]);
  });
});

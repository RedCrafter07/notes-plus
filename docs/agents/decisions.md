# Decisions and tech debt

Why the app stays on Tauri, and what is still open.

## Stay on Tauri — do not rewrite in GPUI

Evaluated and rejected (Nov 2026). Reasons, in order of weight:

1. **GPUI has no stylus pressure API.** zed#63250 ("Report stylus pressure on the
   mouse events") has been open and unmerged since Aug 2026; zed#66706 (Wayland
   graphics tablet support) was closed unmerged. The only `pressure` in GPUI
   today is macOS force-touch trackpads. Pressure-sensitive pen input is this
   app's whole premise, and the webview provides it for free on every platform.
2. **Windows is GPUI's youngest backend** (DirectX 11, official around Oct 2025)
   and is generally ranked behind macOS and Linux — and Windows is the primary
   target here.
3. **No mobile story.** `gpui-mobile` is third-party at 0.1.0 and depends on Zed
   crates not published to crates.io. Tauri has first-party iOS/Android, and
   Android icons already exist in `app/src-tauri/icons/android/`.

If rendering performance ever becomes the wall, move **only the canvas** to
WebGPU inside Tauri and keep the Svelte shell. `common/` already isolates the
data model, so that is not a rewrite.

## Tech debt / known issues

Resolved in Nov 2026: the `cleanCache()` page/tab bug, viewport culling, the
manual redraw call sites, `Block` typing, the duplicated tool lists, one command
per setting, the missing format migration, and the `contentManager` ↔
`canvasManager` import cycle. Resolved in Dec 2026: text and images that
could not be rotated (format v9). Still open:

1. **History stores full before/after block arrays** per layer per entry.
   Stroke-level patches would be lighter and would make sync/merge feasible later.
2. **Text layout is measured with canvas `measureText`** and the editing
   `contenteditable` overlay wraps with the browser's own algorithm; they agree
   closely but not perfectly for unusual text.
3. **Every page is still kept in the frontend** as JSON (strokes, text,
   asset ids). Attachments are not, but a note with thousands of strokes per
   page is loaded whole.
4. **Autosave retries a failed save every 1.5 s**, with an error each time,
   until the cause is gone (`editor/autosave.svelte.ts`).
5. **Some read caps have no matching write check**, so a saved note can be
   unreadable:
   - Web: a note whose attachments total more than 256 MiB does not open
     (`MAX_ALL_ASSETS_BYTES` in `common-wasm`).
   - The search `text` entry is read up to 16 MiB. Past that, web drops the
     note from the library; desktop opens it, but search skips it and every
     save is a whole save.
   - Desktop: an attachment over 256 MiB is accepted but never loads, and once
     no page uses it, whole saves of that note fail (`assets.rs`).
6. **A pre-v11 note close to 256 MiB of pages opens but cannot be saved**,
   because migrating it makes its pages a little bigger.
7. **Setting a closed notebook's cover picture rewrites the whole note**
   (`update_meta_with_assets`): pages are read and written again, which is
   slow on a very large note. The author accepted this for an action that
   happens a few times per notebook. A raw-copy variant (every entry except
   `meta`, `assets/index` and the dropped picture) can replace it if needed.

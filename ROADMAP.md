# RedNotes Plus Roadmap

Where the app goes from "works in class" to a notes app you would pick over
OneNote, Notability, or GoodNotes. `docs/agents/` keeps the record of what is
built and why; this file is the plan.

**Current release:** `v0.1.0-alpha.15` · **Next:** `v0.1.0-alpha.16` · **Target:** `v0.1.0` (stable file format + rock-solid lecture workflow on Windows and Linux)

### Legend

| Status | Meaning | Size | Rough effort |
| :--- | :--- | :--- | :--- |
| ✅ | Done | **S** | An evening |
| 🚧 | In progress / partial | **M** | A few days |
| 📋 | Planned | **L** | A week or more |
| 💭 | Maybe / someday | | |

Platform-specific items are tagged **`[Windows]`**, **`[Linux]`**, or **`[Android]`**.
Within each section, items are in suggested order.

---

## At a Glance

| Track / Phase | Status | Summary |
| :--- | :--- | :--- |
| **Windows & Linux Parity** | 🚧 | CI & Linux desktop integration done; WebKitGTK pen/perf, window behaviour & Flatpak remain (need real hardware) |
| **Phase 1 — Feel & Reliability** | ✅ | Eraser, async I/O, lasso perf, window drag, workspace persistence |
| **Phase 2 — Ink Quality** | ✅ | Own outliner & denoising, pressure, shapes, fills, dark paper, rotation, presets *(3 follow-ups)* |
| **Phase 3 — Pages & Organisation** | ✅ | Scroll/Endless pages, overview, sections, templates, clipboard, dashboard *(1 follow-up)* |
| **Phase 4 — Finding Things** | 🚧 | Ctrl+K, search, tags, links between notes with backlinks done; handwriting OCR remains |
| **Phase 5 — Classroom Superpowers** | 🚧 | Multi-window, presenter extras, zoom writing box, rich text, study mode & formulas done; audio, split view, handwriting-to-maths remain |
| **Phase 6 — Your Notes Everywhere** | 🚧 | Version history, vector PDF, GoodNotes import, live collaboration & web build done; safe sync & more importers/exporters remain |
| **Everyday Comfort** | 📋 | Jump back, undo after deleting pages, colour picking, export again |
| **Plugin System** | 🚧 | Runtime, consent, `.rnpp` packages, `note` API, file handlers, host-drawn buttons & plugin management done; export hook & custom UI remain *(postponed past alpha.13)* |
| **Phase 7 — Under the Hood** | 🚧 | Per-page saves & compact ink done; lazy pages, stroke-level patches, raw state, off-main-thread rendering (as needed) |
| **Android Tablets & Phones** | 📋 | Tablets after desktop parity; phones maybe last |

---

## Platforms

| Platform | Priority | Webview | Status |
| :--- | :--- | :--- | :--- |
| **Windows** | Primary | WebView2 (Chromium) | ✅ Daily driver |
| **Linux (X11 & Wayland)** | Primary | WebKitGTK | 🚧 Builds; title bar, MIME/desktop integration & presenter handled |
| **Web (browser)** | Secondary | Any modern browser | ✅ wasm backend, offline via service worker, Docker image; no live sessions |
| **Android tablets** | Next | Android System WebView (Chromium) | 📋 Not started |
| **Android phones** | Maybe | Android System WebView | 💭 Not started |

**Ground rules:**
- **One codebase, no platform forks.** Platform code lives behind small seams (`#[cfg(...)]` in Rust, a `platform` module in the frontend — no scattered `userAgent` checks).
- **Windows and Linux ship together.** Windows-only APIs (handwriting recognition, native pen drag) need a Linux equivalent or graceful fallback.
- **WebKitGTK is the odd one out.** Windows and Android both run Chromium, so web-platform surprises show up on Linux first. Test pen input, performance, and rendering there before calling something done.
- **Android assumes no plain file system.** Notes live in app storage; import/export goes through the system file picker and share sheet.

---

## Platform Track

Runs alongside the feature phases below.

### Windows & Linux Parity

The WebKitGTK items below make up the Linux parity pass. It needs real
hardware (a pen tablet on X11 and Wayland), so it waits until that is at
hand. *(Plugin loading over `rnplugin://` was verified on Fedora in `alpha.8`.)*

- ✅ **CI for both** — GitHub Actions (`ci.yml`, `release.yml`) checks, tests, and builds installers on Windows (NSIS/MSI) and Linux (AppImage, `.deb`, `.rpm`); a web job builds the wasm packages and runs the web build and server tests.
- ✅ **Desktop integration** `[Linux]` — `.rnpf` MIME type (`application/x-rednotes-plus`), `.rnpp` plugin packages (`application/x-rednotes-plus-plugin`, unreleased), `.desktop` metadata, `file://` URI decoding in `handle_args.rs`, and single-instance handoff.
- 🚧 **Pen input on WebKitGTK** `[Linux]` `(M)` — GTK motion compression is off, so a busy app no longer drops pen points *(unreleased)*. *Remaining:* Verify pressure, eraser end, barrel buttons, and `getCoalescedEvents` with a real tablet on X11 and Wayland. Document any WebKitGTK limitations in-app instead of failing silently.
- 🚧 **Rendering performance on WebKitGTK** `[Linux]` `(M)` — Fractional display scaling (125% is drawn at 200%) was the main cause of lag on a KDE Wayland laptop; the README says to use 100% or 200%. *Remaining:* Make 125% usable. Profile a dense page (the "Lag" note) on Linux with and without GPU acceleration; decides how early Phase 7 off-main-thread / WebGPU work is needed.
- 💭 **Lighter effects** `(S)` — A setting that turns off blur behind menus and bars. Measured at about 0.4 ms of GPU time a frame on Intel graphics at 100% scale, so only worth it if a slower device or a 2x screen shows more.
- 📋 **Window behaviour** `[Linux]` `(S)` — Verify custom title bar dragging and resizing under GNOME, KDE, and tiling compositors; pen window drag on Wayland (use compositor `start_dragging`, not cursor polling).
- 📋 **Flatpak** `[Linux]` `(M)` — Single package for all distros; notebooks folder accessed via the file chooser portal or a granted folder.

### Android Tablets *(after desktop parity)*

Tablets come first: students write on them, and the desktop layout mostly fits.

- 📋 **Get it running** `(M)` — `tauri android init`, debug build on a real tablet, and gate desktop-only Rust code behind `cfg(desktop)` (window controls, presenter window, drag-and-drop, single instance, opener).
- 📋 **Storage** `[Android]` `(M)` — Notebooks in app storage; import/export via system file picker and share sheet ("Open with RedNotes" for `.rnpf`, PDF, and `.rnpp` plugin packages). Sync via a chosen folder or an app like Nextcloud.
- 📋 **Lifecycle** `[Android]` `(S)` — Save on pause (Android kills backgrounded apps without warning) and restore open tabs on next start.
- 📋 **Pen & touch** `[Android]` `(M)` — Stylus pressure, S Pen button, palm rejection while hovering/touching, and two-finger gestures that do not fight system edge gestures.
- 📋 **Tablet UI** `(M)` — Larger touch targets where needed, no window controls, toolbar respecting display cutouts and gesture bar, on-screen keyboard not covering active text.
- 📋 **Presenting** `[Android]` `(L)` — External display via a native plugin using Android's `Presentation` API.
- 📋 **Release** `(M)` — Signing, Play Store listing, and an F-Droid build to stay true to free and offline.

### Android Phones *(maybe, last)*

A phone is a different app more than a smaller tablet: mostly reading, quick notes, and board photos.

- 💭 **Phone layout** `(M)` — One panel at a time, compact bottom toolbar, page fitted to width with vertical scrolling.
- 💭 **Capture** `(M)` — Photograph the board or a handout straight onto a page with perspective correction.
- 💭 **Read & find first** `(S)` — Open quickly at the last page, search, and quick jot notes; full editing stays available but secondary.

---

## Active & Upcoming Phases

### Phase 4 — Finding Things 🚧

- ✅ **Quick Open (`Ctrl+K`)** — Fuzzy search over current note's pages/sections, open tabs, all notebooks, and commands (`lib/palette/`).
- ✅ **Tab shortcuts** — `Ctrl+Tab`, `Ctrl+1…9`, `Ctrl+W`, `Ctrl+Shift+T`.
- ✅ **Search across notes & tags** — Full-text search (`common::io::search`, cached in `search.rs`) over titles, folders, tags, page/section names, typed text, and imported PDF text; tag chips on dashboard and in `Ctrl+K`.
- 📋 **Searchable handwriting** `(L)` — Recognise pages in the background and store text in the file so search works everywhere once recognised. One Rust trait, platform-specific backends:
  - `[Windows]` Built-in offline recogniser (`Windows.UI.Input.Inking`).
  - `[Android]` ML Kit Digital Ink Recognition (on-device after one-time model download).
  - `[Linux]` No system recogniser — evaluate a bundled ONNX model in Rust vs. read-only display of text recognised on other devices.
- ✅ **Links between notes** — Link a selection of ink, text or images to a page or a whole notebook ("Link…", "Open link", "Remove link" in the lasso menu); follow it from a button beside the linked group on the page, in this tab, another tab or the window that has the file open. The Links panel in the right bar lists the pages that link here (backlinks, indexed in the search entry) and the links on the current page. *(Unreleased; ships in `alpha.13`.)*

### Phase 5 — Classroom Superpowers 🚧

Features the big apps charge for.

- ✅ **Notes side by side — Step 1: Several windows** — `WindowRegistry`, tab drag-out tear-off, "Move to new window", and synced "Duplicate in new window" with live block-level diff sync.
- ✅ **Presenter extras** — Page-only laser trails, spotlight around the laser tip, and a pauseable/resettable timer in `PresenterBar`; page changes reach the audience as patches.
- 📋 **Audio recording synced to ink** `(L)` — Record a lecture; store stroke timestamps; tap a stroke to jump to that moment and replay the page being written.
- ✅ **Zoom writing box** — Magnified strip docked at the bottom that writes small into a dashed box on the page; drag the box, step it with arrows or "Next line" along the page's ruling, and auto-advance (`ZoomWritingBox.svelte`, `zoomBox.ts`).
- 📋 **Notes side by side — Step 2: Split view in one window** `(L)` — Two editor panes in one window with cross-pane drag-and-drop. Requires per-pane view/editor state instead of singletons.
- ✅ **Study mode** — "Tape" over parts of a page (drag a strip or box, or "Cover with tape" from the lasso) that you tap to reveal in the study tool; every tape is a flashcard reviewed in five Leitner boxes; exports keep tape only on request; remove all tape from a page or a notebook. *(Unreleased; ships in `alpha.13`.)* Later: a cross-notebook due list, SM-2/FSRS, and tape that is not a card.
- ✅ **Rich text** — Bold, italic, underline, strikethrough, inline colour/size/font runs, alignment and offline font presets in a `contenteditable` editor, drawn on canvas, SVG and vector PDF (format v10). Later: lists and headings.
- ✅ **LaTeX blocks** — Formula tool with MathJax typeset to vector shapes in a worker, a symbol palette for pen and touch, formulas inline in text boxes (Alt+=, typed or pasted `$…$`), exported as vector paths. *(Unreleased; ships in `alpha.13`.)*
- 📋 **Handwriting-to-maths** `(L)` — Convert handwritten formulas into LaTeX blocks later.

### Phase 6 — Your Notes Everywhere 🚧

- ✅ **Vector PDF export** — Vector paths, fills, transparency/multiply blend modes, ruling, and selectable text (`vectorPdf.ts` / `pdfWriter.ts`), with raster fallback for non-WinAnsi Unicode text.
- 🚧 **Version history & backups** — Periodic snapshots with configurable retention and restore/open-as-copy are done.
  - *Remaining:* Deduplicate / share attachments across snapshots instead of copying them.
- ✅ **Live collaboration** — Rooms over `iroh` (desktop only) on a `yrs` CRDT: signed deltas, a host-signed policy (view-only or editor rooms, kicks), presence, resync, and attachments shared peer to peer. The web build reads the CRDT but does not join rooms.
- ✅ **Web build** — The same frontend in a browser with a wasm backend (`common-wasm`) and a service worker for offline use, served by a Docker image with channel tags (`edge`, `alpha`, …, `stable`).
- 🚧 **Import from other apps** `(L)` — Plugin-based importers (`api.registerImporter`). First shipped: `.goodnotes` (`plugins/goodnotes/`: ink with pressure, highlighters, shapes, connectors, sticky notes, text with rich text runs, images, RTF text boxes, paper/PDF).
  - *Remaining for GoodNotes:* Stroke width calibration against GoodNotes, rotated shapes, arrowheads.
  - *Future importers:* `.xopp` (Xournal++), Markdown, editable ink extraction from GoodNotes/Notability PDFs.
  - 💭 *OneNote importer* `(L)` — Only a maybe, and needs a sample notebook to work from first. Postponed past `alpha.13`.
- 📋 **Export to other apps** — Plugin-based exporters, once the plugin export hook exists (see [Plugin System](#plugin-system-) Step 3). Postponed past `alpha.13`.
  - 📋 *`.xopp` (Xournal++) exporter* `(M)` — The suggested first export plugin.
  - 📋 *Export to `.goodnotes`* `(L)` — Delayed.
- 📋 **Folder sync that is safe** `(L)` — For OneDrive, Nextcloud, Synology Drive, etc. Watch the notebooks folder (`notify` on Windows/Linux), reload open notes changed on disk, and never silently overwrite: write a conflict copy or merge stroke-by-stroke (enabled by Phase 7 stroke-level patches).
- 📋 **Mobile builds** — See [Android Tablets](#android-tablets-after-desktop-parity) above. iOS/iPadOS is not planned.

### Everyday Comfort 📋

Small things that save a step in class. None of them may interrupt writing: no
dialogs or tips the user did not ask for, and nothing new over the page while
the pen is down.

- 📋 **Jump back** `(S)` — After following a link or jumping from search, Quick Open or the page overview, a small button (and `Alt+Left`) returns to the page and position you were at.
- 📋 **Undo where you deleted** `(S)` — Deleting pages or a section shows a toast with an "Undo" button, for pen and touch users without `Ctrl+Z` at hand.
- 📋 **Pick a colour from the page** `(S)` — An eyedropper in the colour popup that takes the colour of ink, an image or a PDF, to match a diagram or a handout.
- 📋 **Export again** `(S)` — Repeat the last export of this notebook (same pages, format and file) in one step, for handing in a newer version.

---

## Plugin System 🚧

Runtime-loaded plugins (no app recompilation) across Windows, Linux, and Android.
Core hot paths (ink rendering, `.rnpf` I/O, `AssetStore`, tabs, undo/redo) stay
compiled in; plugins talk to a small, versioned facade API.

**Postponed past `alpha.13`:** the remaining plugin work below, and the
plugins that wait on it (GoodNotes export, the OneNote importer, a `.xopp`
exporter; see Phase 6).

- 🚧 **Runtime & trust model** — Plugins live in `<data>/plugins/<id>/` (`manifest.json` + single-file ESM `main.js`), served read-only over `rnplugin://` only when enabled (verified on Windows and Linux/Fedora in `alpha.8`, never in the `audience` window), with explicit hash-bound consent in an isolated consent window and `--safe-mode`. `.rnpp` (*RedNotes Plus Plugin*) packages install from Settings → Plugins, drag-and-drop, double-click / "Open with" or the command line, size-limited and staged, and stay off until confirmed. Settings → Plugins shows what each plugin adds and stores, clears its data and uninstalls it *(unreleased; ships in `alpha.13`)*.
  - *Remaining:* Plugin-bundled `.wasm`.
- ✅ **Step 1 — Unify internal registries** — Single `commandRegistry` (`lib/commands/`) and UI slot registries (`sidebarItems`, `toolbarItems` in `lib/slots/`).
- 🚧 **Step 2 — Versioned `PluginAPI` facade** — Done: the `note` facade (snapshots, undoable `addBlocks`; plugins never see the raw Svelte singletons), scoped `storage` in `plugins/<id>/data.json` via Rust, and tracked registrations removed when a plugin is turned off.
  - *Remaining* `(S)`: Publish types-only `@rednotes-plus/plugin-api`.
- 🚧 **Step 3 — Declarative file handlers** — `api.registerImporter` handles dropped foreign files and "Import…" in sidebar/Quick Open; `fileHandlers` in `manifest.json` add a plugin's extensions to `open_notes_dialog` and route CLI / "Open with" paths (`handle_args.rs`) to its importer.
  - *Remaining* `(M)`: Export handlers (the plugin export hook). A `.xopp` exporter is the suggested first user.
- 🚧 **Step 4 — Two-tier UI extensions** — Never share the host Svelte 5 runtime with external plugins:
  1. ✅ *Declarative descriptors* for host chrome: `registerSidebarItem`, `registerToolbarItem` (drawn by the host, with a puzzle icon) and `notify` toasts.
  2. 📋 *Framework-agnostic `mount(container, ctx) => cleanup`* `(M)` for custom modals (`Overlay.svelte` + `<svelte:boundary>` + `data-ui="true"`) and custom dashboard views (`/plugin/[id]`), styled with Catppuccin CSS custom properties.
- 📋 **Step 5 — Dogfood before locking v1** `(S)` — Build 1–2 real external plugins (e.g. `.xopp` or Markdown importer + a toolbar/sidebar utility) strictly via the public API before freezing `apiVersion: 1`.

---

## Phase 7 — Under the Hood 🚧

Tackle these when a feature or benchmark demands them, not up front.

- ✅ **Per-page saves** — Format v11 stores each page as its own entry with compact delta-encoded ink, and a save writes only the pages that changed (desktop; the web build writes whole notes). *(Unreleased; ships in `alpha.13`.)*
- 📋 **Load pages lazily** `(L)` — Keep only visible pages' blocks in the frontend; needed for very large notes.
- 📋 **Stroke-level history patches** `(M)` — Lighter undo; prerequisite for stroke-by-stroke sync merging.
- 📋 **Raw note state** `(L)` — Replace deep `$state` proxies on block arrays with `$state.raw` (relying on the immutability rule everywhere) to remove proxy overhead permanently.
- ✅ **Cheaper ink** — Outlines go straight into `Path2D`, the live stroke is outlined once a frame, empty layers and an empty selection no longer copy a bitmap on every pan frame, panning past the drawn area redraws only the new strip, and thumbnails use simpler ink *(unreleased)*.
- 📋 **Pan on the compositor** `(M)` — Move the layer canvases with a CSS transform instead of copying the ink bitmap every frame. On a test page this halved the cost of a pan frame (GPU 2.6 → 1.2 ms), at the price of larger canvases in GPU memory. Selection, eraser and zoom need care.
- 💭 **Rendering off the main thread** `(L)` — Measured and set aside for thumbnails and outlines: copying a dense page to a worker costs about as much as it saves, and more energy (see `docs/agents/editor.md`). It pays only if the worker keeps its own copy of the page and draws the ink bitmap (about 230 ms on a dense page). If the live canvas hits a wall, move only the canvas to WebGPU inside Tauri (keeping Canvas 2D as fallback where WebKitGTK lags).

---

## Eventually / Distribution

- 📋 **Update policy for managed machines** `(S)` — Guarantee the app never checks for updates in schools/enterprises: Windows registry (`HKLM\Software\Policies\RedNotes Plus\DisableUpdates = 1`), Linux `/etc/rednotes-plus/policy.json` (`{"disable_updates": true}`), and `REDNOTES_DISABLE_UPDATES=1` on both. Checked in Rust before registering the updater plugin; Settings → About shows *"Updates are managed by your administrator"*.
- 📋 **Windows code signing** — Stop SmartScreen warnings on the Windows installer (evaluate SignPath Foundation, Certum Open Source, or Azure Trusted Signing). Independent of the Tauri updater key.

---

## Completed Phases (1–3)

<details>
<summary><strong>✅ Phase 1 — Feel & Reliability</strong> (Nov 2026) — 1 hardware check remaining</summary>

- ✅ **Eraser**: works outside reactive state, commits on lift, cut pieces preserve shape (`Stroke.smoothed`), whole-stroke mode.
- ✅ **Async backend commands**: non-blocking file I/O with loading spinner on notebook cards.
- ✅ **Lasso**: dedicated selection canvas with CSS-transform drag, linear drop, barrel-button auto-end, even page dimming.
- ✅ **Pen & touch window drag**: `app-region: drag` on Windows; frontend drag on Linux (X11).
- ✅ **Workspace persistence**: tool, colour, size, eraser mode, zoom lock saved per device.
- ✅ **Laser trail**, pen-friendly **`Slider`**, and listener/test housekeeping.
- 🚧 *Follow-up:* Confirm barrel-button lasso and pen window drag on real pen hardware.

</details>

<details>
<summary><strong>✅ Phase 2 — Ink Quality</strong> (Nov 2026) — 3 follow-ups remaining</summary>

- ✅ **Smoother ink** (own variable-width stroke outliner with corner-aware Gaussian denoising of the device-pixel staircase, since `alpha.9`), **pressure** (`pen_pressure` / per-stroke `thinning`), and **fractional stroke widths** (0.5 steps).
- ✅ **Selection transforms**: scale, rotate (handle + two-finger twist), mirror X/Y, restyle width, arrange within layer, rotate text & images, "move from anywhere", touch vs. contain lasso modes, selection hit-testing fixes.
- ✅ **Pen presets**, **hold-to-snap shapes & ruler**, **shape fills** (format v7), **hold-to-switch barrel button** with a configurable double-press (e.g. swap between two tools, undo, hide toolbars).
- ✅ **Dark paper** (OKLab lightness flip + editor-only dark mode) and **right-sized scanned PDFs** (`pdfScale.ts`).
- 🚧 *Follow-up:* Long-press radial context menu at the pen tip.
- 📋 *Follow-up:* **Scribble to delete** `(M)` — Postponed. Scribbling over ink deletes it. The scribble stroke and the deletion it causes must be **separate undo steps**, so undoing the deletion keeps the scribble.
- 📋 *Follow-up:* **Edit shape points** `(L)` — Postponed (a large block). Edit anchor points and handles like the Illustrator Pen tool: shapes first; freehand strokes need curve fitting first.

</details>

<details>
<summary><strong>✅ Phase 3 — Pages & Organisation</strong> (Nov 2026) — 1 follow-up remaining</summary>

- ✅ **Page scale** (smart PDF sizing + "Scale page and content"), **vertical scroll mode** & **Endless** pages.
- ✅ **Page management**: move selection to page, merge pages, copy/cut/paste pages & selections across notebooks, page dates (`Page.created_at`), bookmarks/outline, 9 paper templates (including Cornell, isometric, staff, weekly planner).
- ✅ **Export & sharing**: pick pages / sections / ranges in Export, copy export/selection to clipboard (`arboard`), save external `.rnpf` to library, share clean `.rnpf` copies, embed `.rnpf` inside PDF/PNG/SVG exports.
- ✅ **Dashboard & files**: persisted recent files (including external), pinned notebooks, pointer-based drag-and-drop file browser with folder tree, sorting, and grid/list views.
- ✅ **Drag-and-drop attachments** from file manager (images, PDFs, `.rnpf`).
- 🚧 *Follow-up:* Drag-and-drop directly from a web browser (must keep native handler for files; previous `dragDropEnabled: false` attempt broke Linux drops and hit a `soup3` double-free).

</details>

---

## Releases

Alphas are tagged `v0.1.0-alpha.N` and published as draft pre-releases on GitHub
(`release.yml`). Tag when `main` has something worth testing and installers pass
the smoke test — not by calendar (file format changes or data-loss fixes are a
reason to tag immediately). From `alpha.4` onward, every build opens files from
all earlier releases.

**Release smoke test** *(on installed NSIS / AppImage builds, not `mise run dev`)*:
1. Write with the pen, let autosave run, quit, and reopen.
2. Import a PDF and export (PDF/PNG/SVG).
3. `[Linux]` Check pen pressure and eraser end on WebKitGTK.

**Before tagging a release:**
- Run the release smoke test above on the installed builds.
- Check with a real pen: pressure, eraser end, barrel button, and taps on tape and on link buttons.

### v0.1.0-alpha.14 (planned) 📋

**Priority:**

- ✅ **Export button in the top bar** — Export is a bar button and the last action to collapse; Collaborate moves into More actions (it stays in the bar during a live session).
- ✅ **Pinch to zoom on the touchpad** — Windows (WebView2 pinch zoom is switched back on per window). 📋 Linux (WebKitGTK) is untested.
- ✅ **Languages** — English and German: a typed string catalogue, a Language setting (System, English, Deutsch) and all UI text moved over. Rust-side dialog text and plugin-supplied text stay English.

**Also planned:**

- ✅ **Custom themes** — User-defined colour sets on top of the semantic tokens.
- ✅ **Separator between tab bar / navigation and the content.**
- ✅ **Search button (Ctrl+K) in the sidebar.**
- ✅ **Export name preset** — Choose what the file name is built from (notebook name, page name, …).
- ✅ **Cover switch for export and share** — Include the cover or leave it out (`.rnpf` notebooks).
- ✅ **Sidebar animation** when collapsing and expanding.
- ✅ **Clearer active item in the sidebar** — Restyle the active state.
- ✅ **Plugin list spacing** — The version sits right against the plugin name.
- ✅ **Moving the notes location** — A picker when the folder changes, offering to move or copy the existing files.
- 💭 **OneNote importer plugin** `(L)` — Moved to `alpha.15`: needs sample files (`.one`, `.onepkg`) and a decision on the source format first.

**Open questions:** where collaboration goes once export has its spot; which OneNote format to read (`.one`, `.onepkg`, or the Graph API export).


**Already on `main`:**

- ✅ **Study mode** — Tape tool (drag a strip or a box, or "Cover with tape" from the lasso), the study tool where a tap reveals or covers tape and a drag pans, flashcard review of every tape in five Leitner boxes, an export switch that keeps tape over content, and two commands that remove all tape from a page or a notebook (one undo step each). The study bar's five buttons are icons.
- ✅ **Formulas (LaTeX)** — Formula tool and editor with a live preview, MathJax 4.1.3 typesetting to vector shapes in a worker (glyphs bundled, nothing fetched), a symbol palette with Tab between empty places, "Edit formula" and "Copy LaTeX" in the lasso, and "Insert formula" (Alt+=). Formulas also sit inline in text boxes, and typed or pasted `$…$` turns into one. Drawn on canvas and exported to SVG and vector PDF as paths.
- ✅ **Links between notes** — "Link…", "Open link" and "Remove link" in the lasso menu, a link button beside each linked group on the page, and the Links panel with backlinks. Shared and embedded copies leave out links to other notebooks (a switch, on by default).
- ✅ **Format v11** — Each page is its own entry, saves write only the changed pages, ink is stored compactly (a dense test note's ink shrank from 2.50 to 0.84 MB compressed), and tape, formula and link data are stored. Older files are migrated on read, and a note over the 256 MiB page limit is never saved.
- ✅ **Safer saves** — Notes and versions are replaced atomically: the new file is synced first, and the replace is retried while antivirus or a sync client holds the file.
- ✅ **Live sessions on `rednotes/sync/3`** — Older builds cannot join a room, so they cannot drop the new content.
- ✅ **Plugin management** — `.rnpp` opens by double-click; Settings → Plugins shows what each plugin adds and stores, and can clear its data or uninstall it; installs are size-limited and staged, and crash leftovers are swept at start.
- ✅ **Jot notes revamp** — The list, the jot dialog, the date calendar and the page picker work from the keyboard.
- ✅ **Faster presenting** — Page changes go to the audience as patches (in a debug build, a finished stroke arrives in about 0.1 s instead of 1.7–1.9 s), and the audience backdrop is drawn on the CPU, which stops white flashes on Intel graphics.
- ✅ **Fixes & speed** — Loaded blocks double as their plain copies (heap after the first save of a dense note: 229 → 30 MB), blank thumbnails are never cached or saved, a lasso selection survives a small move, "Show toolbars" sits at the bottom left, and the top-bar icons are one size.
- ✅ **Breaking:** the "Pen / highlighter" double-press action is gone; "Two tools" does the same with any pair, and stored settings are migrated.
- ✅ **Straighten selection** — Level a tilted selection, straighten written lines with a slider, and smooth wobbly lines and shapes (recognised writing is left alone); one undo step per release of a slider.
- ✅ **Notebook covers** — A colour, a 3:4 picture, a title, a subtitle and an icon, set from the library or the notebook settings.
- ✅ **Slimmer top-bar buttons** next to the window controls.
- ✅ **Segmented control** — One shared component for the sidebar and the Export page.
- ✅ **Web build shows its commit.**

**Postponed past this alpha:** plugin work (the export hook, GoodNotes export, a OneNote importer), scribble to delete, editing shape points, and the Linux / WebKitGTK parity pass (needs real hardware). See their phases above.

### Release History

<details>
<summary><strong>✅ v0.1.0-alpha.12</strong> (2026-12-09) — Updater and single instance back</summary>

- Re-enables the updater and the single-instance plugin, which `alpha.11` shipped commented out.

</details>

<details>
<summary><strong>✅ v0.1.0-alpha.11</strong> (2026-12-09) — Live collaboration, web build, Docker image</summary>

- Live collaboration over `iroh` (desktop): a `yrs` CRDT room with signed deltas, a host-signed policy, presence, resync and shared attachments.
- Browser build with a wasm backend and a service worker for offline use, plus a Docker image (stdlib Go server, distroless) with `edge`, `alpha` … `stable` channel tags.
- Shared render caches: one thumbnail queue, a decoded-image LRU, and page asset revisions that repaint only the pages a late attachment touches.
- Export backgrounds (paper, white, colour or transparent) chosen in one place; the GoodNotes importer keeps rich text runs.
- Page rail off by default and on the hand that is not writing; the barrel button double-press can swap between two tools.
- Dialogs go to the window they concern; the active layer is kept per page; the tab bar doubles as the title bar.

</details>

<details>
<summary><strong>✅ v0.1.0-alpha.10</strong> (2026-12-06) — Rich text, custom tooltips, narrow windows</summary>

- Rich text in text boxes: bold, italic, underline, strikethrough, inline colour/size/font, alignment and offline font presets (format v10, no migration needed).
- Custom tooltips for buttons with a title, on mouse/pen hover and keyboard focus.
- Narrow windows: window controls stay inside, Export scrolls, and the page overview sits below the window controls.
- The pen/highlighter double-press switches to the pen when coming from another tool.

</details>

<details>
<summary><strong>✅ v0.1.0-alpha.9</strong> (2026-12-05) — Plugin packages, zoom writing box, new ink outliner</summary>

- Plugin `fileHandlers`, `.rnpp` package installs, the `note` facade and scoped `storage`; the GoodNotes plugin is released as a `.rnpp`.
- Zoom writing box with "Next line" and auto-advance.
- Own stroke outliner with corner-aware denoising, replacing `perfect-freehand`.
- One scrolling Settings page with search; Export and "Share .rnpf…" pick pages from thumbnails.
- Focus mode that hides the toolbars (`Ctrl+Shift+H`) and a configurable barrel-button double-press.
- Development: `[history]` warnings for changes outside an undo step, smoke tests against the running dev app, and a project lint.

</details>

<details>
<summary><strong>✅ v0.1.0-alpha.8</strong> (2026-12-04) — Plugin runtime, GoodNotes importer, CPU ink cache</summary>

- Plugin runtime with isolated hash-bound consent window (`plugins.rs`, `rnplugin://`, `--safe-mode`).
- Unified UI slot registries (`sidebarItems`, `toolbarItems`) for dashboard and editor.
- Importer framework (`api.registerImporter`, "Import…" in sidebar/Quick Open, foreign file drops).
- First external plugin: **GoodNotes (`.goodnotes`) importer** (`plugins/goodnotes/`), attached to releases as a zip.
- CPU-backed ink cache rasterization for faster panning on dense pages.
- Tab bar height polish, notification bell placement without open tabs, and toast action button fix.

</details>

<details>
<summary><strong>✅ v0.1.0-alpha.7</strong> (2026-12-03) — Notifications, unified commands, Linux MIME, updater notes</summary>

- Fixed linked-window save error (`meta.edited_at` Unix timestamp serialization).
- Notification Center & restyled toast popups (50-item history, unread badge, action buttons like "Reveal in folder").
- Updater release notes rendered in Settings → About.
- Version history enable/disable toggle and retention settings in Settings → Saving.
- Linux desktop integration (`.rnpf` MIME type, `.desktop` metadata, `file://` URI handling).
- Unified `commandRegistry` for keyboard shortcuts and Quick Open.
- Fixed page jots popover backdrop blur.

</details>

<details>
<summary><strong>✅ v0.1.0-alpha.6</strong> (2026-12-03) — Vector PDF, multi-window sync, Jot Notes revamp, highlighter blend</summary>

- Fixed stretched scaling preview via direct device-pixel `InkCache.blit`.
- Per-layer isolated highlighter multiply/screen blend across editor, thumbnails, presenter, SVG, and vector PDF.
- Drag/hold reordering for colours and pen presets; customizable width presets per tool.
- Jot Notes revamp: checkboxes, optional due dates, and one-way page references.
- Vector PDF export (`vectorPdf.ts` / `pdfWriter.ts`) and opt-in embedded `.rnpf` data in PDF/PNG/SVG exports.
- Multi-window support (`WindowRegistry`, tab tear-off, synced "Duplicate in new window").
- Presenter extras: page-only laser trails, spotlight, and timer.

</details>

<details>
<summary><strong>✅ v0.1.0-alpha.5</strong> (2026-12-03) — Layers v9, image/PDF crop, rotated text & images, cursor/lasso polish</summary>

- Movable/hideable "Background" and "PDF" layers (`Layer.kind`, format v9) and dedicated "Attachments" layer option.
- Non-destructive image & PDF cropping (`CropDialog.svelte`, format v9).
- Rotated text & images (`rotation`, `flip_x`/`flip_y`) and horizontal/vertical selection mirroring.
- Dual-contrast tool cursor visibility, stroke-edge lasso hit-testing, clear selection on page switch, page rail drawing cooldown.
- Overlay stack (Page setup from Page Overview), higher max stroke widths, pinned popup headers, themed scrollbars, inline layer renaming.

</details>

<details>
<summary><strong>✅ v0.1.0-alpha.4</strong> (2026-12-01) — Legacy alpha.3 import, auto-updater, categorized settings</summary>

- Legacy `alpha.3` `.rnpf` migration reader (`common/src/io/legacy.rs`).
- Ink cache and version history landed.
- Categorized Settings routes (`Ctrl+,`), version/commit debug info in About, and `tauri-plugin-updater` with opt-in auto-checks.
- Selection rotate handle (15° snap) and external edge handles for small selections.

</details>

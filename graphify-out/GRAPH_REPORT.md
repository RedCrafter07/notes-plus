# Graph Report - notes-plus  (2026-12-16)

## Corpus Check
- 602 files · ~698,718 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 17 file(s) not represented in the graph (top: (none) 7, .xml 3, .toml 2)

## Summary
- 7664 nodes · 21361 edges · 231 communities (200 shown, 31 thin omitted)
- Extraction: 95% EXTRACTED · 5% INFERRED · 0% AMBIGUOUS · INFERRED: 982 edges (avg confidence: 0.87)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `aeaf7027`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- registry.ts
- registry.svelte.ts
- LassoManager
- bump.ts
- PageOverview.svelte
- lassoManager.svelte.ts
- scan
- math.ts
- tape.ts
- ruler.ts
- vectorPdf.ts
- notes.rs
- Block
- LassoMenu.svelte
- windows.rs
- Paper.svelte
- CanvasManager
- io/versions.rs
- ColorPicker.svelte
- Toolbar.svelte
- en.ts
- PdfImportDialog.svelte
- bundle
- AppShell.svelte
- handleSave.svelte.ts
- mergeContent.ts
- export/[id]/+page.svelte
- assets.rs
- index.rs
- RnpfError
- Serialize
- settings/+page.svelte
- canvasController
- platform/types.ts
- legacy.rs
- Tabs.svelte
- t
- with
- AssetStore and Attachment Sessions
- index.svelte.ts
- shapes.ts
- PopupManager
- inlineMath.ts
- Meta
- horizontalWheel
- workspace.ts
- commands/mod.rs
- CollabDialog.svelte
- canvasBounds.ts
- app_src_lib_tauri_bindings
- collab.rs
- NotebookDialogs.svelte
- handle_drag_drop.rs
- CropDialog.svelte
- library.rs
- library_state.rs
- archive.rs
- migrate.rs
- TextEditorOverlay.svelte
- releaseNotes.ts
- RedNotes Plus style guide
- HistoryManager
- draw.ts
- GoodNotes Archive Format (.goodnotes)
- binary.ts
- presenter.svelte.ts
- bump.ts
- web.ts
- convert.ts
- StudyReview.svelte
- convert.test.ts
- FileSystemNavigator
- structs/settings.rs
- publish
- pdfWriter.ts
- partial.rs
- editor/svg.ts
- inkColor.ts
- features.ts
- collab_assets.rs
- linkBadges.ts
- driver.rs
- iOS AppIcon Asset Set (Notes+ Red-Orange to Yellow Gradient Diagonal Pencil and Plus Motif)
- readNotebook
- protocol.rs
- scrollLayout.ts
- goodnotes.ts
- mathShape.ts
- leitner.ts
- vitest
- is_valid_asset_id
- app/package.json
- JotPagePicker.svelte
- Notes+ Android Adaptive Launcher Icon Set (Diagonal Yellow-to-Red Pencil with Bottom-Right Orange Plus)
- Notes+ Master Desktop App Icon PNG (Tauri Master Raster)
- common-wasm/src/lib.rs
- main.go
- figures.ts
- present.rs
- commands/versions.rs
- iroh_net.rs
- savePlan.test.ts
- savePlan.test.ts
- importedNote.ts
- importNotebook
- JotStore
- CollabError
- deb
- jobs
- build
- policy.rs
- present/+page.svelte
- collab-wasm/src/lib.rs
- ink.rs
- steps
- scripts
- zoomBox.ts
- doc.rs
- draggable
- env
- with
- lassoManager.svelte.ts
- links.ts
- manifest.json
- fuzzy.ts
- tsconfig.json
- goodnotes/package.json
- PageSettings.svelte
- Tab
- pageDiff.ts
- default.json
- plugin-consent.json
- draft
- LinkedNotesManager
- createWebBackend
- notes
- cover.ts
- tauri.release.conf.json
- build.rs
- Notes Static Monochrome Icon (notes_static.svg)
- ssr
- common
- SvelteKit Root HTML Shell (app.html)
- manifest.rs
- Linux NVIDIA DMABUF Workaround
- RedNotes Plus Overview
- text.ts
- resync.rs
- with
- wire.rs
- CollabManager
- licenses.ts
- plugins.rs
- writing.ts
- images.ts
- webSvg.ts
- room.rs
- RoomShared
- NeedsFull
- webFsStore.ts
- temp
- data.rs
- note.rs
- MathEditor.svelte
- pageAssets.ts
- ScrollPages.svelte
- smooth.ts
- dialog.rs
- lint.ts
- WebAssetManager
- fills.ts
- tauri.ts
- ref_lib
- jot_down.rs
- mathEdit.ts
- AppHandle
- meta.rs
- penButtons.ts
- textBlock.ts
- pageZoomGuard.ts
- thumbQueue.ts
- install_plugin_archive
- topbar.ts
- MemoryBlobStore
- Tooltip.svelte
- TextEditor
- partial_saves_read_back_as_a_full_save_of_the_same_note
- Page
- SegmentedControl.svelte
- App shell
- WasmCollabDoc
- ResultExt
- PageRail.svelte
- unloadGuard.test.ts
- PendingIds
- embedNote.test.ts
- Windows and presenter
- Dev orchestrator (main model)
- webSaveFile.ts
- renderCheck.test.ts
- LaserManager
- install_plugin_archive_into
- .import
- pageRail.ts
- PlatformEvents
- Plugins
- T
- besideBox
- makeApi
- Release Changelog
- details_in
- Dev worker (delegated)
- BarrelDoublePressDetector
- .createWritable
- webDrop.ts
- change_consent_at
- app_src_lib_tauri_bindings_page
- .cleanCache
- Live collaboration
- plugins
- setup
- platform/wasm.d.ts
- Notifications and Popup History
- { capabilities, commands, events, channel, assets, shell, updater }
- rednotes-web-server

## God Nodes (most connected - your core abstractions)
1. `t()` - 286 edges
2. `RnpfError` - 125 edges
3. `vitest` - 123 edges
4. `CanvasManager` - 108 edges
5. `ContentManager` - 103 edges
6. `CollabError` - 95 edges
7. `LassoManager` - 82 edges
8. `RoomShared` - 67 edges
9. `NoteData` - 67 edges
10. `TabManager` - 64 edges

## Surprising Connections (you probably didn't know these)
- `Backlinks` --references--> `noteBacklinks()`  [INFERRED]
  docs/agents/library.md → app/src/lib/editor/links.ts
- `Recent, pinned and external notebooks` --references--> `saveToLibrary()`  [INFERRED]
  docs/agents/library.md → app/src/lib/library/actions.svelte.ts
- `UI/UX issues` --references--> `renderPageChecked()`  [INFERRED]
  docs/agents/app-shell.md → app/src/lib/editor/render/page.ts
- `Reordering by hold` --references--> `HoldReorder`  [INFERRED]
  docs/agents/features.md → app/src/lib/editor/holdReorder.svelte.ts
- `Tier 1 — blockers for real classroom use` --references--> `drawLayer()`  [INFERRED]
  docs/agents/features.md → app/src/lib/editor/render/draw.ts

## Import Cycles
- 1-file cycle: `app/src-tauri/src/commands/library.rs -> app/src-tauri/src/commands/library.rs`
- 1-file cycle: `app/src-tauri/src/commands/data.rs -> app/src-tauri/src/commands/data.rs`
- 1-file cycle: `app/src-tauri/src/commands/library_state.rs -> app/src-tauri/src/commands/library_state.rs`
- 1-file cycle: `common/src/structs/data/meta.rs -> common/src/structs/data/meta.rs`
- 1-file cycle: `app/src-tauri/src/util/paths.rs -> app/src-tauri/src/util/paths.rs`
- 2-file cycle: `app/src-tauri/src/events/mod.rs -> app/src-tauri/src/util/dialog.rs -> app/src-tauri/src/events/mod.rs`
- 2-file cycle: `app/src/lib/collab/collabManager.svelte.ts -> app/src/lib/state/tabManager.svelte.ts -> app/src/lib/collab/collabManager.svelte.ts`
- 2-file cycle: `app/src/lib/editor/state/canvasManager.svelte.ts -> app/src/lib/state/tabManager.svelte.ts -> app/src/lib/editor/state/canvasManager.svelte.ts`
- 2-file cycle: `app/src/lib/editor/state/mathEditor.svelte.ts -> app/src/lib/state/tabManager.svelte.ts -> app/src/lib/editor/state/mathEditor.svelte.ts`
- 2-file cycle: `app/src/lib/state/linkedNotes.svelte.ts -> app/src/lib/state/tabManager.svelte.ts -> app/src/lib/state/linkedNotes.svelte.ts`
- 2-file cycle: `app/src/lib/editor/handleSave.svelte.ts -> app/src/lib/state/linkedNotes.svelte.ts -> app/src/lib/editor/handleSave.svelte.ts`
- 2-file cycle: `app/src/lib/state/contentManager.svelte.ts -> app/src/lib/state/tabManager.svelte.ts -> app/src/lib/state/contentManager.svelte.ts`
- 2-file cycle: `collab/src/iroh_net.rs -> collab/src/room.rs -> collab/src/iroh_net.rs`
- 2-file cycle: `collab/src/doc.rs -> collab/src/lib.rs -> collab/src/doc.rs`
- 2-file cycle: `common/src/structs/data/content.rs -> common/src/structs/data/mod.rs -> common/src/structs/data/content.rs`
- 2-file cycle: `collab/src/lib.rs -> collab/src/wire.rs -> collab/src/lib.rs`
- 2-file cycle: `collab/src/lib.rs -> collab/src/protocol.rs -> collab/src/lib.rs`
- 2-file cycle: `common/src/io/archive.rs -> common/src/structs/data/meta.rs -> common/src/io/archive.rs`
- 2-file cycle: `common/src/io/archive.rs -> common/src/io/migrate.rs -> common/src/io/archive.rs`
- 2-file cycle: `app/src-tauri/src/commands/data.rs -> app/src-tauri/src/commands/library_state.rs -> app/src-tauri/src/commands/data.rs`

## Hyperedges (group relationships)
- **Core Note Storage, State, and Rendering Architecture** — agents_data_model, agents_rnpf_format, agents_asset_store, agents_frontend_state, agents_rendering_pipeline [EXTRACTED 1.00]
- **GoodNotes Binary Encoding Stack** — plugins_goodnotes_format_protobuf_conventions, plugins_goodnotes_format_length_delimited_streams, plugins_goodnotes_format_bv41_lz4_framing, plugins_goodnotes_format_tpl_binary_images [EXTRACTED 1.00]
- **GoodNotes Page Element Kinds** — plugins_goodnotes_format_stroke_element, plugins_goodnotes_format_image_element, plugins_goodnotes_format_shape_textbox_element, plugins_goodnotes_format_connector_element, plugins_goodnotes_format_sticky_note_element, plugins_goodnotes_format_legacy_rtf_textbox [EXTRACTED 1.00]
- **Runtime Plugin and Extension Architecture** — agents_plugin_system, agents_commands_slots_palette, roadmap_plugin_roadmap [EXTRACTED 1.00]
- **Notes+ Android Adaptive Launcher Icon Set (mdpi to xxxhdpi)** — app_src_tauri_icons_android_mipmap_mdpi_ic_launcher_icon, app_src_tauri_icons_android_mipmap_mdpi_ic_launcher_foreground_icon, app_src_tauri_icons_android_mipmap_mdpi_ic_launcher_round_icon, app_src_tauri_icons_android_mipmap_hdpi_ic_launcher_icon, app_src_tauri_icons_android_mipmap_hdpi_ic_launcher_foreground_icon, app_src_tauri_icons_android_mipmap_hdpi_ic_launcher_round_icon, app_src_tauri_icons_android_mipmap_xhdpi_ic_launcher_icon, app_src_tauri_icons_android_mipmap_xhdpi_ic_launcher_foreground_icon, app_src_tauri_icons_android_mipmap_xhdpi_ic_launcher_round_icon, app_src_tauri_icons_android_mipmap_xxhdpi_ic_launcher_icon, app_src_tauri_icons_android_mipmap_xxhdpi_ic_launcher_foreground_icon, app_src_tauri_icons_android_mipmap_xxhdpi_ic_launcher_round_icon, app_src_tauri_icons_android_mipmap_xxxhdpi_ic_launcher_icon, app_src_tauri_icons_android_mipmap_xxxhdpi_ic_launcher_foreground_icon, app_src_tauri_icons_android_mipmap_xxxhdpi_ic_launcher_round_icon [INFERRED 0.95]
- **Android Standard Launcher Icon Density Ladder (mdpi to xxxhdpi)** — app_src_tauri_icons_android_mipmap_mdpi_ic_launcher_icon, app_src_tauri_icons_android_mipmap_hdpi_ic_launcher_icon, app_src_tauri_icons_android_mipmap_xhdpi_ic_launcher_icon, app_src_tauri_icons_android_mipmap_xxhdpi_ic_launcher_icon, app_src_tauri_icons_android_mipmap_xxxhdpi_ic_launcher_icon [INFERRED 0.95]
- **Android Adaptive Foreground Icon Density Ladder (mdpi to xxxhdpi)** — app_src_tauri_icons_android_mipmap_mdpi_ic_launcher_foreground_icon, app_src_tauri_icons_android_mipmap_hdpi_ic_launcher_foreground_icon, app_src_tauri_icons_android_mipmap_xhdpi_ic_launcher_foreground_icon, app_src_tauri_icons_android_mipmap_xxhdpi_ic_launcher_foreground_icon, app_src_tauri_icons_android_mipmap_xxxhdpi_ic_launcher_foreground_icon [INFERRED 0.95]
- **Android Round Launcher Icon Density Ladder (mdpi to xxxhdpi)** — app_src_tauri_icons_android_mipmap_mdpi_ic_launcher_round_icon, app_src_tauri_icons_android_mipmap_hdpi_ic_launcher_round_icon, app_src_tauri_icons_android_mipmap_xhdpi_ic_launcher_round_icon, app_src_tauri_icons_android_mipmap_xxhdpi_ic_launcher_round_icon, app_src_tauri_icons_android_mipmap_xxxhdpi_ic_launcher_round_icon [INFERRED 0.95]
- **Notes+ iOS AppIcon Multi-Resolution Asset Set** — app_src_tauri_icons_ios_appicon_20x20_1x_icon, app_src_tauri_icons_ios_appicon_20x20_2x_1_icon, app_src_tauri_icons_ios_appicon_20x20_2x_icon, app_src_tauri_icons_ios_appicon_20x20_3x_icon, app_src_tauri_icons_ios_appicon_29x29_1x_icon, app_src_tauri_icons_ios_appicon_29x29_2x_1_icon, app_src_tauri_icons_ios_appicon_29x29_2x_icon, app_src_tauri_icons_ios_appicon_29x29_3x_icon, app_src_tauri_icons_ios_appicon_40x40_1x_icon, app_src_tauri_icons_ios_appicon_40x40_2x_1_icon, app_src_tauri_icons_ios_appicon_40x40_2x_icon, app_src_tauri_icons_ios_appicon_40x40_3x_icon, app_src_tauri_icons_ios_appicon_512_2x_icon, app_src_tauri_icons_ios_appicon_60x60_2x_icon, app_src_tauri_icons_ios_appicon_60x60_3x_icon, app_src_tauri_icons_ios_appicon_76x76_1x_icon, app_src_tauri_icons_ios_appicon_76x76_2x_icon, app_src_tauri_icons_ios_appicon_83_5x83_5_2x_icon [INFERRED 0.95]
- **Tauri Desktop Multi-Resolution Icon Set** — app_src_tauri_icons_icon, app_src_tauri_icons_32x32, app_src_tauri_icons_64x64, app_src_tauri_icons_128x128, app_src_tauri_icons_128x128_2x [INFERRED 0.95]
- **Windows Store and AppX Tile Logo Set** — app_src_tauri_icons_icon, app_src_tauri_icons_storelogo, app_src_tauri_icons_square30x30logo, app_src_tauri_icons_square44x44logo, app_src_tauri_icons_square71x71logo, app_src_tauri_icons_square89x89logo, app_src_tauri_icons_square107x107logo, app_src_tauri_icons_square142x142logo, app_src_tauri_icons_square150x150logo, app_src_tauri_icons_square284x284logo, app_src_tauri_icons_square310x310logo [INFERRED 0.95]

## Communities (231 total, 31 thin omitted)

### Community 0 - "registry.ts"
Cohesion: 0.04
Nodes (34): eraser, laser, lasso, math, highlighter, pen, defaultColors(), defaultSizes() (+26 more)

### Community 1 - "registry.svelte.ts"
Cohesion: 0.19
Nodes (9): CommandRegistry, CommandScope, KeyContext, RegisteredCommand, isTypingTarget(), KeyLike, matchesShortcut(), ParsedShortcut (+1 more)

### Community 3 - "bump.ts"
Cohesion: 0.14
Nodes (11): current, edits, esc, files, json, next, repo, tauriConf (+3 more)

### Community 4 - "PageOverview.svelte"
Cohesion: 0.06
Nodes (49): clip, clipLabel, close(), drag, dragged, Drop, drop, editable (+41 more)

### Community 5 - "lassoManager.svelte.ts"
Cohesion: 0.05
Nodes (62): assertNever(), blockBounds(), blockColor(), blockInPolygon(), inside(), boundsCache, boundsOfPoints(), computeBounds() (+54 more)

### Community 6 - "scan"
Cohesion: 0.18
Nodes (12): answer(), answer_plugin_consent(), consent_lock(), enable_plugin(), FileHandler, Found, Manifest, open_consent_window() (+4 more)

### Community 7 - "math.ts"
Cohesion: 0.07
Nodes (42): MathRequest, MathResult, MathWorkerMessage, arm(), cache, failureText(), getMathShape(), Job (+34 more)

### Community 8 - "tape.ts"
Cohesion: 0.08
Nodes (37): COVER_PAD, coverTape(), makeTape(), pageTapes(), removeTapesFromLayers(), removeTapesFromPages(), TAPE_COLORS, TAPE_MIN_LENGTH (+29 more)

### Community 9 - "ruler.ts"
Cohesion: 0.08
Nodes (31): on(), along(), EDGE_MARGIN, EdgeLine, grid, GRIDS, gridStep(), hitRuler() (+23 more)

### Community 10 - "vectorPdf.ts"
Cohesion: 0.07
Nodes (60): {
    color,
    scale,
    pattern,
  }, guides, id, tile, rotatedCorners(), uncroppedRect(), buildVectorPdfPage(), drawBlockPdf() (+52 more)

### Community 11 - "notes.rs"
Cohesion: 0.08
Nodes (50): RemoteUpdatePayload, add_asset(), AppSteps, close_asset_session(), copy_assets(), Counting, is_library_note(), new_note() (+42 more)

### Community 12 - "Block"
Cohesion: 0.05
Nodes (52): text_block(), run(), A4_HEIGHT, A4_WIDTH, a_page_uses_each_image_asset_once_and_ignores_text(), a_page_without_attachments_uses_none(), a_pdf_background_is_used_too(), BackgroundPattern (+44 more)

### Community 13 - "LassoMenu.svelte"
Cohesion: 0.03
Nodes (63): Arrange, arrange(), blocks, arrangeItems(), arrangeOpen, barCovers, barFade, below (+55 more)

### Community 14 - "windows.rs"
Cohesion: 0.08
Nodes (28): focus_file_window(), leave_linked_note(), open_in_new_window(), open_linked_window(), quit(), ready(), register_open_file(), unregister_open_file() (+20 more)

### Community 15 - "Paper.svelte"
Cohesion: 0.05
Nodes (46): calendarEl, commitTime(), days, hours, id, minutes, month, monthFormat (+38 more)

### Community 17 - "io/versions.rs"
Cohesion: 0.05
Nodes (59): a_conflict_that_never_clears_gives_up_and_keeps_the_target(), a_failed_rename_keeps_the_target_and_removes_the_temp_file(), a_failed_sync_never_renames_and_removes_the_temp_file(), a_lock_released_after_one_wait_lets_the_replace_succeed(), a_missing_temp_file_is_an_error_and_the_target_stays(), a_sharing_conflict_is_retried_with_the_backoff_until_it_passes(), a_target_held_open_keeps_its_content_and_the_temp_file_is_removed(), atomic_replace() (+51 more)

### Community 18 - "ColorPicker.svelte"
Cohesion: 0.07
Nodes (40): commit(), h, hexInput, hueColor, onHexBlur(), onHexInput(), onSvDown(), onSvMove() (+32 more)

### Community 19 - "Toolbar.svelte"
Cohesion: 0.04
Nodes (73): CommandIcon, saveCustom(), isCurrentPreset(), MAX_PRESETS, moveItem(), presetDot(), red, withoutPreset() (+65 more)

### Community 20 - "en.ts"
Cohesion: 0.09
Nodes (32): common, de, editor, exporting, library, misc, pages, settings (+24 more)

### Community 21 - "PdfImportDialog.svelte"
Cohesion: 0.07
Nodes (38): typeShareRange(), formatPageRanges(), parsePageRanges(), PdfDestination, applyRange(), at, chosen, count (+30 more)

### Community 22 - "bundle"
Cohesion: 0.05
Nodes (39): app, security, windows, build, beforeBuildCommand, beforeDevCommand, devUrl, frontendDist (+31 more)

### Community 23 - "AppShell.svelte"
Cohesion: 0.04
Nodes (90): COLLAB_OVERLAY, editable(), insertFormula(), openSettingsSection(), registerBuiltinCommands(), TOOL_KEYS, CommandDef, commandRegistry (+82 more)

### Community 24 - "handleSave.svelte.ts"
Cohesion: 0.12
Nodes (18): quit(), useAutosave(), checkSaveGuard(), handleSave(), keepSaved(), LINKED_NEW_NOTE, plainOf(), preview() (+10 more)

### Community 25 - "mergeContent.ts"
Cohesion: 0.12
Nodes (21): LayerUpdate, MergedPages, mergeNotePages(), mergeBlocks(), mergePage(), storedBlock(), MergeOptions, NONE (+13 more)

### Community 26 - "export/[id]/+page.svelte"
Cohesion: 0.03
Nodes (84): canCopy(), canvasBytes(), copyExport(), copySelectionImage(), embeddedAssets(), exportBackground(), ExportFormat, ExportMode (+76 more)

### Community 27 - "assets.rs"
Cohesion: 0.11
Nodes (30): a_closed_session_stores_nothing_and_ids_are_checked_first(), a_fetched_attachment_is_held_served_and_saved_like_an_added_one(), a_fetched_attachment_over_the_cap_is_refused_and_writes_nothing(), a_held_attachment_keeps_its_bytes_when_a_peer_sends_others(), a_partial_save_is_not_merged_into_a_file_saved_since_it_was_read(), a_partial_save_keeps_the_attachments_it_drops_for_undo(), a_partial_save_needs_a_full_save_without_a_revision_for_the_file(), a_partial_save_of_an_opened_note_reads_back_as_the_whole_note() (+22 more)

### Community 28 - "index.rs"
Cohesion: 0.09
Nodes (28): a_cover_is_listed_and_a_bad_picture_never_hides_the_note(), a_damaged_page_is_classified_as_damaged(), a_listing_carries_the_cover_text_and_icon(), a_v11_note_is_indexed_and_a_damaged_one_fails_only_on_open(), build_index(), classifies_problems(), classify(), detail() (+20 more)

### Community 29 - "RnpfError"
Cohesion: 0.08
Nodes (38): AssetBytes, AssetSources, AssetSources<'a>, .NONE, copy_raw_entry(), damaged_io(), decode_data_url(), decode_raw_zstd() (+30 more)

### Community 30 - "Serialize"
Cohesion: 0.08
Nodes (23): get_defaults(), export_file(), export_files(), ExportedFile, finds_a_free_name(), free_path(), is_windows_reserved(), sanitize() (+15 more)

### Community 31 - "settings/+page.svelte"
Cohesion: 0.03
Nodes (64): copied, copy(), details, {
    error,
    reset,
    where,
  }, message, cleanCommit, copied, copy() (+56 more)

### Community 32 - "canvasController"
Cohesion: 0.20
Nodes (22): canvasController(), callHandler(), cancelInk(), endInk(), gestureNow(), inkDone(), inkMove(), isUIEvent() (+14 more)

### Community 33 - "platform/types.ts"
Cohesion: 0.06
Nodes (8): PlatformAssets, PlatformCapabilities, PlatformChannel, PlatformCommands, PlatformShell, PlatformUpdater, PlatformWindow, UpdateDownloadEvent

### Community 34 - "legacy.rs"
Cohesion: 0.10
Nodes (30): sync_file(), a_declared_length_is_not_allocated_before_the_bytes_arrive(), backup_path(), checks_only_the_header_for_legacy_files(), convert(), gives_empty_notes_a_page_and_layer(), has_legacy_header(), leaves_other_files_alone() (+22 more)

### Community 35 - "Tabs.svelte"
Cohesion: 0.03
Nodes (64): h, left, menu, panel, top, w, compact, contentLayerCount (+56 more)

### Community 36 - "t"
Cohesion: 0.03
Nodes (44): choosePicture(), encodePicture(), hintFor(), showPressure, showStylus, asking, busy, clearData() (+36 more)

### Community 37 - "with"
Cohesion: 0.05
Nodes (45): name, runs-on, steps, strategy, concurrency, cancel-in-progress, group, CGO_ENABLED (+37 more)

### Community 38 - "AssetStore and Attachment Sessions"
Cohesion: 0.08
Nodes (28): AssetStore and Attachment Sessions, Auto-Updater, Command Registry, UI Slots, and Quick Open, NoteData Data Model, Embedded Notebooks in Exports, Frontend State Singletons and Immutability Rule, Jot Notes, Layers, Rotation, and Non-Destructive Crop (+20 more)

### Community 39 - "index.svelte.ts"
Cohesion: 0.03
Nodes (81): {
    value = $bindable(),
    onClose,
    onDelete,
    canDelete = true,
  }, {
    value = $bindable(),
    onchange,
  }, active, folders, {
    id,
    value = $bindable(),
    onchange,
  }, keydown(), normalize(), open (+73 more)

### Community 40 - "shapes.ts"
Cohesion: 0.14
Nodes (20): boxCenter(), diagonal(), dist(), dragTransform(), EDGE_STEPS, edgePoints(), ellipseError(), findCorners() (+12 more)

### Community 41 - "PopupManager"
Cohesion: 0.06
Nodes (24): copiedId, Filter, filter, formatTime(), ICON_BOX, items, permanentCount, temporaryCount (+16 more)

### Community 42 - "inlineMath.ts"
Cohesion: 0.13
Nodes (30): DollarMath, DollarPiece, findDollarMath(), isCloser(), isOpener(), matchAt(), scan(), splitDollarMath() (+22 more)

### Community 43 - "Meta"
Cohesion: 0.08
Nodes (40): backlinks_follow_the_saved_notes(), Entry, most_recent_first(), note(), searchable(), SearchCache, a_note_with_no_links_to_it_has_no_backlinks(), a_note_without_an_id_is_not_linked_to_by_its_own_links() (+32 more)

### Community 45 - "workspace.ts"
Cohesion: 0.13
Nodes (16): Figure, parseShapeFill(), BlockType, onPaint(), loadWorkspace(), saveWorkspace(), loadWorkspace(), ranges (+8 more)

### Community 46 - "commands/mod.rs"
Cohesion: 0.21
Nodes (4): run(), init_safe_mode(), export_bindings(), get_builder()

### Community 47 - "CollabDialog.svelte"
Cohesion: 0.07
Nodes (30): activeTab, close(), copied, copyTicket(), handleJoin(), handleReceive(), inviteRole, joinInput (+22 more)

### Community 48 - "canvasBounds.ts"
Cohesion: 0.06
Nodes (35): LayerRef, resolveActiveLayer(), a, b, bg, layers, pdf, withActiveLayer() (+27 more)

### Community 49 - "app_src_lib_tauri_bindings"
Cohesion: 0.03
Nodes (104): ActiveCollabSession, AssetReadyPayload, collabManager, PEER_COLORS, RemoteUpdatePayload, RoleChangedPayload, ShareTicket, TicketChangedPayload (+96 more)

### Community 50 - "collab.rs"
Cohesion: 0.05
Nodes (77): a_bad_colour_falls_back_to_the_default(), a_full_set_of_live_peers_refuses_a_new_one_until_the_ttl_passes(), a_known_peer_is_refreshed_and_keeps_its_place(), a_peer_id_that_is_not_a_key_has_no_canonical_form(), a_presence_needs_a_usable_page(), a_settings_relay_is_trimmed_and_must_be_https(), a_well_formed_presence_passes_unchanged(), ActiveSession (+69 more)

### Community 51 - "NotebookDialogs.svelte"
Cohesion: 0.03
Nodes (140): afterDrop(), clearSelection(), crumbs, customOrder, dateFormat, files, folders, fs (+132 more)

### Community 52 - "handle_drag_drop.rs"
Cohesion: 0.10
Nodes (23): DragDropFileEvent, is_plugin_archive(), Result, ArgsError, InvalidPath, decode_file_uri(), decodes_file_uris_with_spaces(), file_uris_with_a_host() (+15 more)

### Community 53 - "CropDialog.svelte"
Cohesion: 0.09
Nodes (29): apply(), atHome, clamp(), CORNERS, DragMode, EDGES, home, loaded (+21 more)

### Community 54 - "library.rs"
Cohesion: 0.12
Nodes (28): checked_note_path(), only_notes_inside_the_folder_are_accepted(), a_colour_change_passes_the_text_through_and_normalises_it(), a_cover_change_is_refused_only_for_a_note_another_live_window_holds(), a_cover_change_keeps_replaces_or_removes_the_picture(), a_cover_change_refuses_what_the_note_would_not_keep(), a_cover_with_only_text_survives_removing_its_picture(), color_style() (+20 more)

### Community 55 - "library_state.rs"
Cohesion: 0.19
Nodes (24): clear_recent_files(), compares_paths_like_the_file_system(), DATA_LOCK, entry(), FOLDER_ORDER_KEY, get_folder_orders(), get_pinned_files(), get_recent_files() (+16 more)

### Community 56 - "archive.rs"
Cohesion: 0.08
Nodes (73): a_cover_picture_can_be_set_on_an_older_file(), a_full_save_over_the_limit_leaves_the_note_and_exact_limit_saves(), a_listing_reads_a_cover_picture_only_when_it_is_a_small_raster(), a_meta_change_naming_a_picture_the_note_lacks_leaves_the_note_alone(), a_note_over_the_page_cap_is_not_written(), a_page_with_ink_is_named_with_the_suffix(), a_read_refuses_zero_delta_points_past_its_limit(), a_save_keeps_the_cover_picture_and_drops_a_replaced_one() (+65 more)

### Community 57 - "migrate.rs"
Cohesion: 0.12
Nodes (30): a_v10_build_reports_a_v11_file_as_newer(), crop_rects_round_trip(), CURRENT_VERSION, current_version_is_untouched(), filled_strokes_round_trip(), migrate_content(), migrate_state(), migrates_v2_strokes() (+22 more)

### Community 58 - "TextEditorOverlay.svelte"
Cohesion: 0.08
Nodes (46): ATOM_SELECTOR, atomOf(), createMathAtom(), guardAtom(), hiddenSource(), isLineEdge(), keepAtomsWhole(), markSelectedAtoms() (+38 more)

### Community 59 - "releaseNotes.ts"
Cohesion: 0.38
Nodes (4): InlinePart, NoteBlock, parseInline(), parseReleaseNotes()

### Community 60 - "RedNotes Plus style guide"
Cohesion: 0.09
Nodes (16): HoldReorder, HoldReorderOptions, Press, seg(), btnOn(), Colours, Components and class sets, CSS (+8 more)

### Community 62 - "draw.ts"
Cohesion: 0.07
Nodes (37): Chosen, Assets, blockVisibleIn(), ExportJob, fillPathData(), lineBand(), drawBlock(), drawBlocks() (+29 more)

### Community 63 - "GoodNotes Archive Format (.goodnotes)"
Cohesion: 0.16
Nodes (21): Apple LZ4 Block Framing (bv41), Connector / Line Element (Kind 22), GoodNotes Page Coordinate System (132 units/inch), GoodNotes Archive Format (.goodnotes), Image Element (Kind 1), index.events.pb (Document Operation Log), Archive Index Streams (index.notes.pb, index.attachments.pb, index.search.pb), Legacy RTF Text Box Element (Kind 8) (+13 more)

### Community 64 - "binary.ts"
Cohesion: 0.14
Nodes (20): bv41(), f64(), fail(), lz4Block(), length(), magic(), Node, parseFormat() (+12 more)

### Community 65 - "presenter.svelte.ts"
Cohesion: 0.10
Nodes (12): PagePatch, PageInput, Presenter, presenter, Queued, AUDIENCE, PRESENT_EVENT, PresentMessage (+4 more)

### Community 66 - "bump.ts"
Cohesion: 0.14
Nodes (10): args, root, run, collabWasmPath, hasCollabWasm, qrCodeSvg(), qrCodeSvgForBytes(), root (+2 more)

### Community 67 - "web.ts"
Cohesion: 0.06
Nodes (24): ALLOWED_LINK_PROTOCOLS, DEFAULT_SETTINGS, FAILED_MESSAGES, FailedAction, fileCopyWarning(), folderOrderMap(), FolderOrders, InspectedNotePayload (+16 more)

### Community 68 - "convert.ts"
Cohesion: 0.18
Nodes (20): appFont(), blocks(), centreLine(), hex(), median(), PRESETS, pressureFor(), quadPoints() (+12 more)

### Community 69 - "StudyReview.svelte"
Cohesion: 0.10
Nodes (24): linkedNotes, DeckScope, gradeBlockedBy(), gradeCard(), NOW, STUDY_REVIEW, answer(), area (+16 more)

### Community 70 - "convert.test.ts"
Cohesion: 0.11
Nodes (19): convert(), blob(), media(), SCALE, BOX, boxOf(), notebook(), textOf() (+11 more)

### Community 71 - "FileSystemNavigator"
Cohesion: 0.11
Nodes (10): count(), FileSystemNavigator, walk(), getAllFolders(), isFile(), isFolder(), Portable mode, Third-party notices (+2 more)

### Community 72 - "structs/settings.rs"
Cohesion: 0.05
Nodes (47): get_settings(), load_settings(), save_settings(), set_settings(), DroppedFile, DroppedFiles, GoToPage, PresentEnded (+39 more)

### Community 73 - "publish"
Cohesion: 0.09
Nodes (21): GH_REPO, GH_TOKEN, RELEASE_BODY, TAG, jobs, publish, name, on (+13 more)

### Community 74 - "pdfWriter.ts"
Cohesion: 0.11
Nodes (27): base64ToBytes(), CHUNK_TYPE, crc32(), CRC_TABLE, embedInPng(), embedInSvg(), extractEmbeddedRnpf(), extractFromPdf() (+19 more)

### Community 75 - "partial.rs"
Cohesion: 0.16
Nodes (49): DATA, MAX_SMALL_ENTRY_BYTES, PREVIEW, TEXT, a_damaged_text_entry_needs_a_full_save(), a_damaged_unchanged_page_needs_a_full_save(), a_manifest_entry_missing_from_the_file_needs_a_full_save(), a_missing_or_unreadable_file_needs_a_full_save() (+41 more)

### Community 76 - "editor/svg.ts"
Cohesion: 0.07
Nodes (41): arcLengths(), dedupePoints(), denoise(), gridStep(), staircase, eraseEntry(), bakeForRotation(), bakeStroke() (+33 more)

### Community 77 - "inkColor.ts"
Cohesion: 0.07
Nodes (42): ink(), adapt(), adaptInk(), cache, contrast(), displayPaper(), flip(), fromLinear() (+34 more)

### Community 78 - "features.ts"
Cohesion: 0.06
Nodes (36): PORT, Report, scribble(), sleep(), Target, until(), draw(), onPage() (+28 more)

### Community 79 - "collab_assets.rs"
Cohesion: 0.05
Nodes (53): a_failed_fetch_retries_after_2_4_8_and_16_seconds_then_gives_up(), a_fetch_that_is_not_running_finishes_nothing(), a_given_up_attachment_frees_its_place_under_the_caps(), a_given_up_attachment_is_queued_again_by_the_next_manifest_without_counting_twice(), a_held_attachment_is_described_by_its_bytes_and_one_not_held_is_left_out(), a_stored_attachment_still_counts_under_the_caps(), an_attachment_is_queued_once_however_often_the_room_lists_it(), an_attachment_no_peer_can_serve_is_not_queued() (+45 more)

### Community 80 - "linkBadges.ts"
Cohesion: 0.13
Nodes (19): openMenu(), panelItems(), BADGE_SIZE, BadgeAction, badgeBox(), badgeMenu(), BadgeMode, badgeMode() (+11 more)

### Community 81 - "driver.rs"
Cohesion: 0.04
Nodes (113): a_behind_delta_a_move_and_the_guest_timer_pull_from_the_host_only(), a_change_that_cannot_be_announced_is_resent_every_five_seconds_until_it_goes(), a_change_too_big_for_gossip_reaches_the_peers_as_a_changed_notice_and_a_pull(), a_changed_notice_counts_when_it_is_signed_and_its_author_writes_or_is_ahead(), a_demotion_does_not_move_the_room(), a_dropped_delta_is_recovered_by_pulling_the_state_it_was_missing(), a_gap_and_a_lagged_request_share_one_pull_that_asks_the_host_next(), a_gap_or_a_change_asks_its_author_first_and_the_host_after() (+105 more)

### Community 82 - "iOS AppIcon Asset Set (Notes+ Red-Orange to Yellow Gradient Diagonal Pencil and Plus Motif)"
Cohesion: 0.12
Nodes (19): iOS AppIcon 20x20@1x (20x20px Notifications, Diagonal Gradient Pencil & Plus), iOS AppIcon 20x20@2x-1 (40x40px Notifications Variant, Diagonal Gradient Pencil & Plus), iOS AppIcon 20x20@2x (40x40px Notifications, Diagonal Gradient Pencil & Plus), iOS AppIcon 20x20@3x (60x60px Notifications, Diagonal Gradient Pencil & Plus), iOS AppIcon 29x29@1x (29x29px Settings, Diagonal Gradient Pencil & Plus), iOS AppIcon 29x29@2x-1 (58x58px Settings Variant, Diagonal Gradient Pencil & Plus), iOS AppIcon 29x29@2x (58x58px Settings, Diagonal Gradient Pencil & Plus), iOS AppIcon 29x29@3x (87x87px Settings, Diagonal Gradient Pencil & Plus) (+11 more)

### Community 83 - "readNotebook"
Cohesion: 0.21
Nodes (13): delimited(), pb(), str(), varint(), index(), parsePage(), readNotebook(), activate() (+5 more)

### Community 84 - "protocol.rs"
Cohesion: 0.08
Nodes (25): ASSET_MIMES, check_ticket_len(), CollabChange, InvalidRelayUrl, FALLBACK_FILE_NAME, is_reserved_device_name(), is_share_id(), LayerDiff (+17 more)

### Community 85 - "scrollLayout.ts"
Cohesion: 0.14
Nodes (12): columnBounds(), columnLayout(), offsetFrom(), PAGE_GAP, pageAtPoint(), pageAtY(), Size, Slot (+4 more)

### Community 86 - "goodnotes.ts"
Cohesion: 0.21
Nodes (25): bytes(), f32(), num(), sub(), A4, connector(), endpoint(), element() (+17 more)

### Community 87 - "mathShape.ts"
Cohesion: 0.08
Nodes (51): applyMatrix(), ARITY, counterClockwise(), doubleArea(), extend(), fmt(), IDENTITY, MathBox (+43 more)

### Community 88 - "leitner.ts"
Cohesion: 0.19
Nodes (16): locale, applyCardsMessage(), CardsMessage, addDays(), Answer, CardProgress, dayNumber(), formatDue() (+8 more)

### Community 89 - "vitest"
Cohesion: 0.09
Nodes (28): revisions, StrokeBlock, EraseEntry, cursiveWord(), gauss(), ink(), InkOptions, moved() (+20 more)

### Community 90 - "is_valid_asset_id"
Cohesion: 0.18
Nodes (5): check_page(), is_cover_mime(), is_valid_asset_id(), Rnpf<R>, DamagedPages

### Community 91 - "app/package.json"
Cohesion: 0.05
Nodes (57): dependencies, @mathjax/mathjax-mhchem-font-extension@4.1.3, @mathjax/mathjax-newcm-font@4.1.3, @mathjax/src@4.1.3, pdfjs-dist@^6, qrcode-generator@^2.0.4, @tauri-apps/api@^2.12.5, @tauri-apps/plugin-opener@^2.7.3 (+49 more)

### Community 92 - "JotPagePicker.svelte"
Cohesion: 0.05
Nodes (43): toggleOpen(), show(), back(), choose(), chosen, close(), contentKey(), {
    current,
    onPick,
    onPickNote,
    heading,
    here = false,
    overlay = JOT_PAGE_PICKER,
  } (+35 more)

### Community 93 - "Notes+ Android Adaptive Launcher Icon Set (Diagonal Yellow-to-Red Pencil with Bottom-Right Orange Plus)"
Cohesion: 0.31
Nodes (16): Android hdpi Adaptive Foreground Icon (Notes+ Warm-Gradient Pencil & Plus), Android hdpi Launcher Icon (Notes+ Warm-Gradient Pencil & Plus), Android hdpi Round Launcher Icon (Circular-Cropped Pencil & Plus), Android mdpi Adaptive Foreground Icon (Notes+ Warm-Gradient Pencil & Plus), Android mdpi Launcher Icon (Notes+ Warm-Gradient Pencil & Plus), Android mdpi Round Launcher Icon (Circular-Cropped Pencil & Plus), Android xhdpi Adaptive Foreground Icon (Notes+ Warm-Gradient Pencil & Plus), Android xhdpi Launcher Icon (Notes+ Warm-Gradient Pencil & Plus) (+8 more)

### Community 94 - "Notes+ Master Desktop App Icon PNG (Tauri Master Raster)"
Cohesion: 0.13
Nodes (15): Notes+ Desktop App Icon 128x128 PNG, Notes+ Desktop App Icon 128x128@2x HiDPI PNG, Notes+ Desktop App Icon 32x32 PNG, Notes+ Desktop App Icon 64x64 PNG, Notes+ Master Desktop App Icon PNG (Tauri Master Raster), Notes+ Windows Store Square107x107Logo PNG, Notes+ Windows Store Square142x142Logo PNG, Notes+ Windows Store Square150x150Logo PNG (+7 more)

### Community 95 - "common-wasm/src/lib.rs"
Cohesion: 0.07
Nodes (44): a_meta_patch_sets_replaces_and_clears_the_cover(), AssetInput, AssetOutput, backlinks_json(), backlinks_list_the_most_recently_edited_note_first(), bad_patch(), caps_the_raw_bytes_of_all_assets_at_once(), classify_rnpf_error() (+36 more)

### Community 96 - "main.go"
Cohesion: 0.06
Nodes (21): acceptsEncoding(), cacheControl(), cleanPath(), contentType(), fileIn(), isRegular(), logRequests(), main() (+13 more)

### Community 97 - "figures.ts"
Cohesion: 0.23
Nodes (9): arrowHead(), axis(), figureIcon(), FIGURES, figureShapes(), ORIGIN_3D, shapeSvgPath(), o (+1 more)

### Community 98 - "present.rs"
Cohesion: 0.27
Nodes (7): AUDIENCE, PRESENTER, presenter_closed(), Presenting, set_presenter(), start_presenting(), stop_presenting()

### Community 99 - "commands/versions.rs"
Cohesion: 0.44
Nodes (10): dir_for(), keep_version(), list_versions(), note_id(), NoteVersion, open_version_copy(), prune_versions(), restore_version() (+2 more)

### Community 100 - "iroh_net.rs"
Cohesion: 0.04
Nodes (33): broadcast_changed(), Draining, DriverCmd, AnnouncePending, LocalEdit, Link, Notice, Disconnected (+25 more)

### Community 101 - "savePlan.test.ts"
Cohesion: 0.11
Nodes (17): ChangedPages, changedPages(), differs(), PageKey, pageKey(), pageKeys(), Plain, SavedPages (+9 more)

### Community 102 - "savePlan.test.ts"
Cohesion: 0.15
Nodes (9): NoteFile, partialInput(), baselineOf(), copy(), identity(), NEEDS_FULL, noteOf(), plan() (+1 more)

### Community 103 - "importedNote.ts"
Cohesion: 0.15
Nodes (18): clampFontSize(), color(), finite(), importedFont(), runsOf(), template, toBlock(), toPage() (+10 more)

### Community 104 - "importNotebook"
Cohesion: 0.20
Nodes (6): errorText(), importNotebook(), MediaStore, sniff(), openPdf(), ImportedMedia

### Community 105 - "JotStore"
Cohesion: 0.16
Nodes (5): insertJotAt(), takeJot(), list, cleaned(), JotStore

### Community 106 - "CollabError"
Cohesion: 0.03
Nodes (65): CollabError, InvalidAsset, InvalidState, InvalidTicket, InvalidUpdate, ReadOnly, Serialization, Transport (+57 more)

### Community 107 - "deb"
Cohesion: 0.17
Nodes (11): bundle, linux, conflicts, desktopTemplate, replaces, deb, rpm, productName (+3 more)

### Community 108 - "jobs"
Cohesion: 0.17
Nodes (11): jobs, label-assets, name, needs, runs-on, name, on, push (+3 more)

### Community 109 - "build"
Cohesion: 0.17
Nodes (12): env, name, needs, runs-on, strategy, NO_STRIP, name, os (+4 more)

### Community 110 - "policy.rs"
Cohesion: 0.07
Nodes (39): a_new_snapshot_starts_at_seq_one_and_epoch_zero(), a_snapshot_that_names_the_host_is_refused_whatever_its_seq(), accept_policy_for_host(), admit_is_idempotent_and_only_a_new_admission_bumps_seq(), admit_refuses_banned_peers_and_a_full_room(), AdmitError, Banned, Full (+31 more)

### Community 111 - "present/+page.svelte"
Cohesion: 0.07
Nodes (59): clearTextBounds(), usedAssets(), hasPatternLayer(), hasPdfLayer(), isPatternLayer(), isPdfLayer(), layerKind(), pageDateLabel() (+51 more)

### Community 112 - "collab-wasm/src/lib.rs"
Cohesion: 0.09
Nodes (21): CLIPBOARD, copy_image(), copy_png(), copy_text(), with_clipboard(), decode_room_ticket(), decode_share_ticket(), encode_room_ticket() (+13 more)

### Community 113 - "ink.rs"
Cohesion: 0.12
Nodes (38): a_long_stroke_takes_at_most_12_bytes_per_point(), a_page_never_writes_an_ink_key_of_its_own(), a_page_without_strokes_is_its_plain_json(), a_stroke_with_no_points_still_holds_ink(), a_tape_and_formula_alone_are_not_ink(), a_verbose_page_reads_as_it_was(), Counter, decode() (+30 more)

### Community 114 - "steps"
Cohesion: 0.23
Nodes (12): steps, steps, steps, steps, steps, id, if, name (+4 more)

### Community 115 - "scripts"
Cohesion: 0.18
Nodes (11): scripts, bindings, build, check, check:watch, dev, licenses, prebuild (+3 more)

### Community 116 - "zoomBox.ts"
Cohesion: 0.16
Nodes (15): ZoomBoxManager, ADVANCE_STEP, ADVANCE_ZONE, advanceThreshold(), clampZoomBox(), defaultZoomBox(), lineStep(), newlineZoomBox() (+7 more)

### Community 117 - "doc.rs"
Cohesion: 0.08
Nodes (62): a_corrupt_shell_is_left_out_of_the_note_and_kept_by_a_structural_write(), a_middle_insert_lands_after_its_predecessor(), a_new_block_the_order_does_not_name_goes_to_the_end(), added(), an_attachment_is_registered_in_the_same_update_as_the_change(), appending_or_removing_one_block_on_a_large_layer_sends_a_small_update(), apply_layer_diff_to_txn(), apply_update_reports_a_gap_until_the_missing_update_arrives() (+54 more)

### Community 118 - "draggable"
Cohesion: 0.31
Nodes (7): draggable(), begin(), end(), onCancel(), onDown(), onMove(), onUp()

### Community 119 - "env"
Cohesion: 0.20
Nodes (10): BODY, GH_TOKEN, GITHUB_TOKEN, PRERELEASE, RELEASE_ID, REPO, TAG, TAURI_SIGNING_PRIVATE_KEY (+2 more)

### Community 120 - "with"
Cohesion: 0.22
Nodes (9): with, args, includeUpdaterJson, projectPath, releaseId, tag-name, tagName, tauriScript (+1 more)

### Community 121 - "lassoManager.svelte.ts"
Cohesion: 0.12
Nodes (22): NO_CHANGE, planStraighten(), previewStraighten(), Release, releaseAt(), releasedBlock(), sameIds(), sameStrengths() (+14 more)

### Community 122 - "links.ts"
Cohesion: 0.05
Nodes (68): here(), linkNote(), linkPage(), merged, blockAsset(), cloneBlock(), newId(), pasteBlock() (+60 more)

### Community 123 - "manifest.json"
Cohesion: 0.22
Nodes (8): apiVersion, author, description, fileHandlers, id, main, name, version

### Community 124 - "fuzzy.ts"
Cohesion: 0.57
Nodes (5): fold(), fuzzyScore(), isBoundary(), rank(), wordScore()

### Community 125 - "tsconfig.json"
Cohesion: 0.13
Nodes (13): compilerOptions, sourceMap, strict, exclude, extends, include, compilerOptions, lib (+5 more)

### Community 126 - "goodnotes/package.json"
Cohesion: 0.29
Nodes (6): name, private, scripts, build, test, type

### Community 127 - "PageSettings.svelte"
Cohesion: 0.06
Nodes (42): draft, {
    id,
    value = $bindable(),
    onChange,
    label,
    description,
    placeholder,
  }, activeIndex, alike, applyToAll(), chooseFormat(), chooseOrientation(), detected (+34 more)

### Community 129 - "pageDiff.ts"
Cohesion: 0.25
Nodes (8): diffOrdered(), byId(), droppedPageIds(), rebaseFields(), rebaseLayers(), rebasePage(), rebasePages(), sameValue()

### Community 130 - "default.json"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

### Community 131 - "plugin-consent.json"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

### Community 132 - "draft"
Cohesion: 0.33
Nodes (6): name, needs, outputs, runs-on, draft, id

### Community 134 - "LinkedNotesManager"
Cohesion: 0.28
Nodes (4): LinkedNotesManager, myLabel(), savedMessage(), send()

### Community 135 - "createWebBackend"
Cohesion: 0.09
Nodes (28): createWebBackend(), adoptFolder(), currentNotebooksLocation(), emitDialog(), emitError(), getChannel(), handleDrop(), handleStoreError() (+20 more)

### Community 136 - "notes"
Cohesion: 0.40
Nodes (5): notes, name, outputs, runs-on, body

### Community 137 - "cover.ts"
Cohesion: 0.09
Nodes (39): {
    color,
    image,
    title,
    subtitle,
    icon,
    small = false,
  }, glyph, key, blobToDataUrl(), changeCover(), COVER_BG, COVER_COLORS, COVER_ENCODINGS (+31 more)

### Community 138 - "tauri.release.conf.json"
Cohesion: 0.50
Nodes (3): bundle, createUpdaterArtifacts, $schema

### Community 144 - "common"
Cohesion: 0.60
Nodes (5): collab, collab-wasm, common, common-wasm, rednotes-plus

### Community 146 - "manifest.rs"
Cohesion: 0.14
Nodes (29): a_damaged_page_is_an_error_not_a_panic(), a_manifest_entry_missing_from_the_archive_is_damaged(), a_page_must_be_the_one_its_manifest_entry_names(), a_verbose_page_entry_still_reads(), an_entry_whose_ink_does_not_match_its_strokes_is_damaged(), duplicate_page_ids_are_damaged(), manifest_of_refs(), page_bytes() (+21 more)

### Community 151 - "text.ts"
Cohesion: 0.09
Nodes (27): MathShape, baselineOf(), cache, clearTextLayouts(), estimateMathEm(), fontLabel(), FontOption, layoutText() (+19 more)

### Community 152 - "resync.rs"
Cohesion: 0.07
Nodes (16): a_fresh_schedule_after_giving_up_starts_normally(), MIN_PULL_INTERVAL_MS, Next, GiveUp, Idle, Retry, PullReason, Behind (+8 more)

### Community 153 - "with"
Cohesion: 0.05
Nodes (40): concurrency, cancel-in-progress, group, OWNER, TAGS, name, permissions, runs-on (+32 more)

### Community 154 - "wire.rs"
Cohesion: 0.06
Nodes (58): share_ticket_rejects_empty_hash_or_peer(), authorize_delta(), authorize_delta_allows_the_host_an_editor_and_nobody_else(), base32_nopad(), DeltaRefusal, BadSignature, Behind, Denied (+50 more)

### Community 156 - "licenses.ts"
Cohesion: 0.05
Nodes (48): appDir, data, npmPackageJson, appDir, byClass(), cargoDrafts(), CargoMetadata, cargoMetadata() (+40 more)

### Community 157 - "plugins.rs"
Cohesion: 0.07
Nodes (26): a_capped_read_stops_one_byte_past_the_limit_however_long_the_entry(), an_install_is_announced_to_one_editor_window(), announce_target(), API_VERSION, check_declared(), CONSENT_FILE, CONSENT_LOCK, CONSENT_WINDOW (+18 more)

### Community 158 - "writing.ts"
Cohesion: 0.10
Nodes (36): ScaleHandle, levelBlock(), median(), nearestAxis(), percentile(), profileSharpness(), sharpestAngle(), theilSen() (+28 more)

### Community 159 - "images.ts"
Cohesion: 0.14
Nodes (14): ByteLru, bucketPx(), decodeSize(), imageSizeFromBytes(), Size, decodeSized(), FULL_IMAGES, images (+6 more)

### Community 160 - "webSvg.ts"
Cohesion: 0.11
Nodes (22): browserSvgDom(), cleanCss(), cleanSvgTree(), compact(), descendants(), isHrefAttr(), isSafeCssUrl(), isSafeHref() (+14 more)

### Community 161 - "room.rs"
Cohesion: 0.08
Nodes (65): a_busy_host_refuses_and_a_join_retries_until_it_has_room(), a_delta_is_checked_against_the_policy_its_author_saw(), a_demoted_peer_that_rejoins_with_its_key_stays_a_viewer(), a_guest_fetches_an_attachment_the_host_holds_and_it_matches(), a_host_that_holds_other_bytes_ends_the_fetch(), a_host_that_is_serving_its_limit_of_attachments_says_busy(), a_host_without_the_attachment_and_no_origin_gives_an_error_not_bytes(), a_host_without_the_attachment_hands_the_fetch_to_its_origin() (+57 more)

### Community 162 - "RoomShared"
Cohesion: 0.12
Nodes (13): Pair, Trio, JoinedRoom, OpenedRoom, PolicyState, RoomEvent, PolicyChanged, RoomShared (+5 more)

### Community 163 - "NeedsFull"
Cohesion: 0.09
Nodes (36): AssetFile, NO_FILES, aligned_text(), check_asset_sources(), NeedsFull, BadPageOrder, DamagedEntry, DamagedManifest (+28 more)

### Community 164 - "webFsStore.ts"
Cohesion: 0.11
Nodes (8): WebBackendOptions, FsAccessBlobStore, FsDirectoryHandle, FsFileHandle, isNotFound(), isSafeNoteFilename(), requestDirectoryPermission(), BlobStore

### Community 165 - "temp"
Cohesion: 0.14
Nodes (23): a_failed_move_aside_keeps_the_whole_plugin(), clear_data_in(), clear_data_refuses_a_junction_standing_in_for_a_plugin(), clear_plugin_data_deletes_only_data_json(), consent_is_bound_to_the_code(), default_main(), fingerprint(), inside() (+15 more)

### Community 166 - "data.rs"
Cohesion: 0.08
Nodes (37): current_location(), CUSTOM_NOTEBOOKS_DIR, custom_notebooks_dir(), default_notebooks_dir(), ensure_notebooks_dir(), get_notebooks(), get_notebooks_location(), grant_notebooks_access() (+29 more)

### Community 167 - "note.rs"
Cohesion: 0.26
Nodes (15): duplicate_tapes(), is_drawing(), normalize_fixes_page_ids_and_folded_sections(), normalize_prunes_cards_no_tape_uses(), normalize_prunes_chosen_layers_that_are_gone(), note_with(), other_pages_entries_do_not_move_the_current_layer(), page() (+7 more)

### Community 168 - "MathEditor.svelte"
Cohesion: 0.08
Nodes (30): insertSnippet(), nextSlot(), PaletteItem, PaletteTab, slotsOf(), SnippetEdit, SYMBOL_TABS, blockStatus (+22 more)

### Community 169 - "pageAssets.ts"
Cohesion: 0.19
Nodes (8): deps(), pageAssetRevs(), imageIds(), layers, pageAssetIds(), PageMemo, pages, revisionsOf()

### Community 170 - "ScrollPages.svelte"
Cohesion: 0.25
Nodes (12): cache, cachedImage(), imageKey(), imageScale(), pageDeps(), PageImage, renderImage(), sameDeps() (+4 more)

### Community 171 - "smooth.ts"
Cohesion: 0.16
Nodes (23): arcLengths(), bernstein(), blendPoints(), chainPoints(), cornerTip(), displaces(), dist(), distToPolyline() (+15 more)

### Community 172 - "dialog.rs"
Cohesion: 0.22
Nodes (14): DialogEvent, APP_HANDLE, get(), init(), DialogData, DialogType, Error, Info (+6 more)

### Community 173 - "lint.ts"
Cohesion: 0.13
Nodes (16): app, pkg, problems, sources, directTauriImports(), eventsWithoutWrapper(), eventWrapperNames(), iconButtonsWithoutTitle() (+8 more)

### Community 174 - "WebAssetManager"
Cohesion: 0.07
Nodes (17): isSafeNoteId(), hasWasmBuild, makeFakeUrls(), setup(), wasmBinaryPath, base64ToBytes(), bytesToBase64(), decodeDataUrl() (+9 more)

### Community 175 - "fills.ts"
Cohesion: 0.26
Nodes (7): DEFAULT_FILL, fillFields(), FillMode, isClosedShape(), isClosedStroke(), ShapeFill, withoutFill()

### Community 176 - "tauri.ts"
Cohesion: 0.20
Nodes (3): platform, PlatformBackend, PlatformUpdate

### Community 177 - "ref_lib"
Cohesion: 0.40
Nodes (4): CollabWasm, loadCollabWasm(), load(), loadTestWasm()

### Community 178 - "jot_down.rs"
Cohesion: 0.40
Nodes (7): JotNote, JotPageRef, list_jot_notes(), load_jot_notes(), parse_jot_value(), save_jot_notes(), set_jot_notes()

### Community 179 - "mathEdit.ts"
Cohesion: 0.09
Nodes (23): inlinePopoverPlacement(), PopoverBox, PopoverViewport, blockPopoverPlacement(), decideMathCommit(), failedMathSize(), mathBlockAt(), mathBlockFromEdit() (+15 more)

### Community 180 - "AppHandle"
Cohesion: 0.16
Nodes (22): change_consent(), clear_plugin_data(), consent_path(), disable_plugin(), editor_only(), enabled_file_handlers(), enabled_plugins(), get_plugin_data() (+14 more)

### Community 181 - "meta.rs"
Cohesion: 0.15
Nodes (16): normalize_folder(), a_cover_reads_and_its_picture_is_the_asset_meta_uses(), a_cover_this_build_does_not_understand_reads_as_none(), a_cover_with_only_text_or_only_an_icon_is_a_cover(), a_note_without_a_cover_reads_and_writes_as_before(), bad_text_or_icon_reads_as_absent_and_the_other_parts_stay(), cleans_up_tags(), cover_text_is_cleaned_and_cut_at_80_characters() (+8 more)

### Community 182 - "penButtons.ts"
Cohesion: 0.16
Nodes (17): sameTwoTools, BARREL_TAP_MAX_DIST, BARREL_TAP_MAX_MOVE, BARREL_TAP_MAX_MS, BarrelAction, BUTTON_AUXILIARY, BUTTON_ERASER, BUTTON_PRIMARY (+9 more)

### Community 183 - "textBlock.ts"
Cohesion: 0.24
Nodes (6): TextBlock, TextDraft, edit, original, textBlockFromEdit(), TextBoxEdit

### Community 184 - "pageZoomGuard.ts"
Cohesion: 0.31
Nodes (4): GESTURE_EVENTS, installPageZoomGuard(), nudgedViewport(), resetPageZoom()

### Community 185 - "thumbQueue.ts"
Cohesion: 0.14
Nodes (14): createThumbQueue(), cancel(), finish(), forget(), pump(), startNext(), depsKey(), Idle (+6 more)

### Community 186 - "install_plugin_archive"
Cohesion: 0.39
Nodes (8): announce_install(), install_event(), install_plugin_archive(), install_plugin_dialog(), install_plugin_file(), InstallOutcome, PluginInstalled, install_plugin_archives()

### Community 187 - "topbar.ts"
Cohesion: 0.07
Nodes (25): collabOn, exeInTemp, exePaths, opened, OUT, PORTABLE_DATA, presenterOn, profileInData (+17 more)

### Community 188 - "MemoryBlobStore"
Cohesion: 0.16
Nodes (4): createDefaultBlobStore(), IndexedDbBlobStore, MemoryBlobStore, txDone()

### Community 189 - "Tooltip.svelte"
Cohesion: 0.17
Nodes (16): attach(), show(), hide(), parts, reposition(), restoreTitle(), suppressTitle(), text (+8 more)

### Community 190 - "TextEditor"
Cohesion: 0.07
Nodes (15): runsToDollarText(), domToRichText(), push(), walk(), InlineMathEdit, RichEditorBridge, sameRuns(), TextEditor (+7 more)

### Community 191 - "partial_saves_read_back_as_a_full_save_of_the_same_note"
Cohesion: 0.76
Nodes (4): partial_saves_read_back_as_a_full_save_of_the_same_note(), random_edit(), random_page(), Rng

### Community 192 - "Page"
Cohesion: 0.17
Nodes (4): Page, Data model and file format, Data model (`common/src/structs/data/`), File format: `.rnpf`

### Community 193 - "SegmentedControl.svelte"
Cohesion: 0.17
Nodes (14): highlightStyle(), keyTarget(), SegmentOption, tabStop(), none, buttons, choose(), cols (+6 more)

### Community 194 - "App shell"
Cohesion: 0.29
Nodes (6): App shell, Jot notes, Languages, Notifications, Settings page, UI/UX issues

### Community 197 - "PageRail.svelte"
Cohesion: 0.16
Nodes (14): current, down(), dragging, left, move(), n, pageAt(), pages (+6 more)

### Community 198 - "unloadGuard.test.ts"
Cohesion: 0.20
Nodes (12): flushableTabs(), GuardedTab, installUnloadGuard(), flush(), onBeforeUnload(), onVisibilityChange(), needsLeaveGuard(), dirty (+4 more)

### Community 200 - "embedNote.test.ts"
Cohesion: 0.11
Nodes (20): embeddedNote(), EmbedJob, EmbedOptions, full, keepAll, page(), stroke(), copyLayer() (+12 more)

### Community 201 - "Windows and presenter"
Cohesion: 0.50
Nodes (3): Presenter mode, Windows and linked notes, Windows and presenter

### Community 202 - "Dev orchestrator (main model)"
Cohesion: 0.17
Nodes (11): Advisor, Dev orchestrator (main model), Final report, Models, Parallel work, Preparing, Review, The brief (+3 more)

### Community 205 - "webSaveFile.ts"
Cohesion: 0.20
Nodes (7): FsWritable, chooseSaveFile(), FsSaveFileHandle, NOTEBOOK_TYPES, SaveFilePickerOptions, SaveTarget, writeFileCopy()

### Community 208 - "renderCheck.test.ts"
Cohesion: 0.23
Nodes (10): blankRender(), everyPixelIs(), RenderCheckInput, RenderFault, renderFault(), CLEAR, image(), INK (+2 more)

### Community 211 - "install_plugin_archive_into"
Cohesion: 0.22
Nodes (20): a_file_that_is_larger_than_it_declares_is_refused_while_extracting(), a_manifest_over_its_limit_is_refused(), a_manifest_that_lies_about_its_size_is_refused_while_read(), a_package_that_declares_too_much_data_is_refused_before_extraction(), a_package_with_too_many_files_is_refused_and_leaves_nothing_behind(), install_event_names_the_plugin_or_the_error(), install_plugin_archive_into(), install_reports_a_new_install_and_an_upgrade() (+12 more)

### Community 213 - "pageRail.ts"
Cohesion: 0.24
Nodes (5): pageRailSide(), RailSide, Pages, Pages, layers and scrolling, Scroll mode

### Community 215 - "Plugins"
Cohesion: 0.14
Nodes (10): ImportedNote, PluginApi, pluginRegistrations(), names(), ownedBy(), pluginIdPrefix(), registrationName(), items (+2 more)

### Community 216 - "T"
Cohesion: 0.15
Nodes (7): ink_key(), InkKey, present(), assert_same_note(), to_json(), FromToBin, T

### Community 218 - "besideBox"
Cohesion: 0.33
Nodes (6): straightenSpot, besideBox(), overlaps(), Rect, size, view

### Community 219 - "makeApi"
Cohesion: 0.44
Nodes (3): makeApi(), own(), track()

### Community 222 - "Release Changelog"
Cohesion: 0.25
Nodes (7): 1. Determine the Revision Range, 2. Inspect Every Commit in Range, 3. Decide What to Include, 4. Format Rules, Example Output, Release Changelog, Structure

### Community 224 - "details_in"
Cohesion: 0.16
Nodes (13): backup_id(), backup_names_are_read_back_to_their_plugin_id(), details_in(), folder_bytes(), folder_walk_stops_at_the_entry_cap(), is_link(), make_file_link(), plugin_details() (+5 more)

### Community 226 - "Dev worker (delegated)"
Cohesion: 0.29
Nodes (6): All modes, Dev worker (delegated), Keep your context small, Mode A: implement, Mode B: fresh-eyes review, Mode C: advise

### Community 230 - "webDrop.ts"
Cohesion: 0.33
Nodes (5): ATTACHMENT_MIME_BY_EXTENSION, ATTACHMENT_MIMES, classifyDroppedFile(), DropClass, DropKind

### Community 233 - "change_consent_at"
Cohesion: 0.25
Nodes (11): a_consent_change_that_changes_nothing_writes_nothing(), a_consent_write_that_fails_changes_nothing_and_leaves_no_temporary_file(), change_consent_at(), concurrent_consent_changes_keep_every_one(), names_in(), read_consent_at(), startup_sweep_keeps_a_live_plugin_and_drops_its_stale_backup(), startup_sweep_removes_leftovers_and_leaves_names_it_did_not_write() (+3 more)

### Community 236 - "app_src_lib_tauri_bindings_page"
Cohesion: 0.12
Nodes (10): selectionIds(), applyPatch(), makePatch(), record(), Recorded, unrecorded(), HistoryEntry, idsChanged() (+2 more)

### Community 240 - ".cleanCache"
Cohesion: 0.40
Nodes (3): Decisions and tech debt, Stay on Tauri — do not rewrite in GPUI, Tech debt / known issues

### Community 242 - "Live collaboration"
Cohesion: 0.50
Nodes (3): Crates, Live collaboration, Sessions

### Community 243 - "plugins"
Cohesion: 0.50
Nodes (4): plugins, name, needs, runs-on

## Knowledge Gaps
- **218 isolated node(s):** `Top`, `Bottom`, `Left`, `Right`, `Off` (+213 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 2497 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **31 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `create_main_window()` connect `data.rs` to `commands/mod.rs`, `windows.rs`, `settings/+page.svelte`?**
  _High betweenness centrality (0.391) - this node is a cross-community bridge._
- **What connects `Top`, `Bottom`, `Left` to the rest of the system?**
  _218 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `registry.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.042843232716650435 - nodes in this community are weakly interconnected._
- **Why does `t()` connect `t` to `Tab`, `registry.ts`, `LassoManager`, `PageOverview.svelte`, `lassoManager.svelte.ts`, `LinkedNotesManager`, `math.ts`, `tape.ts`, `cover.ts`, `createWebBackend`, `LassoMenu.svelte`, `Paper.svelte`, `ColorPicker.svelte`, `Toolbar.svelte`, `en.ts`, `PdfImportDialog.svelte`, `AppShell.svelte`, `text.ts`, `handleSave.svelte.ts`, `export/[id]/+page.svelte`, `CollabManager`, `settings/+page.svelte`, `Tabs.svelte`, `index.svelte.ts`, `MathEditor.svelte`, `PopupManager`, `inlineMath.ts`, `workspace.ts`, `CollabDialog.svelte`, `canvasBounds.ts`, `app_src_lib_tauri_bindings`, `fills.ts`, `NotebookDialogs.svelte`, `CropDialog.svelte`, `TextEditorOverlay.svelte`, `TextEditor`, `App shell`, `web.ts`, `PageRail.svelte`, `StudyReview.svelte`, `inkColor.ts`, `leitner.ts`, `JotPagePicker.svelte`, `importedNote.ts`, `importNotebook`, `present/+page.svelte`, `lassoManager.svelte.ts`, `links.ts`, `PageSettings.svelte`?**
  _High betweenness centrality (0.076) - this node is a cross-community bridge._
- **Should `LassoManager` be split into smaller, more focused modules?**
  _Cohesion score 0.06471631205673758 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `vitest` to `registry.ts`, `registry.svelte.ts`, `LassoManager`, `PageOverview.svelte`, `lassoManager.svelte.ts`, `math.ts`, `tape.ts`, `ruler.ts`, `vectorPdf.ts`, `LassoMenu.svelte`, `Paper.svelte`, `Toolbar.svelte`, `en.ts`, `PdfImportDialog.svelte`, `mergeContent.ts`, `export/[id]/+page.svelte`, `settings/+page.svelte`, `t`, `index.svelte.ts`, `shapes.ts`, `PopupManager`, `inlineMath.ts`, `workspace.ts`, `canvasBounds.ts`, `app_src_lib_tauri_bindings`, `NotebookDialogs.svelte`, `CropDialog.svelte`, `TextEditorOverlay.svelte`, `releaseNotes.ts`, `draw.ts`, `bump.ts`, `web.ts`, `StudyReview.svelte`, `pdfWriter.ts`, `editor/svg.ts`, `inkColor.ts`, `linkBadges.ts`, `scrollLayout.ts`, `mathShape.ts`, `leitner.ts`, `app/package.json`, `figures.ts`, `savePlan.test.ts`, `savePlan.test.ts`, `importedNote.ts`, `JotStore`, `zoomBox.ts`, `lassoManager.svelte.ts`, `links.ts`, `fuzzy.ts`, `PageSettings.svelte`, `pageDiff.ts`, `cover.ts`, `licenses.ts`, `writing.ts`, `images.ts`, `webSvg.ts`, `MathEditor.svelte`, `pageAssets.ts`, `lint.ts`, `WebAssetManager`, `mathEdit.ts`, `penButtons.ts`, `textBlock.ts`, `pageZoomGuard.ts`, `thumbQueue.ts`, `topbar.ts`, `Tooltip.svelte`, `SegmentedControl.svelte`, `unloadGuard.test.ts`, `PendingIds`, `embedNote.test.ts`, `renderCheck.test.ts`, `pageRail.ts`, `Plugins`, `besideBox`, `webDrop.ts`, `app_src_lib_tauri_bindings_page`?**
  _High betweenness centrality (0.036) - this node is a cross-community bridge._
- **Should `bump.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.14285714285714285 - nodes in this community are weakly interconnected._
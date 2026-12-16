# Graph Report - notes-plus  (2026-12-16)

## Corpus Check
- 577 files · ~681,571 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 17 file(s) not represented in the graph (top: (none) 7, .xml 3, .toml 2)

## Summary
- 7584 nodes · 20736 edges · 253 communities (223 shown, 30 thin omitted)
- Extraction: 95% EXTRACTED · 5% INFERRED · 0% AMBIGUOUS · INFERRED: 981 edges (avg confidence: 0.87)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `d06ab053`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- registry.ts
- registry.svelte.ts
- LassoManager
- NoteCard.svelte
- PageOverview.svelte
- blocks.ts
- scan
- math.ts
- export.ts
- ruler.ts
- vectorPdf.ts
- notes.rs
- Block
- LassoMenu.svelte
- windows.rs
- DatePicker.svelte
- CanvasManager
- io/versions.rs
- ColorPicker.svelte
- Toolbar.svelte
- NotebookDialogs.svelte
- PdfImportDialog.svelte
- bundle
- AppShell.svelte
- app_src_lib_tauri_bindings
- historyManager.svelte.ts
- export/[id]/+page.svelte
- assets.rs
- index.rs
- RnpfError
- Serialize
- settings/+page.svelte
- canvasController
- platform/types.ts
- legacy.rs
- LinksPanel.svelte
- ContentManager
- with
- AssetStore and Attachment Sessions
- #lib
- shapes.ts
- commands/builtin.ts
- PenSettings.svelte
- Meta
- Tabs.svelte
- app_src_lib_tauri_bindings_block
- paths.rs
- tape.ts
- RegionCanvas.svelte
- canvasManager.svelte.ts
- collab.rs
- actions.svelte.ts
- handle_drag_drop.rs
- CropDialog.svelte
- library.rs
- library_state.rs
- archive.rs
- migrate.rs
- TextEditorOverlay.svelte
- releaseNotes.ts
- Assets
- FileBrowser.svelte
- draw.ts
- GoodNotes Archive Format (.goodnotes)
- binary.ts
- routes/+layout.svelte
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
- FolderPicker.svelte
- driver.rs
- iOS AppIcon Asset Set (Notes+ Red-Orange to Yellow Gradient Diagonal Pencil and Plus Motif)
- readNotebook
- CollabError
- assertNever
- goodnotes.ts
- mathShape.ts
- regions.ts
- vitest
- room.rs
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
- pageCopy.ts
- importedNote.ts
- importNotebook
- JotStore
- IrohCollabNode
- deb
- jobs
- build
- policy.rs
- present/+page.svelte
- collab-wasm/src/lib.rs
- ink.rs
- steps
- scripts
- zoomBoxManager.svelte.ts
- CollabDoc
- draggable
- env
- with
- lassoManager.svelte.ts
- links.ts
- manifest.json
- fuzzy.ts
- tsconfig.json
- goodnotes/package.json
- ColorInput.svelte
- .new
- doc.rs
- default.json
- plugin-consent.json
- draft
- GossipTransport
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
- introduce
- RoomShared
- NeedsFull
- webFsStore.ts
- temp
- data.rs
- note.rs
- MathEditor.svelte
- host_with_assets
- SessionCore
- smooth.ts
- dialog.rs
- lint.ts
- WebAssetManager
- PluginsSettings.svelte
- ZoomWritingBox.svelte
- web.test.ts
- isContentLayer
- mathEdit.ts
- AppHandle
- meta.rs
- penButtons.ts
- MathEditor
- Point2D
- thumbQueue.ts
- licenseSources.ts
- tabBarLayout.ts
- MemoryBlobStore
- Tooltip.svelte
- TextEditor
- RefuseReason
- Page
- SegmentedControl.svelte
- slots.svelte.ts
- WasmCollabDoc
- Slider.svelte
- PageRail.svelte
- unloadGuard.test.ts
- RoomRegistry
- embedNote.test.ts
- install_with_limits
- Dev orchestrator (main model)
- RegionList.svelte
- mathSnippets.ts
- webSaveFile.ts
- Ruler.svelte
- pageDate.ts
- renderCheck.test.ts
- LaserManager
- PlatformWindow
- install_plugin_archive_into
- editing.ts
- pageRail.ts
- PlatformEvents
- Plugins
- T
- parsePageRanges
- besideBox
- makeApi
- contextMenu
- Notice
- Release Changelog
- installNotice
- read_plugin
- .due_at
- Dev worker (delegated)
- TagInput.svelte
- BarrelDoublePressDetector
- .createWritable
- webDrop.ts
- registrations.test.ts
- gridNav.ts
- change_consent_at
- settingsSearch.ts
- InlineMathEdit
- historyGuard.test.ts
- Updates and portable mode
- CollabEvent
- Library
- .cleanCache
- format.ts
- Live collaboration
- plugins
- withSmooth
- withWriting
- CropDialogState
- setup
- platform/wasm.d.ts
- Notifications and Popup History
- { capabilities, commands, events, channel, assets, shell, updater }
- rednotes-web-server

## God Nodes (most connected - your core abstractions)
1. `RnpfError` - 125 edges
2. `vitest` - 122 edges
3. `CanvasManager` - 108 edges
4. `ContentManager` - 103 edges
5. `CollabError` - 95 edges
6. `LassoManager` - 82 edges
7. `RoomShared` - 67 edges
8. `NoteData` - 67 edges
9. `TabManager` - 64 edges
10. `@tabler/icons-svelte` - 61 edges

## Surprising Connections (you probably didn't know these)
- `Backlinks` --references--> `noteBacklinks()`  [INFERRED]
  docs/agents/library.md → app/src/lib/editor/links.ts
- `Tier 1 — blockers for real classroom use` --references--> `drawLayer()`  [INFERRED]
  docs/agents/features.md → app/src/lib/editor/render/draw.ts
- `UI/UX issues` --references--> `renderPageChecked()`  [INFERRED]
  docs/agents/app-shell.md → app/src/lib/editor/render/page.ts
- `Recent, pinned and external notebooks` --references--> `saveToLibrary()`  [INFERRED]
  docs/agents/library.md → app/src/lib/library/actions.svelte.ts
- `Plugins` --references--> `openSettingsSection()`  [INFERRED]
  docs/agents/plugins.md → app/src/lib/commands/builtin.ts

## Import Cycles
- 1-file cycle: `app/src-tauri/src/util/paths.rs -> app/src-tauri/src/util/paths.rs`
- 1-file cycle: `app/src-tauri/src/commands/data.rs -> app/src-tauri/src/commands/data.rs`
- 1-file cycle: `app/src-tauri/src/commands/library_state.rs -> app/src-tauri/src/commands/library_state.rs`
- 1-file cycle: `app/src-tauri/src/commands/library.rs -> app/src-tauri/src/commands/library.rs`
- 1-file cycle: `common/src/structs/data/meta.rs -> common/src/structs/data/meta.rs`
- 2-file cycle: `common/src/io/archive.rs -> common/src/io/migrate.rs -> common/src/io/archive.rs`
- 2-file cycle: `common/src/io/archive.rs -> common/src/structs/data/meta.rs -> common/src/io/archive.rs`
- 2-file cycle: `common/src/structs/data/content.rs -> common/src/structs/data/mod.rs -> common/src/structs/data/content.rs`
- 2-file cycle: `app/src-tauri/src/util/handle_drag_drop.rs -> app/src-tauri/src/util/mod.rs -> app/src-tauri/src/util/handle_drag_drop.rs`
- 2-file cycle: `collab/src/iroh_net.rs -> collab/src/room.rs -> collab/src/iroh_net.rs`
- 2-file cycle: `app/src-tauri/src/commands/mod.rs -> app/src-tauri/src/commands/notes.rs -> app/src-tauri/src/commands/mod.rs`
- 2-file cycle: `collab/src/doc.rs -> collab/src/lib.rs -> collab/src/doc.rs`
- 2-file cycle: `app/src-tauri/src/commands/data.rs -> app/src-tauri/src/commands/library_state.rs -> app/src-tauri/src/commands/data.rs`
- 2-file cycle: `app/src-tauri/src/commands/export.rs -> app/src-tauri/src/commands/mod.rs -> app/src-tauri/src/commands/export.rs`
- 2-file cycle: `app/src-tauri/src/commands/lifecycle.rs -> app/src-tauri/src/commands/mod.rs -> app/src-tauri/src/commands/lifecycle.rs`
- 2-file cycle: `app/src-tauri/src/events/mod.rs -> app/src-tauri/src/util/dialog.rs -> app/src-tauri/src/events/mod.rs`
- 2-file cycle: `app/src-tauri/src/structs/error.rs -> app/src-tauri/src/util/display_error.rs -> app/src-tauri/src/structs/error.rs`
- 2-file cycle: `app/src-tauri/src/structs/error.rs -> app/src-tauri/src/util/handle_args.rs -> app/src-tauri/src/structs/error.rs`
- 2-file cycle: `app/src-tauri/src/structs/error.rs -> common/src/io/archive.rs -> app/src-tauri/src/structs/error.rs`
- 2-file cycle: `app/src-tauri/src/structs/error.rs -> common/src/io/index.rs -> app/src-tauri/src/structs/error.rs`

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

## Communities (253 total, 30 thin omitted)

### Community 0 - "registry.ts"
Cohesion: 0.07
Nodes (17): eraser, laser, lasso, math, highlighter, pen, Palette, SizePresetsKey (+9 more)

### Community 1 - "registry.svelte.ts"
Cohesion: 0.19
Nodes (9): CommandRegistry, CommandScope, KeyContext, RegisteredCommand, isTypingTarget(), KeyLike, matchesShortcut(), ParsedShortcut (+1 more)

### Community 2 - "LassoManager"
Cohesion: 0.07
Nodes (4): recolorBlock(), LassoManager, runSelection(), nearLoop()

### Community 3 - "NoteCard.svelte"
Cohesion: 0.08
Nodes (31): dateFormat, dragged, {
    file,
    onclick,
    external = false,
    onremove,
    canDrag = false,
    dragItem,
    reorder,
    onDrop,
    notebookIndex,
    selecting = false,
    selected = false,
  }, item(), menu(), pinned, opening, setFolderOrder() (+23 more)

### Community 4 - "PageOverview.svelte"
Cohesion: 0.06
Nodes (49): clip, clipLabel, close(), drag, dragged, Drop, drop, editable (+41 more)

### Community 5 - "blocks.ts"
Cohesion: 0.05
Nodes (48): blockBounds(), blockInPolygon(), inside(), boundsCache, boundsOfPoints(), computeBounds(), mirrorBlock(), normalizeRotation() (+40 more)

### Community 6 - "scan"
Cohesion: 0.16
Nodes (17): answer(), answer_plugin_consent(), enable_plugin(), enabled_file_handlers(), enabled_plugins(), FileHandler, Found, list_plugins() (+9 more)

### Community 7 - "math.ts"
Cohesion: 0.07
Nodes (38): MathRequest, MathResult, MathShape, MathWorkerMessage, arm(), cache, Job, jobs (+30 more)

### Community 8 - "export.ts"
Cohesion: 0.05
Nodes (91): assetDataUrl(), {
    page,
    area,
    pixelWidth,
    background,
    only,
    keepTape = false,
  }, src, embedInSvg(), baseName(), canCopy(), canvasBytes(), copyExport() (+83 more)

### Community 9 - "ruler.ts"
Cohesion: 0.16
Nodes (18): along(), EDGE_MARGIN, GRIDS, gridStep(), hitRuler(), moveRuler(), normalize(), pointOn() (+10 more)

### Community 10 - "vectorPdf.ts"
Cohesion: 0.05
Nodes (82): {
    color,
    scale,
    pattern,
  }, guides, id, tile, rotatedCorners(), uncroppedRect(), buildVectorPdfPage(), drawBlockPdf() (+74 more)

### Community 11 - "notes.rs"
Cohesion: 0.10
Nodes (40): add_asset(), AppSteps, close_asset_session(), copy_assets(), Counting, is_library_note(), new_note(), open_and_emit() (+32 more)

### Community 12 - "Block"
Cohesion: 0.06
Nodes (47): v11_blocks(), run(), A4_HEIGHT, A4_WIDTH, a_page_uses_each_image_asset_once_and_ignores_text(), a_page_without_attachments_uses_none(), a_pdf_background_is_used_too(), BackgroundPattern (+39 more)

### Community 13 - "LassoMenu.svelte"
Cohesion: 0.03
Nodes (54): ARRANGE, arrangeOpen, barCovers, barFade, below, box, canStraighten, color (+46 more)

### Community 14 - "windows.rs"
Cohesion: 0.08
Nodes (27): focus_file_window(), leave_linked_note(), open_in_new_window(), open_linked_window(), quit(), ready(), register_open_file(), unregister_open_file() (+19 more)

### Community 15 - "DatePicker.svelte"
Cohesion: 0.11
Nodes (18): calendarEl, commitTime(), days, hours, id, minutes, month, monthFormat (+10 more)

### Community 16 - "CanvasManager"
Cohesion: 0.05
Nodes (25): plainBlock(), plainBlocks(), cachedImage(), imageKey(), imageScale(), pageDeps(), sameDeps(), columnBounds() (+17 more)

### Community 17 - "io/versions.rs"
Cohesion: 0.05
Nodes (59): a_conflict_that_never_clears_gives_up_and_keeps_the_target(), a_failed_rename_keeps_the_target_and_removes_the_temp_file(), a_failed_sync_never_renames_and_removes_the_temp_file(), a_lock_released_after_one_wait_lets_the_replace_succeed(), a_missing_temp_file_is_an_error_and_the_target_stays(), a_sharing_conflict_is_retried_with_the_backoff_until_it_passes(), a_target_held_open_keeps_its_content_and_the_temp_file_is_removed(), atomic_replace() (+51 more)

### Community 18 - "ColorPicker.svelte"
Cohesion: 0.11
Nodes (26): commit(), h, hexInput, hueColor, onHexBlur(), onHexInput(), onSvDown(), onSvMove() (+18 more)

### Community 19 - "Toolbar.svelte"
Cohesion: 0.05
Nodes (54): isCurrentPreset(), MAX_PRESETS, moveItem(), presetDot(), red, withoutPreset(), withPreset(), ALIGN_ORDER (+46 more)

### Community 20 - "NotebookDialogs.svelte"
Cohesion: 0.06
Nodes (34): allPages, busy, busyTicket, canConfirm, choosePicture(), close(), confirmLabel, coverDirty (+26 more)

### Community 21 - "PdfImportDialog.svelte"
Cohesion: 0.07
Nodes (31): PdfDestination, at, chosen, count, DESTINATIONS, mode, order, oversized (+23 more)

### Community 22 - "bundle"
Cohesion: 0.05
Nodes (38): app, security, windows, build, beforeBuildCommand, beforeDevCommand, devUrl, frontendDist (+30 more)

### Community 23 - "AppShell.svelte"
Cohesion: 0.03
Nodes (97): CommandDef, commandRegistry, { children }, hideChrome, attachments, count, inEditor, label (+89 more)

### Community 24 - "app_src_lib_tauri_bindings"
Cohesion: 0.06
Nodes (37): collabManager, quit(), checkSaveGuard(), handleSave(), keepSaved(), plainOf(), preview(), previewKey() (+29 more)

### Community 25 - "historyManager.svelte.ts"
Cohesion: 0.06
Nodes (36): LayerUpdate, MergedPages, mergeNotePages(), mergeBlocks(), mergePage(), storedBlock(), MergeOptions, NONE (+28 more)

### Community 26 - "export/[id]/+page.svelte"
Cohesion: 0.04
Nodes (50): ExportFormat, ExportMode, FORMAT_INFO, takeRequestedPages(), addRegion(), allPicked, background, backgroundColour (+42 more)

### Community 27 - "assets.rs"
Cohesion: 0.12
Nodes (30): a_closed_session_stores_nothing_and_ids_are_checked_first(), a_fetched_attachment_is_held_served_and_saved_like_an_added_one(), a_fetched_attachment_over_the_cap_is_refused_and_writes_nothing(), a_held_attachment_keeps_its_bytes_when_a_peer_sends_others(), a_partial_save_is_not_merged_into_a_file_saved_since_it_was_read(), a_partial_save_keeps_the_attachments_it_drops_for_undo(), a_partial_save_needs_a_full_save_without_a_revision_for_the_file(), a_partial_save_of_an_opened_note_reads_back_as_the_whole_note() (+22 more)

### Community 28 - "index.rs"
Cohesion: 0.09
Nodes (29): a_cover_is_listed_and_a_bad_picture_never_hides_the_note(), a_damaged_page_is_classified_as_damaged(), a_listing_carries_the_cover_text_and_icon(), a_v11_note_is_indexed_and_a_damaged_one_fails_only_on_open(), build_index(), classifies_problems(), classify(), detail() (+21 more)

### Community 29 - "RnpfError"
Cohesion: 0.06
Nodes (41): AssetBytes, check_page(), copy_raw_entry(), damaged_io(), decode_data_url(), decode_raw_zstd(), decode_zstd_frames(), decodes_data_urls() (+33 more)

### Community 30 - "Serialize"
Cohesion: 0.08
Nodes (23): get_defaults(), export_file(), export_files(), ExportedFile, finds_a_free_name(), free_path(), is_windows_reserved(), sanitize() (+15 more)

### Community 31 - "settings/+page.svelte"
Cohesion: 0.05
Nodes (37): SETTINGS_CATEGORIES, SETTINGS_JUMP_EVENT, SettingsCategoryId, VISIBLE_SETTINGS_CATEGORIES, aboutHasMatch, activeId, anyMatch, changingFolder (+29 more)

### Community 32 - "canvasController"
Cohesion: 0.20
Nodes (22): canvasController(), callHandler(), cancelInk(), endInk(), gestureNow(), inkDone(), inkMove(), isUIEvent() (+14 more)

### Community 33 - "platform/types.ts"
Cohesion: 0.07
Nodes (10): platform, PlatformAssets, PlatformBackend, PlatformCapabilities, PlatformChannel, PlatformCommands, PlatformShell, PlatformUpdate (+2 more)

### Community 34 - "legacy.rs"
Cohesion: 0.10
Nodes (30): sync_file(), a_declared_length_is_not_allocated_before_the_bytes_arrive(), backup_path(), checks_only_the_header_for_legacy_files(), convert(), gives_empty_notes_a_page_and_layer(), has_legacy_header(), leaves_other_files_alone() (+22 more)

### Community 35 - "LinksPanel.svelte"
Cohesion: 0.05
Nodes (52): h, left, menu, panel, top, w, LINK_PAGE_PICKER, ctx (+44 more)

### Community 37 - "with"
Cohesion: 0.05
Nodes (45): name, runs-on, steps, strategy, concurrency, cancel-in-progress, group, CGO_ENABLED (+37 more)

### Community 38 - "AssetStore and Attachment Sessions"
Cohesion: 0.08
Nodes (28): AssetStore and Attachment Sessions, Auto-Updater, Command Registry, UI Slots, and Quick Open, NoteData Data Model, Embedded Notebooks in Exports, Frontend State Singletons and Immutability Rule, Jot Notes, Layers, Rotation, and Non-Destructive Crop (+20 more)

### Community 39 - "#lib"
Cohesion: 0.02
Nodes (87): activeTab, close(), copied, handleJoin(), handleReceive(), inviteRole, joinInput, liveQr (+79 more)

### Community 40 - "shapes.ts"
Cohesion: 0.14
Nodes (21): boxCenter(), diagonal(), dist(), dragTransform(), EDGE_STEPS, edgePoints(), ellipseError(), findCorners() (+13 more)

### Community 41 - "commands/builtin.ts"
Cohesion: 0.04
Nodes (70): editable(), insertFormula(), openSettingsSection(), registerBuiltinCommands(), TOOL_KEYS, announcePluginInstall(), openNote(), compact (+62 more)

### Community 42 - "PenSettings.svelte"
Cohesion: 0.09
Nodes (20): BARREL_DOUBLE_OPTIONS, BARREL_OPTIONS, PRESSURE_OPTIONS, previewPoints, {
    query = "",
    hasMatch = $bindable(true),
  }, sameTwoTools, showPressure, showShiftScroll (+12 more)

### Community 43 - "Meta"
Cohesion: 0.07
Nodes (43): backlinks_follow_the_saved_notes(), Entry, most_recent_first(), note(), searchable(), SearchCache, a_note_with_no_links_to_it_has_no_backlinks(), a_note_without_an_id_is_not_linked_to_by_its_own_links() (+35 more)

### Community 44 - "Tabs.svelte"
Cohesion: 0.07
Nodes (29): assignTab(), barWidth, compact, exportTab(), hasActiveTab, hasTabs, horizontalWheel(), inMore() (+21 more)

### Community 45 - "app_src_lib_tauri_bindings_block"
Cohesion: 0.07
Nodes (30): LassoMode, Figure, MODES, {
    value,
    palette,
    ink,
    onchange,
    oncommit,
  }, DEFAULT_FILL, fillFields(), FillMode, isClosedShape() (+22 more)

### Community 46 - "paths.rs"
Cohesion: 0.07
Nodes (25): JotNote, JotPageRef, list_jot_notes(), load_jot_notes(), parse_jot_value(), save_jot_notes(), set_jot_notes(), create_main_window() (+17 more)

### Community 47 - "tape.ts"
Cohesion: 0.06
Nodes (48): COVER_PAD, coverTape(), makeTape(), removalMessage(), removeTapesFromLayers(), removeTapesFromPages(), REVEAL_DASH, REVEAL_FILL (+40 more)

### Community 48 - "RegionCanvas.svelte"
Cohesion: 0.12
Nodes (13): boxH, boxW, draft, extent, frozen, k, moveDrag(), ox (+5 more)

### Community 49 - "canvasManager.svelte.ts"
Cohesion: 0.04
Nodes (61): ActiveCollabSession, AssetReadyPayload, PEER_COLORS, RemoteUpdatePayload, RoleChangedPayload, ShareTicket, TicketChangedPayload, TrackedPeer (+53 more)

### Community 50 - "collab.rs"
Cohesion: 0.04
Nodes (80): a_bad_colour_falls_back_to_the_default(), a_full_set_of_live_peers_refuses_a_new_one_until_the_ttl_passes(), a_known_peer_is_refreshed_and_keeps_its_place(), a_peer_id_that_is_not_a_key_has_no_canonical_form(), a_presence_needs_a_usable_page(), a_settings_relay_is_trimmed_and_must_be_https(), a_well_formed_presence_passes_unchanged(), ActiveSession (+72 more)

### Community 51 - "actions.svelte.ts"
Cohesion: 0.07
Nodes (53): confirm(), chooseCover(), editable, pinned, tab, titleSnapshot, visible, busy (+45 more)

### Community 52 - "handle_drag_drop.rs"
Cohesion: 0.09
Nodes (26): DragDropFileEvent, is_plugin_archive(), Result, Result<T>, ResultExt, ArgsError, InvalidPath, decode_file_uri() (+18 more)

### Community 53 - "CropDialog.svelte"
Cohesion: 0.07
Nodes (38): apply(), atHome, clamp(), CORNERS, DragMode, EDGES, home, loaded (+30 more)

### Community 54 - "library.rs"
Cohesion: 0.09
Nodes (30): checked_note_path(), only_notes_inside_the_folder_are_accepted(), a_colour_change_passes_the_text_through_and_normalises_it(), a_cover_change_is_refused_only_for_a_note_another_live_window_holds(), a_cover_change_keeps_replaces_or_removes_the_picture(), a_cover_change_refuses_what_the_note_would_not_keep(), a_cover_with_only_text_survives_removing_its_picture(), color_style() (+22 more)

### Community 55 - "library_state.rs"
Cohesion: 0.18
Nodes (24): clear_recent_files(), compares_paths_like_the_file_system(), DATA_LOCK, entry(), FOLDER_ORDER_KEY, get_folder_orders(), get_pinned_files(), get_recent_files() (+16 more)

### Community 56 - "archive.rs"
Cohesion: 0.07
Nodes (81): a_cover_picture_can_be_set_on_an_older_file(), a_full_save_over_the_limit_leaves_the_note_and_exact_limit_saves(), a_listing_reads_a_cover_picture_only_when_it_is_a_small_raster(), a_meta_change_naming_a_picture_the_note_lacks_leaves_the_note_alone(), a_note_over_the_page_cap_is_not_written(), a_page_with_ink_is_named_with_the_suffix(), a_read_refuses_zero_delta_points_past_its_limit(), a_save_keeps_the_cover_picture_and_drops_a_replaced_one() (+73 more)

### Community 57 - "migrate.rs"
Cohesion: 0.12
Nodes (30): a_v10_build_reports_a_v11_file_as_newer(), crop_rects_round_trip(), CURRENT_VERSION, current_version_is_untouched(), filled_strokes_round_trip(), migrate_content(), migrate_state(), migrates_v2_strokes() (+22 more)

### Community 58 - "TextEditorOverlay.svelte"
Cohesion: 0.05
Nodes (82): DollarMath, DollarPiece, findDollarMath(), isCloser(), isOpener(), matchAt(), runsToDollarText(), scan() (+74 more)

### Community 59 - "releaseNotes.ts"
Cohesion: 0.38
Nodes (4): InlinePart, NoteBlock, parseInline(), parseReleaseNotes()

### Community 60 - "Assets"
Cohesion: 0.16
Nodes (10): Chosen, Assets, InkColor, contains(), InkCache, intersect(), Placement, sameBounds() (+2 more)

### Community 61 - "FileBrowser.svelte"
Cohesion: 0.08
Nodes (23): afterDrop(), clearSelection(), crumbs, customOrder, dateFormat, files, folders, fs (+15 more)

### Community 62 - "draw.ts"
Cohesion: 0.11
Nodes (29): blockVisibleIn(), strokeFill(), lineBand(), drawBlock(), drawBlocks(), drawCoveredTapes(), drawInlineMath(), drawLayer() (+21 more)

### Community 63 - "GoodNotes Archive Format (.goodnotes)"
Cohesion: 0.16
Nodes (21): Apple LZ4 Block Framing (bv41), Connector / Line Element (Kind 22), GoodNotes Page Coordinate System (132 units/inch), GoodNotes Archive Format (.goodnotes), Image Element (Kind 1), index.events.pb (Document Operation Log), Archive Index Streams (index.notes.pb, index.attachments.pb, index.search.pb), Legacy RTF Text Box Element (Kind 8) (+13 more)

### Community 64 - "binary.ts"
Cohesion: 0.14
Nodes (21): bv41(), delimited(), f64(), fail(), lz4Block(), length(), magic(), Node (+13 more)

### Community 65 - "routes/+layout.svelte"
Cohesion: 0.14
Nodes (7): AUDIENCE, GESTURE_EVENTS, installPageZoomGuard(), nudgedViewport(), resetPageZoom(), { children }, label

### Community 66 - "bump.ts"
Cohesion: 0.08
Nodes (19): args, root, run, current, edits, esc, files, json (+11 more)

### Community 67 - "web.ts"
Cohesion: 0.08
Nodes (18): ALLOWED_LINK_PROTOCOLS, DEFAULT_SETTINGS, fileCopyWarning(), folderOrderMap(), FolderOrders, InspectedNotePayload, noopUnlisten(), NoteMetaPayload (+10 more)

### Community 68 - "convert.ts"
Cohesion: 0.28
Nodes (15): appFont(), blocks(), centreLine(), hex(), median(), PRESETS, pressureFor(), quadPoints() (+7 more)

### Community 69 - "StudyReview.svelte"
Cohesion: 0.06
Nodes (44): applyCardsMessage(), CardsMessage, LinkedNotesManager, myLabel(), savedMessage(), send(), DeckScope, dueCards() (+36 more)

### Community 70 - "convert.test.ts"
Cohesion: 0.11
Nodes (21): convert(), blob(), media(), SCALE, BOX, boxOf(), notebook(), textOf() (+13 more)

### Community 71 - "FileSystemNavigator"
Cohesion: 0.14
Nodes (7): count(), FileSystemNavigator, walk(), FolderEntry, getAllFolders(), isFile(), isFolder()

### Community 72 - "structs/settings.rs"
Cohesion: 0.06
Nodes (42): get_settings(), load_settings(), save_settings(), set_settings(), DroppedFile, DroppedFiles, GoToPage, SettingsUpdate (+34 more)

### Community 73 - "publish"
Cohesion: 0.09
Nodes (21): GH_REPO, GH_TOKEN, RELEASE_BODY, TAG, jobs, publish, name, on (+13 more)

### Community 74 - "pdfWriter.ts"
Cohesion: 0.11
Nodes (26): base64ToBytes(), CHUNK_TYPE, crc32(), CRC_TABLE, embedInPng(), extractEmbeddedRnpf(), extractFromPdf(), extractFromPng() (+18 more)

### Community 75 - "partial.rs"
Cohesion: 0.13
Nodes (56): AssetFile, a_damaged_text_entry_needs_a_full_save(), a_damaged_unchanged_page_needs_a_full_save(), a_manifest_entry_missing_from_the_file_needs_a_full_save(), a_missing_or_unreadable_file_needs_a_full_save(), a_page_order_the_file_cannot_take_needs_a_full_save(), a_partial_save_counts_verbose_sizes_of_kept_and_changed_pages(), a_partial_save_keeps_the_cover_picture_and_drops_a_replaced_one() (+48 more)

### Community 76 - "editor/svg.ts"
Cohesion: 0.10
Nodes (29): arcLengths(), dedupePoints(), denoise(), gridStep(), staircase, eraseEntry(), bakeForRotation(), bakeStroke() (+21 more)

### Community 77 - "inkColor.ts"
Cohesion: 0.11
Nodes (27): ExportOptions, ink(), adapt(), adaptInk(), cache, contrast(), displayPaper(), flip() (+19 more)

### Community 78 - "features.ts"
Cohesion: 0.04
Nodes (47): PORT, Report, scribble(), sleep(), Target, until(), settle(), bad (+39 more)

### Community 79 - "collab_assets.rs"
Cohesion: 0.06
Nodes (45): a_failed_fetch_retries_after_2_4_8_and_16_seconds_then_gives_up(), a_fetch_that_is_not_running_finishes_nothing(), a_given_up_attachment_frees_its_place_under_the_caps(), a_given_up_attachment_is_queued_again_by_the_next_manifest_without_counting_twice(), a_held_attachment_is_described_by_its_bytes_and_one_not_held_is_left_out(), a_stored_attachment_still_counts_under_the_caps(), an_attachment_is_queued_once_however_often_the_room_lists_it(), an_attachment_no_peer_can_serve_is_not_queued() (+37 more)

### Community 80 - "FolderPicker.svelte"
Cohesion: 0.14
Nodes (14): active, folders, {
    id,
    value = $bindable(),
    onchange,
  }, keydown(), normalize(), open, Option, options (+6 more)

### Community 81 - "driver.rs"
Cohesion: 0.05
Nodes (57): a_behind_delta_a_move_and_the_guest_timer_pull_from_the_host_only(), a_changed_notice_counts_when_it_is_signed_and_its_author_writes_or_is_ahead(), a_gap_and_a_lagged_request_share_one_pull_that_asks_the_host_next(), a_gap_or_a_change_asks_its_author_first_and_the_host_after(), a_lagged_guest_asks_the_host_and_a_lagged_host_asks_the_writers_it_heard_last(), a_presence_is_news_only_when_its_number_rises_or_the_peer_went_quiet(), a_removal_of_this_peer_ends_its_session(), a_room_removal_of_another_peer_is_a_departure() (+49 more)

### Community 82 - "iOS AppIcon Asset Set (Notes+ Red-Orange to Yellow Gradient Diagonal Pencil and Plus Motif)"
Cohesion: 0.12
Nodes (19): iOS AppIcon 20x20@1x (20x20px Notifications, Diagonal Gradient Pencil & Plus), iOS AppIcon 20x20@2x-1 (40x40px Notifications Variant, Diagonal Gradient Pencil & Plus), iOS AppIcon 20x20@2x (40x40px Notifications, Diagonal Gradient Pencil & Plus), iOS AppIcon 20x20@3x (60x60px Notifications, Diagonal Gradient Pencil & Plus), iOS AppIcon 29x29@1x (29x29px Settings, Diagonal Gradient Pencil & Plus), iOS AppIcon 29x29@2x-1 (58x58px Settings Variant, Diagonal Gradient Pencil & Plus), iOS AppIcon 29x29@2x (58x58px Settings, Diagonal Gradient Pencil & Plus), iOS AppIcon 29x29@3x (87x87px Settings, Diagonal Gradient Pencil & Plus) (+11 more)

### Community 83 - "readNotebook"
Cohesion: 0.25
Nodes (9): str(), index(), readNotebook(), activate(), importGoodNotes(), mime(), fail(), Zip (+1 more)

### Community 84 - "CollabError"
Cohesion: 0.06
Nodes (38): check_assets(), write_assets(), ASSET_MIMES, AssetInfo, check_ticket_len(), CollabChange, CollabError, InvalidAsset (+30 more)

### Community 85 - "assertNever"
Cohesion: 0.16
Nodes (11): assertNever(), blockColor(), coarseKey(), computeShapeKey(), isCopyOffset(), keys, origin(), shapeKey() (+3 more)

### Community 86 - "goodnotes.ts"
Cohesion: 0.15
Nodes (31): bytes(), f32(), num(), pb(), sub(), TplValue, A4, connector() (+23 more)

### Community 87 - "mathShape.ts"
Cohesion: 0.08
Nodes (51): applyMatrix(), ARITY, counterClockwise(), doubleArea(), extend(), fmt(), IDENTITY, MathBox (+43 more)

### Community 88 - "regions.ts"
Cohesion: 0.21
Nodes (15): chooseFormat(), icon(), coverContent(), FIXED_FORMATS, FixedFormat, fixedFormat(), FREE, isFree() (+7 more)

### Community 89 - "vitest"
Cohesion: 0.08
Nodes (32): revisions, mapPoint(), StrokeBlock, anchor, cursiveWord(), gauss(), ink(), InkOptions (+24 more)

### Community 90 - "room.rs"
Cohesion: 0.07
Nodes (43): a_transfer_gets_time_for_its_size_and_the_time_is_bounded(), an_attachment_is_asked_of_the_host_and_then_its_origin_only_when_admitted(), ASSET_BASE_TIMEOUT, asset_candidates(), ASSET_MAX_TRANSFER_TIMEOUT, ASSET_MIN_RATE, ASSET_TEST_TIMEOUT, authorize_delta() (+35 more)

### Community 91 - "app/package.json"
Cohesion: 0.05
Nodes (57): dependencies, @mathjax/mathjax-mhchem-font-extension@4.1.3, @mathjax/mathjax-newcm-font@4.1.3, @mathjax/src@4.1.3, pdfjs-dist@^6, qrcode-generator@^2.0.4, @tauri-apps/api@^2.12.5, @tauri-apps/plugin-opener@^2.7.3 (+49 more)

### Community 92 - "JotPagePicker.svelte"
Cohesion: 0.05
Nodes (42): back(), choose(), chosen, close(), contentKey(), {
    current,
    onPick,
    onPickNote,
    heading = "Link a page",
    here = false,
    overlay = JOT_PAGE_PICKER,
  }, focusPages(), linkNotebook() (+34 more)

### Community 93 - "Notes+ Android Adaptive Launcher Icon Set (Diagonal Yellow-to-Red Pencil with Bottom-Right Orange Plus)"
Cohesion: 0.31
Nodes (16): Android hdpi Adaptive Foreground Icon (Notes+ Warm-Gradient Pencil & Plus), Android hdpi Launcher Icon (Notes+ Warm-Gradient Pencil & Plus), Android hdpi Round Launcher Icon (Circular-Cropped Pencil & Plus), Android mdpi Adaptive Foreground Icon (Notes+ Warm-Gradient Pencil & Plus), Android mdpi Launcher Icon (Notes+ Warm-Gradient Pencil & Plus), Android mdpi Round Launcher Icon (Circular-Cropped Pencil & Plus), Android xhdpi Adaptive Foreground Icon (Notes+ Warm-Gradient Pencil & Plus), Android xhdpi Launcher Icon (Notes+ Warm-Gradient Pencil & Plus) (+8 more)

### Community 94 - "Notes+ Master Desktop App Icon PNG (Tauri Master Raster)"
Cohesion: 0.13
Nodes (15): Notes+ Desktop App Icon 128x128 PNG, Notes+ Desktop App Icon 128x128@2x HiDPI PNG, Notes+ Desktop App Icon 32x32 PNG, Notes+ Desktop App Icon 64x64 PNG, Notes+ Master Desktop App Icon PNG (Tauri Master Raster), Notes+ Windows Store Square107x107Logo PNG, Notes+ Windows Store Square142x142Logo PNG, Notes+ Windows Store Square150x150Logo PNG (+7 more)

### Community 95 - "common-wasm/src/lib.rs"
Cohesion: 0.07
Nodes (39): a_meta_patch_sets_replaces_and_clears_the_cover(), AssetOutput, backlinks_json(), backlinks_list_the_most_recently_edited_note_first(), bad_patch(), caps_the_raw_bytes_of_all_assets_at_once(), classify_rnpf_error(), damage_entry() (+31 more)

### Community 96 - "main.go"
Cohesion: 0.06
Nodes (21): acceptsEncoding(), cacheControl(), cleanPath(), contentType(), fileIn(), isRegular(), logRequests(), main() (+13 more)

### Community 97 - "figures.ts"
Cohesion: 0.21
Nodes (10): arrowHead(), axis(), FIGURE_LABELS, figureIcon(), FIGURES, figureShapes(), ORIGIN_3D, shapeSvgPath() (+2 more)

### Community 98 - "present.rs"
Cohesion: 0.24
Nodes (8): AUDIENCE, PRESENTER, presenter_closed(), Presenting, set_presenter(), start_presenting(), stop_presenting(), PresentEnded

### Community 99 - "commands/versions.rs"
Cohesion: 0.44
Nodes (10): dir_for(), keep_version(), list_versions(), note_id(), NoteVersion, open_version_copy(), prune_versions(), restore_version() (+2 more)

### Community 100 - "iroh_net.rs"
Cohesion: 0.06
Nodes (13): a_shared_notebook_is_fetched_from_its_sharer(), asset_hash(), asset_info(), asset_info_describes_the_bytes_it_was_made_from(), BLOB_TIMEOUT, check_blob_size(), check_blob_size_enforces_the_transfer_limit(), IrohCollabNode (+5 more)

### Community 101 - "savePlan.test.ts"
Cohesion: 0.07
Nodes (26): ChangedPages, changedPages(), differs(), PageKey, pageKey(), pageKeys(), Plain, SavedPages (+18 more)

### Community 102 - "pageCopy.ts"
Cohesion: 0.16
Nodes (14): blockAsset(), usedAssets(), absolutizeLinks(), absolutizePage(), isPasteBack(), keptPageIds(), mapBlocks(), pageAssets() (+6 more)

### Community 103 - "importedNote.ts"
Cohesion: 0.16
Nodes (17): clampFontSize(), color(), finite(), importedFont(), runsOf(), template, toBlock(), toPage() (+9 more)

### Community 104 - "importNotebook"
Cohesion: 0.33
Nodes (5): errorText(), importNotebook(), MediaStore, sniff(), ImportedMedia

### Community 105 - "JotStore"
Cohesion: 0.16
Nodes (5): insertJotAt(), takeJot(), list, cleaned(), JotStore

### Community 106 - "IrohCollabNode"
Cohesion: 0.09
Nodes (27): Admission, fetch_from(), finish_stream(), hex_encode(), hex_helpers_accept_only_lowercase_32_byte_values(), host_unreachable(), IrohCollabNode, lying_peer() (+19 more)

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
Cohesion: 0.08
Nodes (34): a_new_snapshot_starts_at_seq_one_and_epoch_zero(), a_snapshot_that_names_the_host_is_refused_whatever_its_seq(), accept_policy_for_host(), admit_is_idempotent_and_only_a_new_admission_bumps_seq(), admit_refuses_banned_peers_and_a_full_room(), AdmitError, Banned, Full (+26 more)

### Community 111 - "present/+page.svelte"
Cohesion: 0.08
Nodes (28): clearTextBounds(), clearTextLayouts(), applyPatch(), makePatch(), PagePatch, Presenter, PRESENT_EVENT, PresentMessage (+20 more)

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

### Community 116 - "zoomBoxManager.svelte.ts"
Cohesion: 0.06
Nodes (35): HoldReorder, HoldReorderOptions, Press, seg(), ZoomBoxManager, btnOn(), ADVANCE_STEP, advanceThreshold() (+27 more)

### Community 117 - "CollabDoc"
Cohesion: 0.20
Nodes (33): a_corrupt_shell_is_left_out_of_the_note_and_kept_by_a_structural_write(), a_middle_insert_lands_after_its_predecessor(), a_new_block_the_order_does_not_name_goes_to_the_end(), added(), an_attachment_is_registered_in_the_same_update_as_the_change(), appending_or_removing_one_block_on_a_large_layer_sends_a_small_update(), apply_update_reports_a_gap_until_the_missing_update_arrives(), asset_info() (+25 more)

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
Cohesion: 0.11
Nodes (26): Arrange, arrange(), blocks, Similarity, isSelectionTap(), HandleAxis, ROTATE_HANDLE_PX, NO_CHANGE (+18 more)

### Community 122 - "links.ts"
Cohesion: 0.06
Nodes (52): here(), linkNote(), linkPage(), merged, selectLinkGroup(), blockLink(), canCarryLink, deletedPageNotice() (+44 more)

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

### Community 127 - "ColorInput.svelte"
Cohesion: 0.33
Nodes (3): draft, {
    id,
    value = $bindable(),
    onChange,
    label,
    description,
    placeholder,
  }, {
    value = $bindable(),
    onchange,
  }

### Community 128 - ".new"
Cohesion: 0.16
Nodes (42): a_change_that_cannot_be_announced_is_resent_every_five_seconds_until_it_goes(), a_demotion_does_not_move_the_room(), a_guest_follows_a_kick_by_pulling_the_new_topic_from_the_host_first(), a_guest_that_cannot_catch_up_is_told_to_leave(), a_guest_that_cannot_reach_the_host_for_a_move_is_told_to_leave(), a_guest_that_was_removed_ends_and_never_follows_the_move(), a_host_that_cannot_catch_up_warns_once_a_minute_and_stays(), a_kick_moves_the_host_to_a_new_topic_once_its_policy_is_on_the_old_one() (+34 more)

### Community 129 - "doc.rs"
Cohesion: 0.09
Nodes (28): apply_layer_diff_to_txn(), array_ids(), in_order_plan(), layer_blocks_key(), layer_ids_of(), layer_order(), layer_order_key(), lis_keep() (+20 more)

### Community 130 - "default.json"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

### Community 131 - "plugin-consent.json"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

### Community 132 - "draft"
Cohesion: 0.33
Nodes (6): name, needs, outputs, runs-on, draft, id

### Community 134 - "GossipTransport"
Cohesion: 0.09
Nodes (25): a_change_too_big_for_gossip_reaches_the_peers_as_a_changed_notice_and_a_pull(), a_dropped_delta_is_recovered_by_pulling_the_state_it_was_missing(), a_kicked_peer_never_learns_the_new_topic_and_cannot_rejoin(), a_moved_guest_keeps_editing_on_the_new_topic(), a_removed_peer_is_told_and_its_driver_ends(), after_a_kick_the_remaining_peer_learns_the_new_topic_and_keeps_syncing(), append_text(), broadcast_changed() (+17 more)

### Community 135 - "createWebBackend"
Cohesion: 0.09
Nodes (28): createWebBackend(), adoptFolder(), currentNotebooksLocation(), emitDialog(), emitError(), getChannel(), handleDrop(), handleStoreError() (+20 more)

### Community 136 - "notes"
Cohesion: 0.40
Nodes (5): notes, name, outputs, runs-on, body

### Community 137 - "cover.ts"
Cohesion: 0.10
Nodes (34): {
    color,
    image,
    title,
    subtitle,
    icon,
    small = false,
  }, glyph, key, changeCover(), COVER_BG, COVER_COLORS, COVER_ENCODINGS, COVER_H (+26 more)

### Community 138 - "tauri.release.conf.json"
Cohesion: 0.50
Nodes (3): bundle, createUpdaterArtifacts, $schema

### Community 144 - "common"
Cohesion: 0.60
Nodes (5): collab, collab-wasm, common, common-wasm, rednotes-plus

### Community 146 - "manifest.rs"
Cohesion: 0.14
Nodes (30): a_damaged_page_is_an_error_not_a_panic(), a_manifest_entry_missing_from_the_archive_is_damaged(), a_page_must_be_the_one_its_manifest_entry_names(), a_verbose_page_entry_still_reads(), an_entry_whose_ink_does_not_match_its_strokes_is_damaged(), duplicate_page_ids_are_damaged(), in_memory_failure_paths(), manifest_of_refs() (+22 more)

### Community 151 - "text.ts"
Cohesion: 0.08
Nodes (36): getMathShape(), keyOf(), sameRuns(), trimRunsEnd(), baselineOf(), blockLocalPoint(), cache, estimateMathEm() (+28 more)

### Community 152 - "resync.rs"
Cohesion: 0.07
Nodes (17): a_fresh_schedule_after_giving_up_starts_normally(), MIN_PULL_INTERVAL_MS, Next, GiveUp, Idle, Retry, PullReason, Behind (+9 more)

### Community 153 - "with"
Cohesion: 0.05
Nodes (40): concurrency, cancel-in-progress, group, OWNER, TAGS, name, permissions, runs-on (+32 more)

### Community 154 - "wire.rs"
Cohesion: 0.08
Nodes (37): share_ticket_rejects_empty_hash_or_peer(), a_maximal_snapshot_fits_the_policy_cap(), changed_payload(), check_signed_policy_len(), check_ticket_len(), delta_payload(), encode_frame(), frame_len() (+29 more)

### Community 155 - "CollabManager"
Cohesion: 0.09
Nodes (4): CollabManager, colorForPeer(), PendingIds, bumpAsset()

### Community 156 - "licenses.ts"
Cohesion: 0.08
Nodes (33): appDir, cargoDrafts(), CargoMetadata, cargoMetadata(), CargoPackage, data, Draft, drafts (+25 more)

### Community 157 - "plugins.rs"
Cohesion: 0.07
Nodes (28): a_capped_read_stops_one_byte_past_the_limit_however_long_the_entry(), an_install_is_announced_to_one_editor_window(), announce_install(), announce_target(), API_VERSION, CONSENT_FILE, CONSENT_LOCK, CONSENT_WINDOW (+20 more)

### Community 158 - "writing.ts"
Cohesion: 0.13
Nodes (30): median(), nearestAxis(), percentile(), profileSharpness(), sharpestAngle(), theilSen(), around(), attachAsRider() (+22 more)

### Community 159 - "images.ts"
Cohesion: 0.10
Nodes (19): ByteLru, bucketPx(), decodeSize(), imageSizeFromBytes(), Size, decodeSized(), FULL_IMAGES, getImage() (+11 more)

### Community 160 - "webSvg.ts"
Cohesion: 0.11
Nodes (22): browserSvgDom(), cleanCss(), cleanSvgTree(), compact(), descendants(), isHrefAttr(), isSafeCssUrl(), isSafeHref() (+14 more)

### Community 161 - "introduce"
Cohesion: 0.20
Nodes (28): a_busy_host_refuses_and_a_join_retries_until_it_has_room(), a_delta_is_checked_against_the_policy_its_author_saw(), a_demoted_peer_that_rejoins_with_its_key_stays_a_viewer(), a_joined_peer_pulls_from_another_peer_that_is_admitted(), a_joined_peer_that_is_not_the_host_refuses_joins(), a_kicked_peer_is_refused_on_join_and_on_pull(), a_pull_reply_names_the_topic_and_policy_of_the_host(), a_wrong_invite_is_refused_and_no_state_is_served() (+20 more)

### Community 162 - "RoomShared"
Cohesion: 0.11
Nodes (11): Pair, Trio, JoinedRoom, OpenedRoom, PolicyState, RoomEvent, PolicyChanged, RoomShared (+3 more)

### Community 163 - "NeedsFull"
Cohesion: 0.12
Nodes (29): aligned_text(), check_asset_sources(), NeedsFull, BadPageOrder, DamagedEntry, DamagedManifest, MissingEntry, NotCurrentVersion (+21 more)

### Community 164 - "webFsStore.ts"
Cohesion: 0.11
Nodes (9): FsAccessBlobStore, FsDirectoryHandle, FsFileHandle, isNotFound(), isSafeNoteFilename(), pickDirectoryHandle(), requestDirectoryPermission(), supportsDirectoryPicker() (+1 more)

### Community 165 - "temp"
Cohesion: 0.14
Nodes (31): a_failed_move_aside_keeps_the_whole_plugin(), clear_data_in(), clear_data_refuses_a_junction_standing_in_for_a_plugin(), clear_plugin_data_deletes_only_data_json(), consent_is_bound_to_the_code(), details_in(), folder_bytes(), folder_walk_stops_at_the_entry_cap() (+23 more)

### Community 166 - "data.rs"
Cohesion: 0.17
Nodes (24): current_location(), CUSTOM_NOTEBOOKS_DIR, custom_notebooks_dir(), default_notebooks_dir(), ensure_notebooks_dir(), get_notebooks(), get_notebooks_location(), grant_notebooks_access() (+16 more)

### Community 167 - "note.rs"
Cohesion: 0.14
Nodes (20): Layer, LayerKind, Content, Pattern, Pdf, duplicate_tapes(), is_drawing(), normalize_fixes_page_ids_and_folded_sections() (+12 more)

### Community 168 - "MathEditor.svelte"
Cohesion: 0.08
Nodes (26): inlinePopoverPlacement(), blockPopoverPlacement(), blockStatus, cancel(), canvasOrigin, committing, d, done() (+18 more)

### Community 169 - "host_with_assets"
Cohesion: 0.21
Nodes (20): SessionAssets, a_guest_fetches_an_attachment_the_host_holds_and_it_matches(), a_host_that_holds_other_bytes_ends_the_fetch(), a_host_that_is_serving_its_limit_of_attachments_says_busy(), a_host_without_the_attachment_and_no_origin_gives_an_error_not_bytes(), a_host_without_the_attachment_hands_the_fetch_to_its_origin(), a_peer_that_never_joined_is_refused_with_nothing_read(), a_reply_with_another_mime_or_size_is_refused_before_its_body_is_read() (+12 more)

### Community 170 - "SessionCore"
Cohesion: 0.16
Nodes (6): PeerLeft, Notify, SessionCore, UpdateGate, canonical_peer_id(), Pulled

### Community 171 - "smooth.ts"
Cohesion: 0.15
Nodes (24): arcLengths(), bernstein(), blendPoints(), chainPoints(), cornerTip(), displaces(), dist(), distToPolyline() (+16 more)

### Community 172 - "dialog.rs"
Cohesion: 0.13
Nodes (21): DialogEvent, AppError, Args, Index, Rnpf, Tauri, APP_HANDLE, get() (+13 more)

### Community 173 - "lint.ts"
Cohesion: 0.13
Nodes (17): app, pkg, problems, read(), sources, directTauriImports(), eventsWithoutWrapper(), eventWrapperNames() (+9 more)

### Community 174 - "WebAssetManager"
Cohesion: 0.12
Nodes (12): WebBackendOptions, base64ToBytes(), bytesToBase64(), decodeDataUrl(), isValidAssetId(), ObjectUrlApi, SAFE_ASSET_MIMES, safeAssetMime() (+4 more)

### Community 175 - "PluginsSettings.svelte"
Cohesion: 0.10
Nodes (19): asking, busy, clearData(), confirmAsk(), confirmOpen, details, expanded, loadDetails() (+11 more)

### Community 176 - "ZoomWritingBox.svelte"
Cohesion: 0.09
Nodes (21): ADVANCE_ZONE, advanceLeft, box, canvas, open, { part }, preview, scale (+13 more)

### Community 177 - "web.test.ts"
Cohesion: 0.09
Nodes (10): CollabWasm, loadCollabWasm(), load(), isSafeNoteId(), hasWasmBuild, loadTestWasm(), makeFakeUrls(), setup() (+2 more)

### Community 178 - "isContentLayer"
Cohesion: 0.13
Nodes (12): layerMenu(), startRename(), LayerRef, resolveActiveLayer(), a, b, bg, layers (+4 more)

### Community 179 - "mathEdit.ts"
Cohesion: 0.13
Nodes (18): decideMathCommit(), failedMathSize(), mathBlockAt(), mathBlockFromEdit(), mathBlockSize(), MathBox, MathCommit, MathEdit (+10 more)

### Community 180 - "AppHandle"
Cohesion: 0.18
Nodes (20): change_consent(), clear_plugin_data(), consent_path(), disable_plugin(), editor_only(), get_plugin_data(), install_plugin_archive(), install_plugin_dialog() (+12 more)

### Community 181 - "meta.rs"
Cohesion: 0.14
Nodes (16): icon, a_cover_reads_and_its_picture_is_the_asset_meta_uses(), a_cover_this_build_does_not_understand_reads_as_none(), a_cover_with_only_text_or_only_an_icon_is_a_cover(), a_note_without_a_cover_reads_and_writes_as_before(), bad_text_or_icon_reads_as_absent_and_the_other_parts_stay(), cleans_up_tags(), cover_text_is_cleaned_and_cut_at_80_characters() (+8 more)

### Community 182 - "penButtons.ts"
Cohesion: 0.14
Nodes (17): BARREL_TAP_MAX_DIST, BARREL_TAP_MAX_MOVE, BARREL_TAP_MAX_MS, BarrelAction, BUTTON_AUXILIARY, BUTTON_ERASER, BUTTON_PRIMARY, BUTTON_SECONDARY (+9 more)

### Community 184 - "Point2D"
Cohesion: 0.12
Nodes (8): EdgeLine, RulerPose, ScaleHandle, RulerManager, Ink, WritingLine, Press, Point2D

### Community 185 - "thumbQueue.ts"
Cohesion: 0.14
Nodes (14): createThumbQueue(), cancel(), finish(), forget(), pump(), startNext(), depsKey(), Idle (+6 more)

### Community 186 - "licenseSources.ts"
Cohesion: 0.13
Nodes (16): appDir, data, npmPackageJson, byClass(), BUNDLED_DEV_DEPENDENCIES, cargoLockHash(), classifyLicence(), expression() (+8 more)

### Community 187 - "tabBarLayout.ts"
Cohesion: 0.11
Nodes (15): BarAction, barChromeWidth(), BarPlan, MIN_TAB_AREA, planBar(), revealOffset(), WIDE_MERGED, revealActive() (+7 more)

### Community 188 - "MemoryBlobStore"
Cohesion: 0.16
Nodes (4): createDefaultBlobStore(), IndexedDbBlobStore, MemoryBlobStore, txDone()

### Community 189 - "Tooltip.svelte"
Cohesion: 0.17
Nodes (16): attach(), show(), hide(), parts, reposition(), restoreTitle(), suppressTitle(), text (+8 more)

### Community 191 - "RefuseReason"
Cohesion: 0.12
Nodes (16): read_refusal(), refused_with_asset(), AssetRequest, AssetResponse, Found, Missing, Refused, RefuseReason (+8 more)

### Community 192 - "Page"
Cohesion: 0.17
Nodes (4): Page, Data model and file format, Data model (`common/src/structs/data/`), File format: `.rnpf`

### Community 193 - "SegmentedControl.svelte"
Cohesion: 0.17
Nodes (14): highlightStyle(), keyTarget(), SegmentOption, tabStop(), none, buttons, choose(), cols (+6 more)

### Community 194 - "slots.svelte.ts"
Cohesion: 0.20
Nodes (8): CommandIcon, SlotItem, withItem(), Live, live(), SidebarItem, Slot, ToolbarItem

### Community 196 - "Slider.svelte"
Cohesion: 0.18
Nodes (14): cancel(), decimals, down(), dragging, el, fraction, key(), move() (+6 more)

### Community 197 - "PageRail.svelte"
Cohesion: 0.16
Nodes (14): current, down(), dragging, left, move(), n, pageAt(), pages (+6 more)

### Community 198 - "unloadGuard.test.ts"
Cohesion: 0.20
Nodes (12): flushableTabs(), GuardedTab, installUnloadGuard(), flush(), onBeforeUnload(), onVisibilityChange(), needsLeaveGuard(), dirty (+4 more)

### Community 199 - "RoomRegistry"
Cohesion: 0.19
Nodes (3): RoomAssetProtocol, RoomRegistry, RoomSyncProtocol

### Community 200 - "embedNote.test.ts"
Cohesion: 0.21
Nodes (11): embeddedNote(), EmbedJob, EmbedOptions, full, keepAll, page(), stroke(), PrivacyOptions (+3 more)

### Community 201 - "install_with_limits"
Cohesion: 0.20
Nodes (13): a_consent_write_that_fails_changes_nothing_and_leaves_no_temporary_file(), a_file_that_is_larger_than_it_declares_is_refused_while_extracting(), a_manifest_over_its_limit_is_refused(), a_manifest_that_lies_about_its_size_is_refused_while_read(), a_package_with_too_many_files_is_refused_and_leaves_nothing_behind(), check_declared(), install_with_limits(), installed_version() (+5 more)

### Community 202 - "Dev orchestrator (main model)"
Cohesion: 0.17
Nodes (11): Advisor, Dev orchestrator (main model), Final report, Models, Parallel work, Preparing, Review, The brief (+3 more)

### Community 203 - "RegionList.svelte"
Cohesion: 0.17
Nodes (5): drag, {
    regions,
    selected = $bindable(),
    offset = 0,
    onreorder,
    onremove,
  }, rowHeight, target, formatLabel()

### Community 204 - "mathSnippets.ts"
Cohesion: 0.26
Nodes (8): insertSnippet(), nextSlot(), PaletteItem, PaletteTab, slotsOf(), SnippetEdit, SYMBOL_TABS, insertSymbol()

### Community 205 - "webSaveFile.ts"
Cohesion: 0.20
Nodes (7): FsWritable, chooseSaveFile(), FsSaveFileHandle, NOTEBOOK_TYPES, SaveFilePickerOptions, SaveTarget, writeFileCopy()

### Community 206 - "Ruler.svelte"
Cohesion: 0.18
Nodes (10): on(), grid, hl, hw, labelEvery, labels, step, ticks (+2 more)

### Community 207 - "pageDate.ts"
Cohesion: 0.29
Nodes (9): CalendarDay, firstWeekday(), format, isSameDay(), monthGrid(), weekdayNames(), WeekInfoLocale, withDay() (+1 more)

### Community 208 - "renderCheck.test.ts"
Cohesion: 0.25
Nodes (9): everyPixelIs(), RenderCheckInput, RenderFault, renderFault(), CLEAR, image(), INK, PAPER (+1 more)

### Community 211 - "install_plugin_archive_into"
Cohesion: 0.29
Nodes (11): a_package_that_declares_too_much_data_is_refused_before_extraction(), install_event_names_the_plugin_or_the_error(), install_plugin_archive_into(), install_reports_a_new_install_and_an_upgrade(), installs_rnpp_archive_and_preserves_data_json(), installs_windows_backslash_rnpp_archive(), make_rnpp(), rejects_zip_slip_in_rnpp_archive() (+3 more)

### Community 212 - "editing.ts"
Cohesion: 0.27
Nodes (6): draw(), onPage(), report, s(), Commands, Tooling

### Community 213 - "pageRail.ts"
Cohesion: 0.24
Nodes (5): pageRailSide(), RailSide, Pages, Pages, layers and scrolling, Scroll mode

### Community 215 - "Plugins"
Cohesion: 0.20
Nodes (5): ImportedNote, PluginApi, pluginRegistrations(), Plugins, Plugins

### Community 216 - "T"
Cohesion: 0.20
Nodes (5): ink_key(), InkKey, present(), FromToBin, T

### Community 217 - "parsePageRanges"
Cohesion: 0.31
Nodes (7): typeShareRange(), formatPageRanges(), parsePageRanges(), applyRange(), setSelection(), toggle(), typeRange()

### Community 218 - "besideBox"
Cohesion: 0.33
Nodes (6): straightenSpot, besideBox(), overlaps(), Rect, size, view

### Community 219 - "makeApi"
Cohesion: 0.44
Nodes (3): makeApi(), own(), track()

### Community 220 - "contextMenu"
Cohesion: 0.28
Nodes (3): contextMenu(), cancel(), onPointerMove()

### Community 221 - "Notice"
Cohesion: 0.22
Nodes (9): Notice, Disconnected, Kicked, Presence, ResyncNeeded, RoleChanged, SyncWarning, TicketChanged (+1 more)

### Community 222 - "Release Changelog"
Cohesion: 0.25
Nodes (7): 1. Determine the Revision Range, 2. Inspect Every Commit in Range, 3. Decide What to Include, 4. Format Rules, Example Output, Release Changelog, Structure

### Community 223 - "installNotice"
Cohesion: 0.39
Nodes (6): installPackage(), installFailedNotice(), InstallNotice, installNotice(), InstallReport, base

### Community 224 - "read_plugin"
Cohesion: 0.29
Nodes (8): backup_id(), backup_names_are_read_back_to_their_plugin_id(), default_main(), fingerprint(), inside(), read_plugin(), rejects_paths_leaving_the_folder(), valid_id()

### Community 225 - ".due_at"
Cohesion: 0.39
Nodes (3): a_retry_waits_for_its_result_and_comes_back_only_after_a_failure(), Retry, Retry<T>

### Community 226 - "Dev worker (delegated)"
Cohesion: 0.29
Nodes (6): All modes, Dev worker (delegated), Keep your context small, Mode A: implement, Mode B: fresh-eyes review, Mode C: advise

### Community 227 - "TagInput.svelte"
Cohesion: 0.38
Nodes (6): add(), draft, {
    id,
    tags,
    suggestions = [],
    onChange,
  }, keydown(), offered, remove()

### Community 230 - "webDrop.ts"
Cohesion: 0.33
Nodes (5): ATTACHMENT_MIME_BY_EXTENSION, ATTACHMENT_MIMES, classifyDroppedFile(), DropClass, DropKind

### Community 231 - "registrations.test.ts"
Cohesion: 0.57
Nodes (5): names(), ownedBy(), pluginIdPrefix(), registrationName(), items

### Community 232 - "gridNav.ts"
Cohesion: 0.48
Nodes (5): Cell, gridArrowKey(), gridTarget(), listTarget(), grid

### Community 233 - "change_consent_at"
Cohesion: 0.33
Nodes (6): a_consent_change_that_changes_nothing_writes_nothing(), change_consent_at(), concurrent_consent_changes_keep_every_one(), consent_lock(), read_consent_at(), write_consent_at()

### Community 234 - "settingsSearch.ts"
Cohesion: 0.47
Nodes (4): matchingPlugins, matchesSetting(), pickActiveCategory(), SectionMetric

### Community 237 - "Updates and portable mode"
Cohesion: 0.33
Nodes (4): Portable mode, Third-party notices, Updates, Updates and portable mode

### Community 238 - "CollabEvent"
Cohesion: 0.33
Nodes (6): CollabEvent, Error, PeerJoined, PeerLeft, Presence, RemoteDelta

### Community 239 - "Library"
Cohesion: 0.33
Nodes (5): Backlinks, File problems, Library, Recent, pinned and external notebooks, Version history

### Community 240 - ".cleanCache"
Cohesion: 0.40
Nodes (3): Decisions and tech debt, Stay on Tauri — do not rewrite in GPUI, Tech debt / known issues

### Community 242 - "Live collaboration"
Cohesion: 0.50
Nodes (3): Crates, Live collaboration, Sessions

### Community 243 - "plugins"
Cohesion: 0.50
Nodes (4): plugins, name, needs, runs-on

### Community 244 - "withSmooth"
Cohesion: 0.67
Nodes (3): commitSmooth(), dragSmooth(), withSmooth()

### Community 245 - "withWriting"
Cohesion: 0.67
Nodes (3): commitWriting(), dragWriting(), withWriting()

## Knowledge Gaps
- **215 isolated node(s):** `Queued`, `Running`, `Waiting`, `Done`, `Failed` (+210 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 2502 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **30 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `create_main_window()` connect `paths.rs` to `AppShell.svelte`?**
  _High betweenness centrality (0.398) - this node is a cross-community bridge._
- **What connects `Queued`, `Running`, `Waiting` to the rest of the system?**
  _215 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `registry.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.06914893617021277 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `vitest` to `registry.svelte.ts`, `NoteCard.svelte`, `PageOverview.svelte`, `blocks.ts`, `math.ts`, `export.ts`, `ruler.ts`, `vectorPdf.ts`, `CanvasManager`, `Toolbar.svelte`, `PdfImportDialog.svelte`, `app_src_lib_tauri_bindings`, `historyManager.svelte.ts`, `LinksPanel.svelte`, `shapes.ts`, `commands/builtin.ts`, `app_src_lib_tauri_bindings_block`, `tape.ts`, `canvasManager.svelte.ts`, `actions.svelte.ts`, `CropDialog.svelte`, `TextEditorOverlay.svelte`, `releaseNotes.ts`, `FileBrowser.svelte`, `draw.ts`, `routes/+layout.svelte`, `bump.ts`, `web.ts`, `StudyReview.svelte`, `pdfWriter.ts`, `editor/svg.ts`, `inkColor.ts`, `assertNever`, `mathShape.ts`, `regions.ts`, `app/package.json`, `JotPagePicker.svelte`, `figures.ts`, `savePlan.test.ts`, `pageCopy.ts`, `importedNote.ts`, `JotStore`, `present/+page.svelte`, `zoomBoxManager.svelte.ts`, `lassoManager.svelte.ts`, `links.ts`, `fuzzy.ts`, `cover.ts`, `text.ts`, `CollabManager`, `licenses.ts`, `writing.ts`, `images.ts`, `webSvg.ts`, `lint.ts`, `web.test.ts`, `isContentLayer`, `mathEdit.ts`, `penButtons.ts`, `thumbQueue.ts`, `licenseSources.ts`, `tabBarLayout.ts`, `Tooltip.svelte`, `SegmentedControl.svelte`, `slots.svelte.ts`, `unloadGuard.test.ts`, `embedNote.test.ts`, `mathSnippets.ts`, `pageDate.ts`, `renderCheck.test.ts`, `pageRail.ts`, `parsePageRanges`, `besideBox`, `installNotice`, `webDrop.ts`, `registrations.test.ts`, `gridNav.ts`, `settingsSearch.ts`, `historyGuard.test.ts`, `format.ts`?**
  _High betweenness centrality (0.054) - this node is a cross-community bridge._
- **Should `LassoManager` be split into smaller, more focused modules?**
  _Cohesion score 0.06717687074829932 - nodes in this community are weakly interconnected._
- **Why does `webview_data_dir()` connect `paths.rs` to `present.rs`, `scan`, `windows.rs`?**
  _High betweenness centrality (0.037) - this node is a cross-community bridge._
- **Should `NoteCard.svelte` be split into smaller, more focused modules?**
  _Cohesion score 0.07897793263646923 - nodes in this community are weakly interconnected._
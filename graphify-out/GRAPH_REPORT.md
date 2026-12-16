# Graph Report - notes-plus  (2026-12-16)

## Corpus Check
- 605 files · ~701,542 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 17 file(s) not represented in the graph (top: (none) 7, .xml 3, .toml 2)

## Summary
- 7688 nodes · 21427 edges · 246 communities (216 shown, 30 thin omitted)
- Extraction: 95% EXTRACTED · 5% INFERRED · 0% AMBIGUOUS · INFERRED: 984 edges (avg confidence: 0.87)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `f92d7c65`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- registry.ts
- Plugins
- page.ts
- bump.ts
- PageOverview.svelte
- blocks.ts
- scan
- math.ts
- handleSave.svelte.ts
- ruler.ts
- draw.ts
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
- tape.ts
- ContentManager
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
- PopupManager
- with
- AssetStore and Attachment Sessions
- #lib
- shapes.ts
- LassoManager
- inlineMath.ts
- Meta
- collab_assets.rs
- fills.ts
- AssetStore
- collab.test.ts
- CollabDoc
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
- licenseSources.ts
- RedNotes Plus style guide
- HistoryManager
- RoomShared
- GoodNotes Archive Format (.goodnotes)
- binary.ts
- PenSettings.svelte
- Tab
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
- vitest
- registry.svelte.ts
- asset_hash
- LinksPanel.svelte
- driver.rs
- iOS AppIcon Asset Set (Notes+ Red-Orange to Yellow Gradient Diagonal Pencil and Plus Motif)
- readNotebook
- CollabError
- inkColor.ts
- goodnotes.ts
- mathShape.ts
- leitner.ts
- vitest
- FolderPicker.svelte
- app/package.json
- JotPagePicker.svelte
- Notes+ Android Adaptive Launcher Icon Set (Diagonal Yellow-to-Red Pencil with Bottom-Right Orange Plus)
- Notes+ Master Desktop App Icon PNG (Tauri Master Raster)
- common-wasm/src/lib.rs
- main.go
- figures.ts
- pdfScale.ts
- pageDiff.ts
- mergeContent.ts
- savePlan.test.ts
- Slider.svelte
- importedNote.ts
- importNote.svelte.ts
- JotStore
- CollabError
- deb
- jobs
- build
- policy.rs
- export.ts
- collab-wasm/src/lib.rs
- ink.rs
- steps
- scripts
- zoomBox.ts
- doc.rs
- draggable
- env
- with
- translate.ts
- layerDiff.ts
- manifest.json
- fuzzy.ts
- tsconfig.json
- goodnotes/package.json
- PageSettings.svelte
- importNotebook
- export.rs
- default.json
- plugin-consent.json
- draft
- editing.ts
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
- Trigger
- NeedsFull
- webFsStore.ts
- temp
- data.rs
- note.rs
- MathEditor.svelte
- pageDate.ts
- jot_down.rs
- smooth.ts
- dialog.rs
- lint.ts
- WebAssetManager
- PlatformWindow
- HoldReorder
- lassoManager.svelte.ts
- paths.rs
- mathEdit.ts
- AppHandle
- meta.rs
- penButtons.ts
- vectorPdf.ts
- routes/+layout.svelte
- thumbQueue.ts
- install_plugin_archive
- topbar.ts
- MemoryBlobStore
- Tooltip.svelte
- TextEditor
- Components and class sets
- Page
- SegmentedControl.svelte
- tabBarLayout.ts
- WasmCollabDoc
- AssetInfo
- PageRail.svelte
- unloadGuard.test.ts
- Features
- links.ts
- pageImages.ts
- Dev orchestrator (main model)
- Phase
- PlatformEvents
- webSaveFile.ts
- parsePageRanges
- ZoomBoxManager
- renderCheck.test.ts
- LaserManager
- BackgroundPattern
- install_plugin_archive_into
- commitSmooth
- pageRail.ts
- commitWriting
- on
- .onLocalCommit
- releaseNotes.ts
- besideBox
- makeApi
- .createWritable
- webDrop.ts
- Release Changelog
- historyGuard.test.ts
- details_in
- Dev worker (delegated)
- linkedCards.test.ts
- App shell
- web.test.ts
- ResultExt
- applyChange
- SaveGuard
- change_consent_at
- CropDialogState
- Frontend state (`app/src/lib/state/`)
- present/+page.svelte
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
3. `vitest` - 124 edges
4. `CanvasManager` - 108 edges
5. `ContentManager` - 103 edges
6. `CollabError` - 95 edges
7. `LassoManager` - 82 edges
8. `RoomShared` - 67 edges
9. `NoteData` - 67 edges
10. `TabManager` - 64 edges

## Surprising Connections (you probably didn't know these)
- `Feedback` --references--> `motionMs()`  [INFERRED]
  docs/agents/style.md → app/src/lib/util/motion.ts
- `Tier 1 — blockers for real classroom use` --references--> `drawLayer()`  [INFERRED]
  docs/agents/features.md → app/src/lib/editor/render/draw.ts
- `Reordering by hold` --references--> `HoldReorder`  [INFERRED]
  docs/agents/features.md → app/src/lib/editor/holdReorder.svelte.ts
- `Interaction rules` --references--> `HoldReorder`  [INFERRED]
  docs/agents/style.md → app/src/lib/editor/holdReorder.svelte.ts
- `UI/UX issues` --references--> `renderPageChecked()`  [INFERRED]
  docs/agents/app-shell.md → app/src/lib/editor/render/page.ts

## Import Cycles
- 1-file cycle: `app/src-tauri/src/commands/library.rs -> app/src-tauri/src/commands/library.rs`
- 1-file cycle: `app/src-tauri/src/commands/data.rs -> app/src-tauri/src/commands/data.rs`
- 1-file cycle: `app/src-tauri/src/commands/library_state.rs -> app/src-tauri/src/commands/library_state.rs`
- 1-file cycle: `common/src/structs/data/meta.rs -> common/src/structs/data/meta.rs`
- 1-file cycle: `app/src-tauri/src/util/paths.rs -> app/src-tauri/src/util/paths.rs`
- 2-file cycle: `app/src-tauri/src/events/mod.rs -> app/src-tauri/src/util/dialog.rs -> app/src-tauri/src/events/mod.rs`
- 2-file cycle: `app/src/lib/editor/handleSave.svelte.ts -> app/src/lib/state/linkedNotes.svelte.ts -> app/src/lib/editor/handleSave.svelte.ts`
- 2-file cycle: `app/src/lib/editor/state/canvasManager.svelte.ts -> app/src/lib/state/tabManager.svelte.ts -> app/src/lib/editor/state/canvasManager.svelte.ts`
- 2-file cycle: `app/src/lib/editor/state/mathEditor.svelte.ts -> app/src/lib/state/tabManager.svelte.ts -> app/src/lib/editor/state/mathEditor.svelte.ts`
- 2-file cycle: `app/src/lib/state/linkedNotes.svelte.ts -> app/src/lib/state/tabManager.svelte.ts -> app/src/lib/state/linkedNotes.svelte.ts`
- 2-file cycle: `app/src/lib/state/contentManager.svelte.ts -> app/src/lib/state/tabManager.svelte.ts -> app/src/lib/state/contentManager.svelte.ts`
- 2-file cycle: `app/src/lib/collab/collabManager.svelte.ts -> app/src/lib/state/tabManager.svelte.ts -> app/src/lib/collab/collabManager.svelte.ts`
- 2-file cycle: `collab/src/iroh_net.rs -> collab/src/room.rs -> collab/src/iroh_net.rs`
- 2-file cycle: `app/src-tauri/src/commands/lifecycle.rs -> app/src-tauri/src/commands/mod.rs -> app/src-tauri/src/commands/lifecycle.rs`
- 2-file cycle: `app/src-tauri/src/structs/error.rs -> app/src-tauri/src/util/handle_args.rs -> app/src-tauri/src/structs/error.rs`
- 2-file cycle: `app/src-tauri/src/structs/error.rs -> common/src/io/index.rs -> app/src-tauri/src/structs/error.rs`
- 2-file cycle: `app/src-tauri/src/structs/error.rs -> common/src/io/archive.rs -> app/src-tauri/src/structs/error.rs`
- 2-file cycle: `app/src-tauri/src/structs/error.rs -> app/src-tauri/src/util/display_error.rs -> app/src-tauri/src/structs/error.rs`
- 2-file cycle: `collab/src/doc.rs -> collab/src/lib.rs -> collab/src/doc.rs`
- 2-file cycle: `common/src/io/archive.rs -> common/src/structs/data/meta.rs -> common/src/io/archive.rs`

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

## Communities (246 total, 30 thin omitted)

### Community 0 - "registry.ts"
Cohesion: 0.04
Nodes (41): eraser, laser, lasso, math, highlighter, pen, defaultColors(), defaultSizes() (+33 more)

### Community 1 - "Plugins"
Cohesion: 0.14
Nodes (10): ImportedNote, PluginApi, pluginRegistrations(), names(), ownedBy(), pluginIdPrefix(), registrationName(), items (+2 more)

### Community 2 - "page.ts"
Cohesion: 0.07
Nodes (54): Chosen, Assets, blockVisibleIn(), pageDateLabel(), lineBand(), drawBlock(), drawBlocks(), drawCoveredTapes() (+46 more)

### Community 3 - "bump.ts"
Cohesion: 0.17
Nodes (9): current, edits, esc, files, json, next, repo, tauriConf (+1 more)

### Community 4 - "PageOverview.svelte"
Cohesion: 0.06
Nodes (49): clip, clipLabel, close(), drag, dragged, Drop, drop, editable (+41 more)

### Community 5 - "blocks.ts"
Cohesion: 0.05
Nodes (51): assertNever(), blockBounds(), blockColor(), blockInPolygon(), inside(), boundsCache, boundsOfPoints(), cloneBlock() (+43 more)

### Community 6 - "scan"
Cohesion: 0.18
Nodes (12): answer(), answer_plugin_consent(), consent_lock(), enable_plugin(), FileHandler, Found, Manifest, open_consent_window() (+4 more)

### Community 7 - "math.ts"
Cohesion: 0.06
Nodes (44): MathRequest, MathResult, MathShape, MathWorkerMessage, arm(), cache, failureText(), getMathShape() (+36 more)

### Community 8 - "handleSave.svelte.ts"
Cohesion: 0.05
Nodes (44): editable(), insertFormula(), registerBuiltinCommands(), useAutosave(), checkSaveGuard(), handleSave(), keepSaved(), LINKED_NEW_NOTE (+36 more)

### Community 9 - "ruler.ts"
Cohesion: 0.09
Nodes (30): along(), EDGE_MARGIN, EdgeLine, grid, GRIDS, gridStep(), hitRuler(), hl (+22 more)

### Community 10 - "draw.ts"
Cohesion: 0.06
Nodes (55): {
    color,
    scale,
    pattern,
  }, guides, id, tile, rotatedCorners(), uncroppedRect(), strokeFill(), PAGE_DATE (+47 more)

### Community 11 - "notes.rs"
Cohesion: 0.07
Nodes (50): add_asset(), AppSteps, close_asset_session(), copy_assets(), Counting, is_library_note(), new_note(), open_and_emit() (+42 more)

### Community 12 - "Block"
Cohesion: 0.07
Nodes (41): v11_blocks(), A4_HEIGHT, A4_WIDTH, a_page_uses_each_image_asset_once_and_ignores_text(), a_page_without_attachments_uses_none(), a_pdf_background_is_used_too(), Block, Image (+33 more)

### Community 13 - "LassoMenu.svelte"
Cohesion: 0.03
Nodes (55): arrangeItems(), arrangeOpen, barCovers, barFade, below, box, canStraighten, color (+47 more)

### Community 14 - "windows.rs"
Cohesion: 0.08
Nodes (27): focus_file_window(), leave_linked_note(), open_in_new_window(), open_linked_window(), quit(), ready(), register_open_file(), unregister_open_file() (+19 more)

### Community 15 - "Paper.svelte"
Cohesion: 0.11
Nodes (18): calendarEl, commitTime(), days, hours, id, minutes, month, monthFormat (+10 more)

### Community 16 - "CanvasManager"
Cohesion: 0.04
Nodes (21): inkGeneration(), onPaint(), Painter, painters, requestRedraw(), columnBounds(), columnLayout(), offsetFrom() (+13 more)

### Community 17 - "io/versions.rs"
Cohesion: 0.05
Nodes (60): a_conflict_that_never_clears_gives_up_and_keeps_the_target(), a_failed_rename_keeps_the_target_and_removes_the_temp_file(), a_failed_sync_never_renames_and_removes_the_temp_file(), a_lock_released_after_one_wait_lets_the_replace_succeed(), a_missing_temp_file_is_an_error_and_the_target_stays(), a_sharing_conflict_is_retried_with_the_backoff_until_it_passes(), a_target_held_open_keeps_its_content_and_the_temp_file_is_removed(), atomic_replace() (+52 more)

### Community 18 - "ColorPicker.svelte"
Cohesion: 0.11
Nodes (26): commit(), h, hexInput, hueColor, onHexBlur(), onHexInput(), onSvDown(), onSvMove() (+18 more)

### Community 19 - "Toolbar.svelte"
Cohesion: 0.04
Nodes (75): CommandIcon, openNote(), dropPoint(), handleDroppedFiles(), isPdf(), isCurrentPreset(), MAX_PRESETS, moveItem() (+67 more)

### Community 20 - "en.ts"
Cohesion: 0.15
Nodes (19): common, editor, exporting, library, misc, pages, settings, shell (+11 more)

### Community 21 - "PdfImportDialog.svelte"
Cohesion: 0.10
Nodes (20): PdfDestination, at, chosen, count, DESTINATIONS, mode, order, percent (+12 more)

### Community 22 - "bundle"
Cohesion: 0.05
Nodes (38): app, security, windows, build, beforeBuildCommand, beforeDevCommand, devUrl, frontendDist (+30 more)

### Community 23 - "AppShell.svelte"
Cohesion: 0.03
Nodes (83): CommandDef, commandRegistry, { children }, hideChrome, quit(), {
    value = $bindable(),
    onClose,
    onDelete,
    canDelete = true,
  }, h, left (+75 more)

### Community 24 - "tape.ts"
Cohesion: 0.07
Nodes (42): isFreeInfinite(), COVER_PAD, coverTape(), makeTape(), pageTapes(), removeTapesFromLayers(), removeTapesFromPages(), REVEAL_DASH (+34 more)

### Community 25 - "ContentManager"
Cohesion: 0.03
Nodes (47): openSettingsSection(), announcePluginInstall(), {
    value = $bindable(),
    onchange,
  }, choosePicture(), encodePicture(), asking, busy, clearData() (+39 more)

### Community 26 - "export/[id]/+page.svelte"
Cohesion: 0.03
Nodes (89): chooseFormat(), chooseOrientation(), icon(), boxH, boxW, draft, endDrag(), extent (+81 more)

### Community 27 - "assets.rs"
Cohesion: 0.18
Nodes (23): a_closed_session_stores_nothing_and_ids_are_checked_first(), a_fetched_attachment_is_held_served_and_saved_like_an_added_one(), a_fetched_attachment_over_the_cap_is_refused_and_writes_nothing(), a_held_attachment_keeps_its_bytes_when_a_peer_sends_others(), a_partial_save_is_not_merged_into_a_file_saved_since_it_was_read(), a_partial_save_keeps_the_attachments_it_drops_for_undo(), a_partial_save_needs_a_full_save_without_a_revision_for_the_file(), a_partial_save_of_an_opened_note_reads_back_as_the_whole_note() (+15 more)

### Community 28 - "index.rs"
Cohesion: 0.10
Nodes (28): a_cover_is_listed_and_a_bad_picture_never_hides_the_note(), a_damaged_page_is_classified_as_damaged(), a_listing_carries_the_cover_text_and_icon(), a_v11_note_is_indexed_and_a_damaged_one_fails_only_on_open(), build_index(), classifies_problems(), classify(), detail() (+20 more)

### Community 29 - "RnpfError"
Cohesion: 0.06
Nodes (44): a_single_segment_window_is_capped_like_any_other(), AssetSources, AssetSources<'a>, .NONE, check_page(), copy_raw_entry(), damaged_io(), decode_raw_zstd() (+36 more)

### Community 30 - "Serialize"
Cohesion: 0.08
Nodes (16): get_defaults(), update_support(), UpdateSupport, DevBuild, PackageManager, Portable, Supported, Unsupported (+8 more)

### Community 31 - "settings/+page.svelte"
Cohesion: 0.05
Nodes (41): SETTINGS_CATEGORIES, SETTINGS_JUMP_EVENT, SettingsCategoryId, VISIBLE_SETTINGS_CATEGORIES, aboutHasMatch, activeId, anyMatch, changingFolder (+33 more)

### Community 32 - "canvasController"
Cohesion: 0.20
Nodes (22): canvasController(), callHandler(), cancelInk(), endInk(), gestureNow(), inkDone(), inkMove(), isUIEvent() (+14 more)

### Community 33 - "platform/types.ts"
Cohesion: 0.06
Nodes (10): platform, PlatformAssets, PlatformBackend, PlatformCapabilities, PlatformChannel, PlatformCommands, PlatformShell, PlatformUpdate (+2 more)

### Community 34 - "legacy.rs"
Cohesion: 0.10
Nodes (29): a_declared_length_is_not_allocated_before_the_bytes_arrive(), backup_path(), checks_only_the_header_for_legacy_files(), convert(), gives_empty_notes_a_page_and_layer(), has_legacy_header(), leaves_other_files_alone(), LegacyBlock (+21 more)

### Community 35 - "Tabs.svelte"
Cohesion: 0.06
Nodes (27): assignTab(), barWidth, compact, exportTab(), hasActiveTab, hasTabs, horizontalWheel(), inMore() (+19 more)

### Community 36 - "PopupManager"
Cohesion: 0.07
Nodes (21): busy, close(), confirming, d, run(), versions, listVersions(), openVersionCopy() (+13 more)

### Community 37 - "with"
Cohesion: 0.05
Nodes (45): name, runs-on, steps, strategy, concurrency, cancel-in-progress, group, CGO_ENABLED (+37 more)

### Community 38 - "AssetStore and Attachment Sessions"
Cohesion: 0.08
Nodes (28): AssetStore and Attachment Sessions, Auto-Updater, Command Registry, UI Slots, and Quick Open, NoteData Data Model, Embedded Notebooks in Exports, Frontend State Singletons and Immutability Rule, Jot Notes, Layers, Rotation, and Non-Destructive Crop (+20 more)

### Community 39 - "#lib"
Cohesion: 0.03
Nodes (66): activeTab, close(), copied, copyTicket(), handleJoin(), handleReceive(), inviteRole, joinInput (+58 more)

### Community 40 - "shapes.ts"
Cohesion: 0.11
Nodes (22): boxCenter(), diagonal(), dist(), dragTransform(), EDGE_STEPS, edgePoints(), ellipseError(), findCorners() (+14 more)

### Community 41 - "LassoManager"
Cohesion: 0.07
Nodes (5): recolorBlock(), LassoManager, LassoSelection, runSelection(), nearLoop()

### Community 42 - "inlineMath.ts"
Cohesion: 0.13
Nodes (29): DollarMath, DollarPiece, findDollarMath(), isCloser(), isOpener(), matchAt(), runsToDollarText(), scan() (+21 more)

### Community 43 - "Meta"
Cohesion: 0.09
Nodes (40): backlinks_follow_the_saved_notes(), Entry, most_recent_first(), note(), searchable(), SearchCache, a_note_with_no_links_to_it_has_no_backlinks(), a_note_without_an_id_is_not_linked_to_by_its_own_links() (+32 more)

### Community 44 - "collab_assets.rs"
Cohesion: 0.09
Nodes (30): a_failed_fetch_retries_after_2_4_8_and_16_seconds_then_gives_up(), a_fetch_that_is_not_running_finishes_nothing(), a_given_up_attachment_frees_its_place_under_the_caps(), a_given_up_attachment_is_queued_again_by_the_next_manifest_without_counting_twice(), a_stored_attachment_still_counts_under_the_caps(), an_attachment_is_queued_once_however_often_the_room_lists_it(), an_attachment_no_peer_can_serve_is_not_queued(), an_attachment_this_window_holds_is_not_queued() (+22 more)

### Community 45 - "fills.ts"
Cohesion: 0.07
Nodes (32): Figure, modes(), {
    value,
    palette,
    ink,
    onchange,
    oncommit,
  }, DEFAULT_FILL, fillFields(), FillMode, fillPathData(), isClosedShape() (+24 more)

### Community 46 - "AssetStore"
Cohesion: 0.17
Nodes (8): AssetStore, Location, Cache, File, Session, SessionSlot, valid_id(), is_valid_asset_id()

### Community 47 - "collab.test.ts"
Cohesion: 0.36
Nodes (6): qrcode-generator@^2.0.4, collabWasmPath, hasCollabWasm, qrCodeSvg(), qrCodeSvgForBytes(), qrcode-generator

### Community 48 - "CollabDoc"
Cohesion: 0.24
Nodes (30): a_corrupt_shell_is_left_out_of_the_note_and_kept_by_a_structural_write(), a_middle_insert_lands_after_its_predecessor(), a_new_block_the_order_does_not_name_goes_to_the_end(), added(), an_attachment_is_registered_in_the_same_update_as_the_change(), appending_or_removing_one_block_on_a_large_layer_sends_a_small_update(), apply_update_reports_a_gap_until_the_missing_update_arrives(), asset_manifest_is_written_once_and_survives_a_full_state_sync() (+22 more)

### Community 49 - "app_src_lib_tauri_bindings"
Cohesion: 0.05
Nodes (84): ActiveCollabSession, AssetReadyPayload, COLLAB_OVERLAY, collabManager, PEER_COLORS, RemoteUpdatePayload, RoleChangedPayload, ShareTicket (+76 more)

### Community 50 - "collab.rs"
Cohesion: 0.05
Nodes (75): assets_in_change(), image(), the_assets_a_change_brings_are_its_added_images_and_its_pages(), a_bad_colour_falls_back_to_the_default(), a_full_set_of_live_peers_refuses_a_new_one_until_the_ttl_passes(), a_known_peer_is_refreshed_and_keeps_its_place(), a_peer_id_that_is_not_a_key_has_no_canonical_form(), a_presence_needs_a_usable_page() (+67 more)

### Community 51 - "NotebookDialogs.svelte"
Cohesion: 0.02
Nodes (150): afterDrop(), clearSelection(), crumbs, customOrder, dateFormat, files, folders, fs (+142 more)

### Community 52 - "handle_drag_drop.rs"
Cohesion: 0.09
Nodes (27): DragDropFileEvent, DroppedFile, DroppedFiles, GoToPage, PresentEnded, is_plugin_archive(), Result, ArgsError (+19 more)

### Community 53 - "CropDialog.svelte"
Cohesion: 0.09
Nodes (29): apply(), atHome, clamp(), CORNERS, DragMode, EDGES, home, loaded (+21 more)

### Community 54 - "library.rs"
Cohesion: 0.12
Nodes (28): checked_note_path(), only_notes_inside_the_folder_are_accepted(), a_colour_change_passes_the_text_through_and_normalises_it(), a_cover_change_is_refused_only_for_a_note_another_live_window_holds(), a_cover_change_keeps_replaces_or_removes_the_picture(), a_cover_change_refuses_what_the_note_would_not_keep(), a_cover_with_only_text_survives_removing_its_picture(), color_style() (+20 more)

### Community 55 - "library_state.rs"
Cohesion: 0.18
Nodes (24): clear_recent_files(), compares_paths_like_the_file_system(), DATA_LOCK, entry(), FOLDER_ORDER_KEY, get_folder_orders(), get_pinned_files(), get_recent_files() (+16 more)

### Community 56 - "archive.rs"
Cohesion: 0.08
Nodes (73): a_cover_picture_can_be_set_on_an_older_file(), a_full_save_over_the_limit_leaves_the_note_and_exact_limit_saves(), a_listing_reads_a_cover_picture_only_when_it_is_a_small_raster(), a_meta_change_naming_a_picture_the_note_lacks_leaves_the_note_alone(), a_note_over_the_page_cap_is_not_written(), a_page_with_ink_is_named_with_the_suffix(), a_read_refuses_zero_delta_points_past_its_limit(), a_save_keeps_the_cover_picture_and_drops_a_replaced_one() (+65 more)

### Community 57 - "migrate.rs"
Cohesion: 0.12
Nodes (30): a_v10_build_reports_a_v11_file_as_newer(), crop_rects_round_trip(), CURRENT_VERSION, current_version_is_untouched(), filled_strokes_round_trip(), migrate_content(), migrate_state(), migrates_v2_strokes() (+22 more)

### Community 58 - "TextEditorOverlay.svelte"
Cohesion: 0.08
Nodes (52): atomGeometry(), cleanInlineLatex(), ATOM_SELECTOR, atomOf(), createMathAtom(), guardAtom(), hiddenSource(), isLineEdge() (+44 more)

### Community 59 - "licenseSources.ts"
Cohesion: 0.09
Nodes (22): args, root, run, appDir, data, npmPackageJson, byClass(), BUNDLED_DEV_DEPENDENCIES (+14 more)

### Community 60 - "RedNotes Plus style guide"
Cohesion: 0.18
Nodes (10): Colours, CSS, Feedback, Icons, Interaction rules, Principles, RedNotes Plus style guide, Shape and spacing (+2 more)

### Community 61 - "HistoryManager"
Cohesion: 0.13
Nodes (4): HistoryManager, idsChanged(), itemsChanged(), pageIndexFor()

### Community 62 - "RoomShared"
Cohesion: 0.10
Nodes (14): Pair, Trio, authorize_delta(), DeltaRefusal, BadSignature, Behind, Denied, JoinedRoom (+6 more)

### Community 63 - "GoodNotes Archive Format (.goodnotes)"
Cohesion: 0.16
Nodes (21): Apple LZ4 Block Framing (bv41), Connector / Line Element (Kind 22), GoodNotes Page Coordinate System (132 units/inch), GoodNotes Archive Format (.goodnotes), Image Element (Kind 1), index.events.pb (Document Operation Log), Archive Index Streams (index.notes.pb, index.attachments.pb, index.search.pb), Legacy RTF Text Box Element (Kind 8) (+13 more)

### Community 64 - "binary.ts"
Cohesion: 0.15
Nodes (17): bv41(), f64(), fail(), lz4Block(), length(), magic(), Node, parseFormat() (+9 more)

### Community 65 - "PenSettings.svelte"
Cohesion: 0.10
Nodes (20): BARREL_DOUBLE_OPTIONS, BARREL_OPTIONS, hintFor(), PRESSURE_OPTIONS, previewPoints, {
    query = "",
    hasMatch = $bindable(true),
  }, sameTwoTools, showPressure (+12 more)

### Community 66 - "Tab"
Cohesion: 0.16
Nodes (5): LinkedNotesManager, myLabel(), savedMessage(), send(), Tab

### Community 67 - "web.ts"
Cohesion: 0.06
Nodes (22): ALLOWED_LINK_PROTOCOLS, DEFAULT_SETTINGS, FAILED_MESSAGES, FailedAction, fileCopyWarning(), folderOrderMap(), FolderOrders, InspectedNotePayload (+14 more)

### Community 68 - "convert.ts"
Cohesion: 0.18
Nodes (20): appFont(), blocks(), centreLine(), hex(), median(), PRESETS, pressureFor(), quadPoints() (+12 more)

### Community 69 - "StudyReview.svelte"
Cohesion: 0.12
Nodes (19): STUDY_REVIEW, answer(), area, at, blocked, card, close(), deck (+11 more)

### Community 70 - "convert.test.ts"
Cohesion: 0.10
Nodes (21): convert(), blob(), media(), SCALE, BOX, boxOf(), notebook(), textOf() (+13 more)

### Community 71 - "FileSystemNavigator"
Cohesion: 0.12
Nodes (11): count(), scan(), FileSystemNavigator, walk(), getAllFolders(), isFile(), isFolder(), Portable mode (+3 more)

### Community 72 - "structs/settings.rs"
Cohesion: 0.06
Nodes (44): get_settings(), load_settings(), save_settings(), set_settings(), SettingsUpdate, a_missing_export_name_is_the_notebook_name_template(), BarrelButton, Eraser (+36 more)

### Community 73 - "publish"
Cohesion: 0.09
Nodes (21): GH_REPO, GH_TOKEN, RELEASE_BODY, TAG, jobs, publish, name, on (+13 more)

### Community 74 - "pdfWriter.ts"
Cohesion: 0.19
Nodes (13): buildPdf(), buildVectorPdf(), latin1Bytes(), num(), PdfBuilder, PdfEmbeddedFile, PdfExtGState, PdfForm (+5 more)

### Community 75 - "partial.rs"
Cohesion: 0.13
Nodes (55): DATA, MAX_SMALL_ENTRY_BYTES, PREVIEW, TEXT, a_damaged_text_entry_needs_a_full_save(), a_damaged_unchanged_page_needs_a_full_save(), a_manifest_entry_missing_from_the_file_needs_a_full_save(), a_missing_or_unreadable_file_needs_a_full_save() (+47 more)

### Community 76 - "editor/svg.ts"
Cohesion: 0.08
Nodes (39): arcLengths(), dedupePoints(), denoise(), gridStep(), staircase, eraseEntry(), bakeForRotation(), bakeStroke() (+31 more)

### Community 77 - "vitest"
Cohesion: 0.06
Nodes (21): revisions, scaleBlock(), EmbedJob, full, keepAll, page(), stroke(), imageIds() (+13 more)

### Community 78 - "registry.svelte.ts"
Cohesion: 0.19
Nodes (9): CommandRegistry, CommandScope, KeyContext, RegisteredCommand, isTypingTarget(), KeyLike, matchesShortcut(), ParsedShortcut (+1 more)

### Community 79 - "asset_hash"
Cohesion: 0.20
Nodes (9): a_held_attachment_is_described_by_its_bytes_and_one_not_held_is_left_out(), describe_held(), describe_held_in(), HeldAsset, servable(), SessionAssets, asset_hash(), asset_info() (+1 more)

### Community 80 - "LinksPanel.svelte"
Cohesion: 0.04
Nodes (67): compact, contentLayerCount, editable, insertPdf(), layerMenu(), renaming, rightBarTabs, startRename() (+59 more)

### Community 81 - "driver.rs"
Cohesion: 0.04
Nodes (114): a_change_that_cannot_be_announced_is_resent_every_five_seconds_until_it_goes(), a_change_too_big_for_gossip_reaches_the_peers_as_a_changed_notice_and_a_pull(), a_changed_notice_counts_when_it_is_signed_and_its_author_writes_or_is_ahead(), a_demotion_does_not_move_the_room(), a_dropped_delta_is_recovered_by_pulling_the_state_it_was_missing(), a_guest_follows_a_kick_by_pulling_the_new_topic_from_the_host_first(), a_guest_that_cannot_catch_up_is_told_to_leave(), a_guest_that_cannot_reach_the_host_for_a_move_is_told_to_leave() (+106 more)

### Community 82 - "iOS AppIcon Asset Set (Notes+ Red-Orange to Yellow Gradient Diagonal Pencil and Plus Motif)"
Cohesion: 0.12
Nodes (19): iOS AppIcon 20x20@1x (20x20px Notifications, Diagonal Gradient Pencil & Plus), iOS AppIcon 20x20@2x-1 (40x40px Notifications Variant, Diagonal Gradient Pencil & Plus), iOS AppIcon 20x20@2x (40x40px Notifications, Diagonal Gradient Pencil & Plus), iOS AppIcon 20x20@3x (60x60px Notifications, Diagonal Gradient Pencil & Plus), iOS AppIcon 29x29@1x (29x29px Settings, Diagonal Gradient Pencil & Plus), iOS AppIcon 29x29@2x-1 (58x58px Settings Variant, Diagonal Gradient Pencil & Plus), iOS AppIcon 29x29@2x (58x58px Settings, Diagonal Gradient Pencil & Plus), iOS AppIcon 29x29@3x (87x87px Settings, Diagonal Gradient Pencil & Plus) (+11 more)

### Community 83 - "readNotebook"
Cohesion: 0.21
Nodes (13): delimited(), num(), str(), index(), parsePage(), readNotebook(), zKey(), activate() (+5 more)

### Community 84 - "CollabError"
Cohesion: 0.03
Nodes (57): next_presence_seq(), presence_message(), presence_numbers_rise_even_when_the_clock_stalls_or_steps_back(), wall_clock_ms(), a_shared_notebook_is_fetched_from_its_sharer(), BLOB_TIMEOUT, check_blob_size(), check_blob_size_enforces_the_transfer_limit() (+49 more)

### Community 85 - "inkColor.ts"
Cohesion: 0.15
Nodes (22): ink(), adapt(), adaptInk(), cache, contrast(), displayPaper(), flip(), fromLinear() (+14 more)

### Community 86 - "goodnotes.ts"
Cohesion: 0.20
Nodes (26): bytes(), f32(), pb(), sub(), uf(), A4, arr(), connector() (+18 more)

### Community 87 - "mathShape.ts"
Cohesion: 0.08
Nodes (52): applyMatrix(), ARITY, counterClockwise(), doubleArea(), extend(), fmt(), IDENTITY, MathBox (+44 more)

### Community 88 - "leitner.ts"
Cohesion: 0.19
Nodes (16): locale, gradeBlockedBy(), gradeCard(), NOW, addDays(), Answer, dayNumber(), formatDue() (+8 more)

### Community 89 - "vitest"
Cohesion: 0.08
Nodes (33): mapPoint(), StrokeBlock, EraseEntry, cursiveWord(), gauss(), ink(), InkOptions, moved() (+25 more)

### Community 90 - "FolderPicker.svelte"
Cohesion: 0.14
Nodes (14): active, folders, {
    id,
    value = $bindable(),
    onchange,
  }, keydown(), normalize(), open, Option, options (+6 more)

### Community 91 - "app/package.json"
Cohesion: 0.05
Nodes (55): dependencies, @mathjax/mathjax-mhchem-font-extension@4.1.3, @mathjax/mathjax-newcm-font@4.1.3, @mathjax/src@4.1.3, pdfjs-dist@^6, @tauri-apps/api@^2.12.5, @tauri-apps/plugin-opener@^2.7.3, @tauri-apps/plugin-process@^2 (+47 more)

### Community 92 - "JotPagePicker.svelte"
Cohesion: 0.04
Nodes (61): toggleOpen(), show(), addBelow(), focusText(), hasCompletedJots, linkingJot, linkingRef, list (+53 more)

### Community 93 - "Notes+ Android Adaptive Launcher Icon Set (Diagonal Yellow-to-Red Pencil with Bottom-Right Orange Plus)"
Cohesion: 0.31
Nodes (16): Android hdpi Adaptive Foreground Icon (Notes+ Warm-Gradient Pencil & Plus), Android hdpi Launcher Icon (Notes+ Warm-Gradient Pencil & Plus), Android hdpi Round Launcher Icon (Circular-Cropped Pencil & Plus), Android mdpi Adaptive Foreground Icon (Notes+ Warm-Gradient Pencil & Plus), Android mdpi Launcher Icon (Notes+ Warm-Gradient Pencil & Plus), Android mdpi Round Launcher Icon (Circular-Cropped Pencil & Plus), Android xhdpi Adaptive Foreground Icon (Notes+ Warm-Gradient Pencil & Plus), Android xhdpi Launcher Icon (Notes+ Warm-Gradient Pencil & Plus) (+8 more)

### Community 94 - "Notes+ Master Desktop App Icon PNG (Tauri Master Raster)"
Cohesion: 0.13
Nodes (15): Notes+ Desktop App Icon 128x128 PNG, Notes+ Desktop App Icon 128x128@2x HiDPI PNG, Notes+ Desktop App Icon 32x32 PNG, Notes+ Desktop App Icon 64x64 PNG, Notes+ Master Desktop App Icon PNG (Tauri Master Raster), Notes+ Windows Store Square107x107Logo PNG, Notes+ Windows Store Square142x142Logo PNG, Notes+ Windows Store Square150x150Logo PNG (+7 more)

### Community 95 - "common-wasm/src/lib.rs"
Cohesion: 0.06
Nodes (43): is_valid_cover_color(), a_meta_patch_sets_replaces_and_clears_the_cover(), AssetInput, AssetOutput, backlinks_json(), backlinks_list_the_most_recently_edited_note_first(), bad_patch(), caps_the_raw_bytes_of_all_assets_at_once() (+35 more)

### Community 96 - "main.go"
Cohesion: 0.06
Nodes (21): acceptsEncoding(), cacheControl(), cleanPath(), contentType(), fileIn(), isRegular(), logRequests(), main() (+13 more)

### Community 97 - "figures.ts"
Cohesion: 0.24
Nodes (8): arrowHead(), axis(), figureIcon(), FIGURES, figureShapes(), ORIGIN_3D, shapeSvgPath(), o

### Community 98 - "pdfScale.ts"
Cohesion: 0.17
Nodes (12): oversized, resultMm, scan, detectScan(), isOversized(), PAPERS, PdfSizing, PT_TO_UNITS (+4 more)

### Community 99 - "pageDiff.ts"
Cohesion: 0.25
Nodes (8): diffOrdered(), byId(), droppedPageIds(), rebaseFields(), rebaseLayers(), rebasePage(), rebasePages(), sameValue()

### Community 100 - "mergeContent.ts"
Cohesion: 0.28
Nodes (12): MergedPages, mergeNotePages(), mergeBlocks(), mergePage(), storedBlock(), MergeOptions, NONE, pageShape() (+4 more)

### Community 101 - "savePlan.test.ts"
Cohesion: 0.07
Nodes (26): ChangedPages, changedPages(), differs(), PageKey, pageKey(), pageKeys(), Plain, SavedPages (+18 more)

### Community 102 - "Slider.svelte"
Cohesion: 0.18
Nodes (14): cancel(), decimals, down(), dragging, el, fraction, key(), move() (+6 more)

### Community 103 - "importedNote.ts"
Cohesion: 0.27
Nodes (11): clampFontSize(), color(), finite(), importedFont(), runsOf(), template, toBlock(), ImportedBlock (+3 more)

### Community 104 - "importNote.svelte.ts"
Cohesion: 0.06
Nodes (29): calendarOpen, dueOpen, formatDueDate(), { jot, now, onenter, onremove, onlink }, overdue, textEl, toPage(), importFiles() (+21 more)

### Community 105 - "JotStore"
Cohesion: 0.16
Nodes (5): insertJotAt(), takeJot(), list, cleaned(), JotStore

### Community 106 - "CollabError"
Cohesion: 0.06
Nodes (29): finish_stream(), lying_peer(), read_refusal(), refuse(), Reply, RoomAssetProtocol, RoomRegistry, RoomSyncProtocol (+21 more)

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
Cohesion: 0.06
Nodes (49): CollabSessionInfo, JoinedRoomData, RoleChangedPayload, PolicyEvent, Kicked, PeerLeft, RoleChanged, a_new_snapshot_starts_at_seq_one_and_epoch_zero() (+41 more)

### Community 111 - "export.ts"
Cohesion: 0.06
Nodes (57): assetDataUrl(), usedAssets(), base64ToBytes(), bytesToBase64(), CHUNK_TYPE, crc32(), CRC_TABLE, embedInPng() (+49 more)

### Community 112 - "collab-wasm/src/lib.rs"
Cohesion: 0.10
Nodes (21): CLIPBOARD, copy_image(), copy_png(), copy_text(), with_clipboard(), decode_room_ticket(), decode_share_ticket(), encode_room_ticket() (+13 more)

### Community 113 - "ink.rs"
Cohesion: 0.10
Nodes (41): a_long_stroke_takes_at_most_12_bytes_per_point(), a_page_never_writes_an_ink_key_of_its_own(), a_page_without_strokes_is_its_plain_json(), a_stroke_with_no_points_still_holds_ink(), a_tape_and_formula_alone_are_not_ink(), a_verbose_page_reads_as_it_was(), Counter, decode() (+33 more)

### Community 114 - "steps"
Cohesion: 0.23
Nodes (12): steps, steps, steps, steps, steps, id, if, name (+4 more)

### Community 115 - "scripts"
Cohesion: 0.18
Nodes (11): scripts, bindings, build, check, check:watch, dev, licenses, prebuild (+3 more)

### Community 116 - "zoomBox.ts"
Cohesion: 0.20
Nodes (11): ADVANCE_STEP, ADVANCE_ZONE, advanceThreshold(), lineStep(), newlineZoomBox(), shouldAutoAdvance(), stepZoomBoxRight(), A4 (+3 more)

### Community 117 - "doc.rs"
Cohesion: 0.08
Nodes (29): apply_layer_diff_to_txn(), array_ids(), in_order_plan(), layer_blocks_key(), layer_ids_of(), layer_order(), layer_order_key(), lis_keep() (+21 more)

### Community 118 - "draggable"
Cohesion: 0.31
Nodes (7): draggable(), begin(), end(), onCancel(), onDown(), onMove(), onUp()

### Community 119 - "env"
Cohesion: 0.20
Nodes (10): BODY, GH_TOKEN, GITHUB_TOKEN, PRERELEASE, RELEASE_ID, REPO, TAG, TAURI_SIGNING_PRIVATE_KEY (+2 more)

### Community 120 - "with"
Cohesion: 0.22
Nodes (9): with, args, includeUpdaterJson, projectPath, releaseId, tag-name, tagName, tauriScript (+1 more)

### Community 121 - "translate.ts"
Cohesion: 0.17
Nodes (14): de, en, MessageKey, Catalogues, catalogues, format(), LanguageSetting, Locale (+6 more)

### Community 122 - "layerDiff.ts"
Cohesion: 0.26
Nodes (7): LayerUpdate, applyLayerDiff(), diffBlocks(), isEmptyDiff(), LayerDiff, OrderedDiff, rebaseBlocks()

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
Nodes (23): draft, {
    id,
    value = $bindable(),
    onChange,
    label,
    description,
    placeholder,
  }, activeIndex, alike, applyToAll(), detected, editable, exactScale (+15 more)

### Community 128 - "importNotebook"
Cohesion: 0.33
Nodes (5): errorText(), importNotebook(), MediaStore, sniff(), ImportedMedia

### Community 129 - "export.rs"
Cohesion: 0.29
Nodes (8): export_file(), export_files(), ExportedFile, finds_a_free_name(), free_path(), is_windows_reserved(), sanitize(), sanitizes_windows_names()

### Community 130 - "default.json"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

### Community 131 - "plugin-consent.json"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

### Community 132 - "draft"
Cohesion: 0.33
Nodes (6): name, needs, outputs, runs-on, draft, id

### Community 134 - "editing.ts"
Cohesion: 0.24
Nodes (7): draw(), onPage(), report, s(), settle(), Commands, Tooling

### Community 135 - "createWebBackend"
Cohesion: 0.09
Nodes (27): createWebBackend(), adoptFolder(), currentNotebooksLocation(), emitDialog(), emitError(), getChannel(), handleDrop(), handleStoreError() (+19 more)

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
Cohesion: 0.06
Nodes (31): rehydrateAtoms(), InlineMathEdit, baselineOf(), blockLocalPoint(), cache, clearTextLayouts(), estimateMathEm(), fontLabel() (+23 more)

### Community 152 - "resync.rs"
Cohesion: 0.07
Nodes (16): a_fresh_schedule_after_giving_up_starts_normally(), MIN_PULL_INTERVAL_MS, Next, GiveUp, Idle, Retry, PullReason, Behind (+8 more)

### Community 153 - "with"
Cohesion: 0.05
Nodes (40): concurrency, cancel-in-progress, group, OWNER, TAGS, name, permissions, runs-on (+32 more)

### Community 154 - "wire.rs"
Cohesion: 0.06
Nodes (53): share_ticket_rejects_empty_hash_or_peer(), authorize_delta_allows_the_host_an_editor_and_nobody_else(), base32_nopad(), id_of(), policy_signature_binds_the_host_the_room_and_the_exact_text(), room_signatures_bind_their_room_sender_sequence_and_domain(), sign_changed(), sign_delta() (+45 more)

### Community 156 - "licenses.ts"
Cohesion: 0.08
Nodes (32): appDir, cargoDrafts(), CargoMetadata, cargoMetadata(), CargoPackage, data, Draft, drafts (+24 more)

### Community 157 - "plugins.rs"
Cohesion: 0.07
Nodes (26): a_capped_read_stops_one_byte_past_the_limit_however_long_the_entry(), an_install_is_announced_to_one_editor_window(), announce_target(), API_VERSION, check_declared(), CONSENT_FILE, CONSENT_LOCK, CONSENT_WINDOW (+18 more)

### Community 158 - "writing.ts"
Cohesion: 0.13
Nodes (30): median(), nearestAxis(), percentile(), profileSharpness(), sharpestAngle(), theilSen(), around(), attachAsRider() (+22 more)

### Community 159 - "images.ts"
Cohesion: 0.13
Nodes (15): ByteLru, bucketPx(), decodeSize(), imageSizeFromBytes(), Size, decodeSized(), FULL_IMAGES, ImageLike (+7 more)

### Community 160 - "webSvg.ts"
Cohesion: 0.11
Nodes (22): browserSvgDom(), cleanCss(), cleanSvgTree(), compact(), descendants(), isHrefAttr(), isSafeCssUrl(), isSafeHref() (+14 more)

### Community 161 - "room.rs"
Cohesion: 0.06
Nodes (87): a_busy_host_refuses_and_a_join_retries_until_it_has_room(), a_delta_is_checked_against_the_policy_its_author_saw(), a_demoted_peer_that_rejoins_with_its_key_stays_a_viewer(), a_guest_fetches_an_attachment_the_host_holds_and_it_matches(), a_host_that_holds_other_bytes_ends_the_fetch(), a_host_that_is_serving_its_limit_of_attachments_says_busy(), a_host_without_the_attachment_and_no_origin_gives_an_error_not_bytes(), a_host_without_the_attachment_hands_the_fetch_to_its_origin() (+79 more)

### Community 162 - "Trigger"
Cohesion: 0.20
Nodes (14): a_behind_delta_a_move_and_the_guest_timer_pull_from_the_host_only(), a_gap_and_a_lagged_request_share_one_pull_that_asks_the_host_next(), a_gap_or_a_change_asks_its_author_first_and_the_host_after(), a_lagged_guest_asks_the_host_and_a_lagged_host_asks_the_writers_it_heard_last(), a_viewer_is_never_a_pull_target_and_a_lagged_host_skips_it(), names(), pull_plan(), Trigger (+6 more)

### Community 163 - "NeedsFull"
Cohesion: 0.10
Nodes (37): AssetFile, NO_FILES, PAGE_LIMITS, PageLimits, aligned_text(), check_asset_sources(), NeedsFull, BadPageOrder (+29 more)

### Community 164 - "webFsStore.ts"
Cohesion: 0.10
Nodes (10): isFsSupported(), FsAccessBlobStore, FsDirectoryHandle, FsFileHandle, isNotFound(), isSafeNoteFilename(), pickDirectoryHandle(), requestDirectoryPermission() (+2 more)

### Community 165 - "temp"
Cohesion: 0.14
Nodes (23): a_failed_move_aside_keeps_the_whole_plugin(), clear_data_in(), clear_data_refuses_a_junction_standing_in_for_a_plugin(), clear_plugin_data_deletes_only_data_json(), consent_is_bound_to_the_code(), default_main(), fingerprint(), inside() (+15 more)

### Community 166 - "data.rs"
Cohesion: 0.12
Nodes (36): current_location(), CUSTOM_NOTEBOOKS_DIR, custom_notebooks_dir(), default_notebooks_dir(), ensure_notebooks_dir(), get_notebooks(), get_notebooks_location(), grant_notebooks_access() (+28 more)

### Community 167 - "note.rs"
Cohesion: 0.24
Nodes (15): duplicate_tapes(), is_drawing(), normalize_fixes_page_ids_and_folded_sections(), normalize_prunes_cards_no_tape_uses(), normalize_prunes_chosen_layers_that_are_gone(), note_with(), other_pages_entries_do_not_move_the_current_layer(), page() (+7 more)

### Community 168 - "MathEditor.svelte"
Cohesion: 0.07
Nodes (33): inlinePopoverPlacement(), blockPopoverPlacement(), insertSnippet(), nextSlot(), PaletteItem, PaletteTab, slotsOf(), SnippetEdit (+25 more)

### Community 169 - "pageDate.ts"
Cohesion: 0.29
Nodes (9): CalendarDay, firstWeekday(), format, isSameDay(), monthGrid(), weekdayNames(), WeekInfoLocale, withDay() (+1 more)

### Community 170 - "jot_down.rs"
Cohesion: 0.40
Nodes (7): JotNote, JotPageRef, list_jot_notes(), load_jot_notes(), parse_jot_value(), save_jot_notes(), set_jot_notes()

### Community 171 - "smooth.ts"
Cohesion: 0.16
Nodes (23): arcLengths(), bernstein(), chainPoints(), cornerTip(), displaces(), dist(), distToPolyline(), findPeaks() (+15 more)

### Community 172 - "dialog.rs"
Cohesion: 0.22
Nodes (13): DialogEvent, APP_HANDLE, get(), init(), DialogData, DialogType, Error, Info (+5 more)

### Community 173 - "lint.ts"
Cohesion: 0.13
Nodes (16): app, pkg, problems, sources, directTauriImports(), eventsWithoutWrapper(), eventWrapperNames(), iconButtonsWithoutTitle() (+8 more)

### Community 174 - "WebAssetManager"
Cohesion: 0.12
Nodes (12): WebBackendOptions, base64ToBytes(), bytesToBase64(), decodeDataUrl(), isValidAssetId(), ObjectUrlApi, SAFE_ASSET_MIMES, safeAssetMime() (+4 more)

### Community 176 - "HoldReorder"
Cohesion: 0.27
Nodes (3): HoldReorder, HoldReorderOptions, Press

### Community 177 - "lassoManager.svelte.ts"
Cohesion: 0.10
Nodes (27): Arrange, arrange(), blocks, Similarity, isSelectionTap(), HandleAxis, ROTATE_HANDLE_PX, ScaleHandle (+19 more)

### Community 178 - "paths.rs"
Cohesion: 0.06
Nodes (23): AUDIENCE, PRESENTER, presenter_closed(), Presenting, set_presenter(), start_presenting(), stop_presenting(), create_main_window() (+15 more)

### Community 179 - "mathEdit.ts"
Cohesion: 0.10
Nodes (20): PopoverBox, PopoverViewport, decideMathCommit(), failedMathSize(), mathBlockAt(), mathBlockFromEdit(), mathBlockSize(), MathBox (+12 more)

### Community 180 - "AppHandle"
Cohesion: 0.16
Nodes (22): change_consent(), clear_plugin_data(), consent_path(), disable_plugin(), editor_only(), enabled_file_handlers(), enabled_plugins(), get_plugin_data() (+14 more)

### Community 181 - "meta.rs"
Cohesion: 0.11
Nodes (18): icon, normalize_folder(), a_copy_keeps_folder_tags_and_cover_under_a_new_id(), a_cover_reads_and_its_picture_is_the_asset_meta_uses(), a_cover_this_build_does_not_understand_reads_as_none(), a_cover_with_only_text_or_only_an_icon_is_a_cover(), a_note_without_a_cover_reads_and_writes_as_before(), bad_text_or_icon_reads_as_absent_and_the_other_parts_stay() (+10 more)

### Community 182 - "penButtons.ts"
Cohesion: 0.12
Nodes (16): BARREL_TAP_MAX_DIST, BARREL_TAP_MAX_MOVE, BARREL_TAP_MAX_MS, BarrelAction, BarrelDoublePressDetector, BUTTON_AUXILIARY, BUTTON_ERASER, BUTTON_PRIMARY (+8 more)

### Community 183 - "vectorPdf.ts"
Cohesion: 0.09
Nodes (47): planJobs(), fitExtent(), regionBounds(), buildVectorPdfPage(), drawBlockPdf(), drawPattern(), drawPdfBg(), getGs() (+39 more)

### Community 184 - "routes/+layout.svelte"
Cohesion: 0.15
Nodes (6): GESTURE_EVENTS, installPageZoomGuard(), nudgedViewport(), resetPageZoom(), { children }, label

### Community 185 - "thumbQueue.ts"
Cohesion: 0.14
Nodes (14): createThumbQueue(), cancel(), finish(), forget(), pump(), startNext(), depsKey(), Idle (+6 more)

### Community 186 - "install_plugin_archive"
Cohesion: 0.39
Nodes (8): announce_install(), install_event(), install_plugin_archive(), install_plugin_dialog(), install_plugin_file(), InstallOutcome, PluginInstalled, install_plugin_archives()

### Community 187 - "topbar.ts"
Cohesion: 0.04
Nodes (46): PORT, Report, scribble(), sleep(), Target, until(), bad, clickAt() (+38 more)

### Community 188 - "MemoryBlobStore"
Cohesion: 0.16
Nodes (4): createDefaultBlobStore(), IndexedDbBlobStore, MemoryBlobStore, txDone()

### Community 189 - "Tooltip.svelte"
Cohesion: 0.17
Nodes (16): attach(), show(), hide(), parts, reposition(), restoreTitle(), suppressTitle(), text (+8 more)

### Community 190 - "TextEditor"
Cohesion: 0.08
Nodes (10): TextBlock, RichEditorBridge, sameRuns(), TextDraft, TextEditor, trimRunsEnd(), edit, original (+2 more)

### Community 191 - "Components and class sets"
Cohesion: 0.25
Nodes (7): seg(), btnOn(), updateFade(), scrollFade(), update(), updateScrollFade(), Components and class sets

### Community 192 - "Page"
Cohesion: 0.17
Nodes (4): Page, Data model and file format, Data model (`common/src/structs/data/`), File format: `.rnpf`

### Community 193 - "SegmentedControl.svelte"
Cohesion: 0.17
Nodes (14): highlightStyle(), keyTarget(), SegmentOption, tabStop(), none, buttons, choose(), cols (+6 more)

### Community 194 - "tabBarLayout.ts"
Cohesion: 0.17
Nodes (10): BarAction, barChromeWidth(), BarPlan, MIN_TAB_AREA, planBar(), revealOffset(), WIDE_MERGED, revealActive() (+2 more)

### Community 196 - "AssetInfo"
Cohesion: 0.27
Nodes (7): asset_info(), asset_manifest_skips_entries_it_cannot_read_and_register_refuses_bad_ones(), check_assets(), write_assets(), AssetInfo, CollabChange, LayerDiff

### Community 197 - "PageRail.svelte"
Cohesion: 0.16
Nodes (14): current, down(), dragging, left, move(), n, pageAt(), pages (+6 more)

### Community 198 - "unloadGuard.test.ts"
Cohesion: 0.20
Nodes (12): flushableTabs(), GuardedTab, installUnloadGuard(), flush(), onBeforeUnload(), onVisibilityChange(), needsLeaveGuard(), dirty (+4 more)

### Community 199 - "Features"
Cohesion: 0.33
Nodes (5): Features, Formulas, Reordering by hold, Tier 1 — blockers for real classroom use, Tier 3 — beyond class

### Community 200 - "links.ts"
Cohesion: 0.05
Nodes (67): here(), linkNote(), linkPage(), merged, blockAsset(), embeddedNote(), EmbedOptions, absolutizeLinks() (+59 more)

### Community 201 - "pageImages.ts"
Cohesion: 0.27
Nodes (9): cache, cachedImage(), imageKey(), imageScale(), pageDeps(), PageImage, renderImage(), sameDeps() (+1 more)

### Community 202 - "Dev orchestrator (main model)"
Cohesion: 0.17
Nodes (11): Advisor, Dev orchestrator (main model), Final report, Models, Parallel work, Preparing, Review, The brief (+3 more)

### Community 203 - "Phase"
Cohesion: 0.29
Nodes (7): Entry, Phase, Done, Failed, Queued, Running, Waiting

### Community 205 - "webSaveFile.ts"
Cohesion: 0.20
Nodes (7): FsWritable, chooseSaveFile(), FsSaveFileHandle, NOTEBOOK_TYPES, SaveFilePickerOptions, SaveTarget, writeFileCopy()

### Community 206 - "parsePageRanges"
Cohesion: 0.31
Nodes (7): typeShareRange(), formatPageRanges(), parsePageRanges(), applyRange(), setSelection(), toggle(), typeRange()

### Community 207 - "ZoomBoxManager"
Cohesion: 0.33
Nodes (4): ZoomBoxManager, clampZoomBox(), defaultZoomBox(), stepZoomBoxLeft()

### Community 208 - "renderCheck.test.ts"
Cohesion: 0.25
Nodes (9): everyPixelIs(), RenderCheckInput, RenderFault, renderFault(), CLEAR, image(), INK, PAPER (+1 more)

### Community 210 - "BackgroundPattern"
Cohesion: 0.22
Nodes (9): BackgroundPattern, Cornell, Dots, Isometric, Lines, Margin, Squares, Staff (+1 more)

### Community 211 - "install_plugin_archive_into"
Cohesion: 0.22
Nodes (20): a_file_that_is_larger_than_it_declares_is_refused_while_extracting(), a_manifest_over_its_limit_is_refused(), a_manifest_that_lies_about_its_size_is_refused_while_read(), a_package_that_declares_too_much_data_is_refused_before_extraction(), a_package_with_too_many_files_is_refused_and_leaves_nothing_behind(), install_event_names_the_plugin_or_the_error(), install_plugin_archive_into(), install_reports_a_new_install_and_an_upgrade() (+12 more)

### Community 212 - "commitSmooth"
Cohesion: 0.67
Nodes (3): commitSmooth(), dragSmooth(), withSmooth()

### Community 213 - "pageRail.ts"
Cohesion: 0.24
Nodes (5): pageRailSide(), RailSide, Pages, Pages, layers and scrolling, Scroll mode

### Community 214 - "commitWriting"
Cohesion: 0.67
Nodes (3): commitWriting(), dragWriting(), withWriting()

### Community 217 - "releaseNotes.ts"
Cohesion: 0.38
Nodes (4): InlinePart, NoteBlock, parseInline(), parseReleaseNotes()

### Community 218 - "besideBox"
Cohesion: 0.33
Nodes (6): straightenSpot, besideBox(), overlaps(), Rect, size, view

### Community 219 - "makeApi"
Cohesion: 0.44
Nodes (3): makeApi(), own(), track()

### Community 221 - "webDrop.ts"
Cohesion: 0.33
Nodes (5): ATTACHMENT_MIME_BY_EXTENSION, ATTACHMENT_MIMES, classifyDroppedFile(), DropClass, DropKind

### Community 222 - "Release Changelog"
Cohesion: 0.25
Nodes (7): 1. Determine the Revision Range, 2. Inspect Every Commit in Range, 3. Decide What to Include, 4. Format Rules, Example Output, Release Changelog, Structure

### Community 223 - "historyGuard.test.ts"
Cohesion: 0.38
Nodes (3): record(), Recorded, unrecorded()

### Community 224 - "details_in"
Cohesion: 0.16
Nodes (13): backup_id(), backup_names_are_read_back_to_their_plugin_id(), details_in(), folder_bytes(), folder_walk_stops_at_the_entry_cap(), is_link(), make_file_link(), plugin_details() (+5 more)

### Community 226 - "Dev worker (delegated)"
Cohesion: 0.29
Nodes (6): All modes, Dev worker (delegated), Keep your context small, Mode A: implement, Mode B: fresh-eyes review, Mode C: advise

### Community 227 - "linkedCards.test.ts"
Cohesion: 0.53
Nodes (3): applyCardsMessage(), CardsMessage, CardProgress

### Community 228 - "App shell"
Cohesion: 0.33
Nodes (5): App shell, Jot notes, Notifications, Settings page, UI/UX issues

### Community 229 - "web.test.ts"
Cohesion: 0.10
Nodes (10): CollabWasm, loadCollabWasm(), load(), isSafeNoteId(), hasWasmBuild, loadTestWasm(), makeFakeUrls(), setup() (+2 more)

### Community 231 - "applyChange"
Cohesion: 0.50
Nodes (4): applyChange(), findLayer(), mergePages(), pageShape()

### Community 233 - "change_consent_at"
Cohesion: 0.25
Nodes (11): a_consent_change_that_changes_nothing_writes_nothing(), a_consent_write_that_fails_changes_nothing_and_leaves_no_temporary_file(), change_consent_at(), concurrent_consent_changes_keep_every_one(), names_in(), read_consent_at(), startup_sweep_keeps_a_live_plugin_and_drops_its_stale_backup(), startup_sweep_removes_leftovers_and_leaves_names_it_did_not_write() (+3 more)

### Community 236 - "present/+page.svelte"
Cohesion: 0.07
Nodes (34): clearTextBounds(), getImage(), loadImage(), touch(), prunePaths(), applyPatch(), makePatch(), PagePatch (+26 more)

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
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 2505 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **30 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `create_main_window()` connect `paths.rs` to `#lib`?**
  _High betweenness centrality (0.398) - this node is a cross-community bridge._
- **What connects `Top`, `Bottom`, `Left` to the rest of the system?**
  _218 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `registry.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.04032809295967191 - nodes in this community are weakly interconnected._
- **Why does `t()` connect `ContentManager` to `importNotebook`, `registry.ts`, `PageOverview.svelte`, `blocks.ts`, `math.ts`, `handleSave.svelte.ts`, `cover.ts`, `createWebBackend`, `LassoMenu.svelte`, `Paper.svelte`, `CanvasManager`, `ColorPicker.svelte`, `Toolbar.svelte`, `PdfImportDialog.svelte`, `AppShell.svelte`, `tape.ts`, `text.ts`, `export/[id]/+page.svelte`, `CollabManager`, `settings/+page.svelte`, `Tabs.svelte`, `PopupManager`, `#lib`, `MathEditor.svelte`, `LassoManager`, `inlineMath.ts`, `fills.ts`, `app_src_lib_tauri_bindings`, `lassoManager.svelte.ts`, `NotebookDialogs.svelte`, `CropDialog.svelte`, `vectorPdf.ts`, `TextEditorOverlay.svelte`, `TextEditor`, `PenSettings.svelte`, `Tab`, `web.ts`, `PageRail.svelte`, `StudyReview.svelte`, `links.ts`, `LinksPanel.svelte`, `commitSmooth`, `commitWriting`, `leitner.ts`, `FolderPicker.svelte`, `JotPagePicker.svelte`, `importedNote.ts`, `importNote.svelte.ts`, `present/+page.svelte`, `export.ts`, `translate.ts`, `PageSettings.svelte`?**
  _High betweenness centrality (0.100) - this node is a cross-community bridge._
- **Should `Plugins` be split into smaller, more focused modules?**
  _Cohesion score 0.14035087719298245 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `vitest` to `Plugins`, `PageOverview.svelte`, `blocks.ts`, `math.ts`, `handleSave.svelte.ts`, `ruler.ts`, `draw.ts`, `CanvasManager`, `Toolbar.svelte`, `tape.ts`, `ContentManager`, `export/[id]/+page.svelte`, `PopupManager`, `shapes.ts`, `inlineMath.ts`, `fills.ts`, `collab.test.ts`, `app_src_lib_tauri_bindings`, `NotebookDialogs.svelte`, `CropDialog.svelte`, `TextEditorOverlay.svelte`, `licenseSources.ts`, `PenSettings.svelte`, `web.ts`, `pdfWriter.ts`, `editor/svg.ts`, `registry.svelte.ts`, `LinksPanel.svelte`, `inkColor.ts`, `mathShape.ts`, `leitner.ts`, `vitest`, `app/package.json`, `JotPagePicker.svelte`, `figures.ts`, `pdfScale.ts`, `pageDiff.ts`, `savePlan.test.ts`, `importedNote.ts`, `JotStore`, `export.ts`, `zoomBox.ts`, `translate.ts`, `layerDiff.ts`, `fuzzy.ts`, `cover.ts`, `licenses.ts`, `writing.ts`, `images.ts`, `webSvg.ts`, `MathEditor.svelte`, `pageDate.ts`, `lint.ts`, `lassoManager.svelte.ts`, `mathEdit.ts`, `penButtons.ts`, `vectorPdf.ts`, `routes/+layout.svelte`, `thumbQueue.ts`, `Tooltip.svelte`, `TextEditor`, `SegmentedControl.svelte`, `tabBarLayout.ts`, `unloadGuard.test.ts`, `links.ts`, `parsePageRanges`, `renderCheck.test.ts`, `pageRail.ts`, `.onLocalCommit`, `releaseNotes.ts`, `besideBox`, `webDrop.ts`, `historyGuard.test.ts`, `mergeContent.test.ts`, `linkedCards.test.ts`, `web.test.ts`, `present/+page.svelte`?**
  _High betweenness centrality (0.034) - this node is a cross-community bridge._
- **Should `page.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.07027027027027027 - nodes in this community are weakly interconnected._
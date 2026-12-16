# Graph Report - notes-plus  (2026-12-16)

## Corpus Check
- 618 files · ~719,221 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 17 file(s) not represented in the graph (top: (none) 7, .xml 3, .toml 2)

## Summary
- 7939 nodes · 22091 edges · 256 communities (222 shown, 34 thin omitted)
- Extraction: 95% EXTRACTED · 5% INFERRED · 0% AMBIGUOUS · INFERRED: 1033 edges (avg confidence: 0.87)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `0609b37f`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- registry.ts
- plugins.ts
- app_src_lib_tauri_bindings_page
- room.rs
- PageOverview.svelte
- blocks.ts
- GossipTransport
- math.ts
- level.ts
- ruler.ts
- vectorPdf.ts
- notes.rs
- Block
- LassoMenu.svelte
- windows.rs
- Paper.svelte
- RoomShared
- io/versions.rs
- ColorPicker.svelte
- Toolbar.svelte
- en.ts
- PdfImportDialog.svelte
- bundle
- #lib
- ScrollPages.svelte
- ZoomWritingBox.svelte
- export/[id]/+page.svelte
- RnpfError
- index.rs
- Rnpf<R>
- Serialize
- settings/+page.svelte
- canvasController
- platform/types.ts
- legacy.rs
- present/+page.svelte
- PopupManager
- with
- AssetStore and Attachment Sessions
- meta.rs
- shapes.ts
- LassoManager
- inlineMath.ts
- Meta
- collab_assets.rs
- workspace.ts
- notebooks_transfer.rs
- ref_node_fs
- PenSettings.svelte
- canvasManager.svelte.ts
- collab.rs
- Library
- handle_drag_drop.rs
- CropDialog.svelte
- library.rs
- temp
- archive.rs
- migrate.rs
- TextEditorOverlay.svelte
- cover.ts
- RedNotes Plus style guide
- HistoryManager
- StudyReview.svelte
- GoodNotes Archive Format (.goodnotes)
- binary.ts
- AppearanceSettings.svelte
- t
- web.ts
- convert.ts
- theme.rs
- convert.test.ts
- .from_note
- structs/settings.rs
- publish
- pdfWriter.ts
- partial.rs
- app_src_lib_tauri_bindings
- install_plugin_archive_into
- registry.svelte.ts
- AssetFetcher
- ContentBounds
- driver.rs
- iOS AppIcon Asset Set (Notes+ Red-Orange to Yellow Gradient Diagonal Pencil and Plus Motif)
- readNotebook
- iroh_net.rs
- scrollLayout.ts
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
- tab.svelte.ts
- CanvasManager
- ContentManager
- page.ts
- export.ts
- Slider.svelte
- importedNote.ts
- AppHandle
- JotStore
- savePlan.test.ts
- deb
- jobs
- build
- policy.rs
- browser.ts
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
- fuzzy.ts
- manifest.json
- importPdfPages
- tsconfig.json
- goodnotes/package.json
- appearance.svelte.ts
- importNotebook
- AppearanceSettings.svelte
- default.json
- plugin-consent.json
- draft
- mathAtom.ts
- createWebBackend
- notes
- NotebookDialogs.svelte
- tauri.release.conf.json
- build.rs
- Notes Static Monochrome Icon (notes_static.svg)
- ssr
- common
- SvelteKit Root HTML Shell (app.html)
- topbar.ts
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
- Notice
- NeedsFull
- webFsStore.ts
- ThemeEditor.svelte
- data.rs
- note.rs
- MathEditor.svelte
- layerDiff.ts
- change_consent_at
- smooth.ts
- linkBadges.ts
- lint.ts
- WebAssetManager
- PlatformWindow
- pageClipboard.svelte.ts
- session.test.ts
- paths.rs
- mathEdit.ts
- AppHandle
- describe_held_in
- penButtons.ts
- arrange.test.ts
- routes/+layout.svelte
- thumbQueue.ts
- run
- topbar.ts
- MemoryBlobStore
- ColorSwatch.svelte
- MathEditor
- commands/versions.rs
- Page
- SegmentedControl.svelte
- tabBarLayout.ts
- WasmCollabDoc
- historyManager.svelte.ts
- PageRail.svelte
- unloadGuard.test.ts
- install_with_limits
- links.ts
- collab.test.ts
- Dev orchestrator (main model)
- isContentLayer
- PlatformEvents
- webSaveFile.ts
- Tabs.svelte
- pageDiff.ts
- linkedCards.test.ts
- LaserManager
- registrations.test.ts
- openPdf
- bump.ts
- mergeContent.ts
- FileSystemNavigator
- hslToRgb
- ActiveSession
- AppShell.svelte
- besideBox
- makeApi
- .createWritable
- webDrop.ts
- Release Changelog
- Settings
- figures.ts
- touchUp
- Dev worker (delegated)
- pageDate.ts
- pageRail.ts
- CropDialogState
- BackgroundPattern
- savedPages.svelte.test.ts
- CollabDoc
- BarrelDoublePressDetector
- releaseNotes.ts
- BarrelDoublePress
- Presenter
- activeLayer.test.ts
- coverIcons.ts
- .cleanCache
- ResultExt
- Live collaboration
- plugins
- ToolbarDock
- BarrelButton
- Language
- setup
- platform/wasm.d.ts
- Notifications and Popup History
- { capabilities, commands, events, channel, assets, shell, updater }
- rednotes-web-server
- PageRailMode
- Frontend state (`app/src/lib/state/`)

## God Nodes (most connected - your core abstractions)
1. `t()` - 298 edges
2. `vitest` - 127 edges
3. `RnpfError` - 125 edges
4. `CanvasManager` - 108 edges
5. `ContentManager` - 103 edges
6. `CollabError` - 95 edges
7. `LassoManager` - 82 edges
8. `NoteData` - 67 edges
9. `RoomShared` - 67 edges
10. `@tabler/icons-svelte` - 65 edges

## Surprising Connections (you probably didn't know these)
- `Feedback` --references--> `motionMs()`  [INFERRED]
  docs/agents/style.md → app/src/lib/util/motion.ts
- `Tier 1 — blockers for real classroom use` --references--> `drawLayer()`  [INFERRED]
  docs/agents/features.md → app/src/lib/editor/render/draw.ts
- `UI/UX issues` --references--> `renderPageChecked()`  [INFERRED]
  docs/agents/app-shell.md → app/src/lib/editor/render/page.ts
- `Backlinks` --references--> `noteBacklinks()`  [INFERRED]
  docs/agents/library.md → app/src/lib/editor/links.ts
- `Recent, pinned and external notebooks` --references--> `saveToLibrary()`  [INFERRED]
  docs/agents/library.md → app/src/lib/library/actions.svelte.ts

## Import Cycles
- 1-file cycle: `app/src-tauri/src/commands/library.rs -> app/src-tauri/src/commands/library.rs`
- 1-file cycle: `app/src-tauri/src/commands/data.rs -> app/src-tauri/src/commands/data.rs`
- 1-file cycle: `app/src-tauri/src/commands/library_state.rs -> app/src-tauri/src/commands/library_state.rs`
- 1-file cycle: `common/src/structs/data/meta.rs -> common/src/structs/data/meta.rs`
- 1-file cycle: `app/src-tauri/src/util/paths.rs -> app/src-tauri/src/util/paths.rs`
- 2-file cycle: `app/src/lib/editor/state/canvasManager.svelte.ts -> app/src/lib/state/tabManager.svelte.ts -> app/src/lib/editor/state/canvasManager.svelte.ts`
- 2-file cycle: `collab/src/iroh_net.rs -> collab/src/room.rs -> collab/src/iroh_net.rs`
- 2-file cycle: `app/src-tauri/src/events/mod.rs -> app/src-tauri/src/util/dialog.rs -> app/src-tauri/src/events/mod.rs`
- 2-file cycle: `app/src-tauri/src/commands/lifecycle.rs -> app/src-tauri/src/commands/mod.rs -> app/src-tauri/src/commands/lifecycle.rs`
- 2-file cycle: `app/src-tauri/src/structs/error.rs -> app/src-tauri/src/util/handle_args.rs -> app/src-tauri/src/structs/error.rs`
- 2-file cycle: `app/src-tauri/src/structs/error.rs -> common/src/io/index.rs -> app/src-tauri/src/structs/error.rs`
- 2-file cycle: `app/src-tauri/src/structs/error.rs -> common/src/io/archive.rs -> app/src-tauri/src/structs/error.rs`
- 2-file cycle: `app/src-tauri/src/structs/error.rs -> app/src-tauri/src/util/display_error.rs -> app/src-tauri/src/structs/error.rs`
- 2-file cycle: `app/src-tauri/src/util/handle_args.rs -> app/src-tauri/src/util/mod.rs -> app/src-tauri/src/util/handle_args.rs`
- 2-file cycle: `collab/src/doc.rs -> collab/src/lib.rs -> collab/src/doc.rs`
- 2-file cycle: `common/src/io/archive.rs -> common/src/structs/data/meta.rs -> common/src/io/archive.rs`
- 2-file cycle: `common/src/io/archive.rs -> common/src/io/migrate.rs -> common/src/io/archive.rs`
- 2-file cycle: `collab/src/lib.rs -> collab/src/protocol.rs -> collab/src/lib.rs`
- 2-file cycle: `collab/src/lib.rs -> collab/src/wire.rs -> collab/src/lib.rs`
- 2-file cycle: `common/src/structs/data/content.rs -> common/src/structs/data/mod.rs -> common/src/structs/data/content.rs`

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

## Communities (256 total, 34 thin omitted)

### Community 0 - "registry.ts"
Cohesion: 0.06
Nodes (22): eraser, laser, lasso, math, highlighter, pen, defaultColors(), defaultSizes() (+14 more)

### Community 1 - "plugins.ts"
Cohesion: 0.04
Nodes (59): CommandDef, CommandIcon, asking, busy, clearData(), confirmAsk(), confirmOpen, details (+51 more)

### Community 2 - "app_src_lib_tauri_bindings_page"
Cohesion: 0.05
Nodes (42): mergePages(), factorFor(), ORIGIN, resizePage(), scan, COVER_PAD, coverTape(), makeTape() (+34 more)

### Community 3 - "room.rs"
Cohesion: 0.03
Nodes (97): AssetInfo, CollabError, InvalidAsset, InvalidState, InvalidTicket, InvalidUpdate, ReadOnly, Serialization (+89 more)

### Community 4 - "PageOverview.svelte"
Cohesion: 0.06
Nodes (49): clip, clipLabel, close(), drag, dragged, Drop, drop, editable (+41 more)

### Community 5 - "blocks.ts"
Cohesion: 0.05
Nodes (46): assertNever(), blockAsset(), blockColor(), blockInPolygon(), inside(), boundsCache, boundsOfPoints(), computeBounds() (+38 more)

### Community 6 - "GossipTransport"
Cohesion: 0.09
Nodes (20): next_presence_seq(), presence_message(), presence_numbers_rise_even_when_the_clock_stalls_or_steps_back(), wall_clock_ms(), GossipTransport, PeerPresence, CollabEvent, Error (+12 more)

### Community 7 - "math.ts"
Cohesion: 0.05
Nodes (51): revisions, dotStroke, formula, image, tape, thickStroke, MathErrorCode, MathRequest (+43 more)

### Community 8 - "level.ts"
Cohesion: 0.31
Nodes (9): area(), edgeDirection(), fold(), framesDirection(), hasFrame(), LevelBasis, levelTurn(), LevelWriting (+1 more)

### Community 9 - "ruler.ts"
Cohesion: 0.08
Nodes (29): along(), EDGE_MARGIN, EdgeLine, grid, GRIDS, gridStep(), hitRuler(), hl (+21 more)

### Community 10 - "vectorPdf.ts"
Cohesion: 0.05
Nodes (82): {
    color,
    scale,
    pattern,
  }, guides, id, tile, uncroppedRect(), buildVectorPdfPage(), drawBlockPdf(), drawPattern() (+74 more)

### Community 11 - "notes.rs"
Cohesion: 0.07
Nodes (52): add_asset(), AppSteps, close_asset_session(), copy_assets(), Counting, is_library_note(), open_and_emit(), open_and_emit_to() (+44 more)

### Community 12 - "Block"
Cohesion: 0.06
Nodes (43): v11_blocks(), run(), A4_HEIGHT, A4_WIDTH, a_page_uses_each_image_asset_once_and_ignores_text(), a_page_without_attachments_uses_none(), a_pdf_background_is_used_too(), Block (+35 more)

### Community 13 - "LassoMenu.svelte"
Cohesion: 0.03
Nodes (60): arrangeItems(), arrangeOpen, barCovers, barFade, below, box, canStraighten, color (+52 more)

### Community 14 - "windows.rs"
Cohesion: 0.08
Nodes (27): focus_file_window(), leave_linked_note(), open_in_new_window(), open_linked_window(), quit(), ready(), register_open_file(), unregister_open_file() (+19 more)

### Community 15 - "Paper.svelte"
Cohesion: 0.11
Nodes (18): calendarEl, commitTime(), days, hours, id, minutes, month, monthFormat (+10 more)

### Community 16 - "RoomShared"
Cohesion: 0.07
Nodes (23): broadcast_changed(), DriverCmd, AnnouncePending, LocalEdit, Pair, send_local(), send_update(), SessionIo (+15 more)

### Community 17 - "io/versions.rs"
Cohesion: 0.05
Nodes (59): a_conflict_that_never_clears_gives_up_and_keeps_the_target(), a_failed_rename_keeps_the_target_and_removes_the_temp_file(), a_failed_sync_never_renames_and_removes_the_temp_file(), a_lock_released_after_one_wait_lets_the_replace_succeed(), a_missing_temp_file_is_an_error_and_the_target_stays(), a_sharing_conflict_is_retried_with_the_backoff_until_it_passes(), a_target_held_open_keeps_its_content_and_the_temp_file_is_removed(), atomic_replace() (+51 more)

### Community 18 - "ColorPicker.svelte"
Cohesion: 0.11
Nodes (26): commit(), h, hexInput, hueColor, onHexBlur(), onHexInput(), onSvDown(), onSvMove() (+18 more)

### Community 19 - "Toolbar.svelte"
Cohesion: 0.04
Nodes (61): isPdf(), saveCustom(), isCurrentPreset(), MAX_PRESETS, moveItem(), presetDot(), red, withoutPreset() (+53 more)

### Community 20 - "en.ts"
Cohesion: 0.15
Nodes (19): common, editor, exporting, library, misc, pages, settings, shell (+11 more)

### Community 21 - "PdfImportDialog.svelte"
Cohesion: 0.09
Nodes (26): typeShareRange(), formatPageRanges(), parsePageRanges(), PdfDestination, applyRange(), at, chosen, count (+18 more)

### Community 22 - "bundle"
Cohesion: 0.05
Nodes (38): app, security, windows, build, beforeBuildCommand, beforeDevCommand, devUrl, frontendDist (+30 more)

### Community 23 - "#lib"
Cohesion: 0.03
Nodes (76): {
    value = $bindable(),
    onClose,
    onDelete,
    canDelete = true,
  }, h, left, menu, panel, top, w, {
    label,
    description,
    component = $bindable(),
    value = $bindable(),
    id,
    placeholder,
    onFocus,
    onBlur,
    onKeyDown,
    children,
    tabIndex,
  } (+68 more)

### Community 24 - "ScrollPages.svelte"
Cohesion: 0.09
Nodes (24): deps(), assetEpoch(), assetRevision(), epoch, pageAssetRevs(), revisions, imageIds(), layers (+16 more)

### Community 25 - "ZoomWritingBox.svelte"
Cohesion: 0.06
Nodes (43): ink(), adapt(), adaptInk(), cache, contrast(), displayPaper(), flip(), fromLinear() (+35 more)

### Community 26 - "export/[id]/+page.svelte"
Cohesion: 0.02
Nodes (94): activeIndex, alike, applyToAll(), chooseFormat(), chooseOrientation(), detected, editable, exactScale (+86 more)

### Community 27 - "RnpfError"
Cohesion: 0.07
Nodes (57): a_closed_session_stores_nothing_and_ids_are_checked_first(), a_fetched_attachment_is_held_served_and_saved_like_an_added_one(), a_fetched_attachment_over_the_cap_is_refused_and_writes_nothing(), a_held_attachment_keeps_its_bytes_when_a_peer_sends_others(), a_partial_save_is_not_merged_into_a_file_saved_since_it_was_read(), a_partial_save_keeps_the_attachments_it_drops_for_undo(), a_partial_save_needs_a_full_save_without_a_revision_for_the_file(), a_partial_save_of_an_opened_note_reads_back_as_the_whole_note() (+49 more)

### Community 28 - "index.rs"
Cohesion: 0.10
Nodes (28): a_cover_is_listed_and_a_bad_picture_never_hides_the_note(), a_damaged_page_is_classified_as_damaged(), a_listing_carries_the_cover_text_and_icon(), a_v11_note_is_indexed_and_a_damaged_one_fails_only_on_open(), build_index(), classifies_problems(), classify(), detail() (+20 more)

### Community 29 - "Rnpf<R>"
Cohesion: 0.13
Nodes (9): check_page(), is_cover_mime(), Rnpf<R>, DamagedPages, ink_key(), InkKey, present(), PageRef (+1 more)

### Community 30 - "Serialize"
Cohesion: 0.07
Nodes (26): get_defaults(), AUDIENCE, PRESENTER, presenter_closed(), Presenting, set_presenter(), start_presenting(), stop_presenting() (+18 more)

### Community 31 - "settings/+page.svelte"
Cohesion: 0.03
Nodes (82): toggleOpen(), show(), addBelow(), focusText(), hasCompletedJots, linkingJot, linkingRef, list (+74 more)

### Community 32 - "canvasController"
Cohesion: 0.19
Nodes (20): canvasController(), callHandler(), cancelInk(), gestureNow(), inkDone(), inkMove(), isUIEvent(), on() (+12 more)

### Community 33 - "platform/types.ts"
Cohesion: 0.06
Nodes (10): platform, PlatformAssets, PlatformBackend, PlatformCapabilities, PlatformChannel, PlatformCommands, PlatformShell, PlatformUpdate (+2 more)

### Community 34 - "legacy.rs"
Cohesion: 0.10
Nodes (30): sync_file(), a_declared_length_is_not_allocated_before_the_bytes_arrive(), backup_path(), checks_only_the_header_for_legacy_files(), convert(), gives_empty_notes_a_page_and_layer(), has_legacy_header(), leaves_other_files_alone() (+22 more)

### Community 35 - "present/+page.svelte"
Cohesion: 0.05
Nodes (65): clearTextBounds(), DEFAULT_FILL, fillFields(), fillPathData(), isClosedShape(), isClosedStroke(), ShapeFill, strokeFill() (+57 more)

### Community 36 - "PopupManager"
Cohesion: 0.06
Nodes (26): activeTab, close(), copied, copyTicket(), handleJoin(), handleReceive(), inviteRole, joinInput (+18 more)

### Community 37 - "with"
Cohesion: 0.05
Nodes (45): name, runs-on, steps, strategy, concurrency, cancel-in-progress, group, CGO_ENABLED (+37 more)

### Community 38 - "AssetStore and Attachment Sessions"
Cohesion: 0.08
Nodes (28): AssetStore and Attachment Sessions, Auto-Updater, Command Registry, UI Slots, and Quick Open, NoteData Data Model, Embedded Notebooks in Exports, Frontend State Singletons and Immutability Rule, Jot Notes, Layers, Rotation, and Non-Destructive Crop (+20 more)

### Community 39 - "meta.rs"
Cohesion: 0.08
Nodes (24): icon, normalize_folder(), a_cover_reads_and_its_picture_is_the_asset_meta_uses(), a_cover_this_build_does_not_understand_reads_as_none(), a_cover_with_only_text_or_only_an_icon_is_a_cover(), a_note_without_a_cover_reads_and_writes_as_before(), bad_text_or_icon_reads_as_absent_and_the_other_parts_stay(), cleans_up_tags() (+16 more)

### Community 40 - "shapes.ts"
Cohesion: 0.15
Nodes (21): boxCenter(), diagonal(), dist(), dragTransform(), EDGE_STEPS, edgePoints(), ellipseError(), findCorners() (+13 more)

### Community 41 - "LassoManager"
Cohesion: 0.07
Nodes (4): Similarity, LassoManager, StraightenPreview, LassoSelection

### Community 42 - "inlineMath.ts"
Cohesion: 0.14
Nodes (29): DollarMath, DollarPiece, findDollarMath(), isCloser(), isOpener(), matchAt(), runsToDollarText(), scan() (+21 more)

### Community 43 - "Meta"
Cohesion: 0.08
Nodes (40): backlinks_follow_the_saved_notes(), Entry, most_recent_first(), note(), searchable(), SearchCache, a_note_with_no_links_to_it_has_no_backlinks(), a_note_without_an_id_is_not_linked_to_by_its_own_links() (+32 more)

### Community 44 - "collab_assets.rs"
Cohesion: 0.08
Nodes (39): a_failed_fetch_retries_after_2_4_8_and_16_seconds_then_gives_up(), a_fetch_that_is_not_running_finishes_nothing(), a_given_up_attachment_frees_its_place_under_the_caps(), a_given_up_attachment_is_queued_again_by_the_next_manifest_without_counting_twice(), a_stored_attachment_still_counts_under_the_caps(), an_attachment_is_queued_once_however_often_the_room_lists_it(), an_attachment_no_peer_can_serve_is_not_queued(), an_attachment_this_window_holds_is_not_queued() (+31 more)

### Community 45 - "workspace.ts"
Cohesion: 0.11
Nodes (20): Figure, parseShapeFill(), ALL, BEFORE_TAPE_AND_MATH, BLOCK_TYPES, BlockType, parseTypes(), toggleType() (+12 more)

### Community 46 - "notebooks_transfer.rs"
Cohesion: 0.17
Nodes (25): a_failure_in_an_unwritable_target_leaves_the_originals(), a_failure_part_way_undoes_the_copies_and_changes_nothing(), a_move_keeps_an_original_that_changed_after_it_was_copied(), a_move_removes_only_verified_copies(), canonical(), copy_keeps_contents_and_skips_what_is_not_a_notebook(), copy_notebooks(), copy_notebooks_with() (+17 more)

### Community 47 - "ref_node_fs"
Cohesion: 0.12
Nodes (11): @sveltejs/vite-plugin-svelte@^7.3.1, args, root, run, root, tsFiles(), commit(), pkg (+3 more)

### Community 48 - "PenSettings.svelte"
Cohesion: 0.11
Nodes (17): BARREL_DOUBLE_OPTIONS, BARREL_OPTIONS, hintFor(), PRESSURE_OPTIONS, previewPoints, {
    query = "",
    hasMatch = $bindable(true),
  }, showPressure, showShiftScroll (+9 more)

### Community 49 - "canvasManager.svelte.ts"
Cohesion: 0.04
Nodes (119): ActiveCollabSession, AssetReadyPayload, COLLAB_OVERLAY, collabManager, PEER_COLORS, RemoteUpdatePayload, RoleChangedPayload, ShareTicket (+111 more)

### Community 50 - "collab.rs"
Cohesion: 0.06
Nodes (43): a_bad_colour_falls_back_to_the_default(), a_full_set_of_live_peers_refuses_a_new_one_until_the_ttl_passes(), a_known_peer_is_refreshed_and_keeps_its_place(), a_peer_id_that_is_not_a_key_has_no_canonical_form(), a_presence_needs_a_usable_page(), a_well_formed_presence_passes_unchanged(), admit_presence_peer(), block_on_bounded() (+35 more)

### Community 51 - "Library"
Cohesion: 0.29
Nodes (6): Backlinks, File problems, Library, Notebooks folder, Recent, pinned and external notebooks, Version history

### Community 52 - "handle_drag_drop.rs"
Cohesion: 0.08
Nodes (33): export_file(), export_files(), ExportedFile, finds_a_free_name(), free_path(), is_windows_reserved(), sanitize(), sanitizes_windows_names() (+25 more)

### Community 53 - "CropDialog.svelte"
Cohesion: 0.07
Nodes (43): apply(), atHome, clamp(), CORNERS, DragMode, EDGES, home, loaded (+35 more)

### Community 54 - "library.rs"
Cohesion: 0.12
Nodes (29): checked_note_path(), only_notes_inside_the_folder_are_accepted(), a_colour_change_passes_the_text_through_and_normalises_it(), a_cover_change_is_refused_only_for_a_note_another_live_window_holds(), a_cover_change_keeps_replaces_or_removes_the_picture(), a_cover_change_refuses_what_the_note_would_not_keep(), a_cover_with_only_text_survives_removing_its_picture(), color_style() (+21 more)

### Community 55 - "temp"
Cohesion: 0.12
Nodes (35): a_consent_write_that_fails_changes_nothing_and_leaves_no_temporary_file(), a_failed_move_aside_keeps_the_whole_plugin(), a_manifest_over_its_limit_is_refused(), clear_data_in(), clear_data_refuses_a_junction_standing_in_for_a_plugin(), clear_plugin_data_deletes_only_data_json(), consent_is_bound_to_the_code(), details_in() (+27 more)

### Community 56 - "archive.rs"
Cohesion: 0.06
Nodes (99): a_cover_picture_can_be_set_on_an_older_file(), a_damaged_page_is_an_error_not_a_panic(), a_full_save_over_the_limit_leaves_the_note_and_exact_limit_saves(), a_listing_reads_a_cover_picture_only_when_it_is_a_small_raster(), a_manifest_entry_missing_from_the_archive_is_damaged(), a_meta_change_naming_a_picture_the_note_lacks_leaves_the_note_alone(), a_note_over_the_page_cap_is_not_written(), a_page_must_be_the_one_its_manifest_entry_names() (+91 more)

### Community 57 - "migrate.rs"
Cohesion: 0.12
Nodes (30): a_v10_build_reports_a_v11_file_as_newer(), crop_rects_round_trip(), CURRENT_VERSION, current_version_is_untouched(), filled_strokes_round_trip(), migrate_content(), migrate_state(), migrates_v2_strokes() (+22 more)

### Community 58 - "TextEditorOverlay.svelte"
Cohesion: 0.10
Nodes (32): atomOf(), keepAtomsWhole(), domToRichText(), push(), walk(), querySelectionStyle(), InlineFormat, TextDraft (+24 more)

### Community 59 - "cover.ts"
Cohesion: 0.12
Nodes (31): {
    color,
    image,
    title,
    subtitle,
    icon,
    small = false,
  }, glyph, key, changeCover(), COVER_BG, COVER_COLORS, COVER_ENCODINGS, COVER_H (+23 more)

### Community 60 - "RedNotes Plus style guide"
Cohesion: 0.07
Nodes (21): HoldReorder, HoldReorderOptions, Press, seg(), btnOn(), updateFade(), scrollFade(), update() (+13 more)

### Community 62 - "StudyReview.svelte"
Cohesion: 0.11
Nodes (20): DeckScope, STUDY_REVIEW, answer(), area, at, blocked, card, close() (+12 more)

### Community 63 - "GoodNotes Archive Format (.goodnotes)"
Cohesion: 0.16
Nodes (21): Apple LZ4 Block Framing (bv41), Connector / Line Element (Kind 22), GoodNotes Page Coordinate System (132 units/inch), GoodNotes Archive Format (.goodnotes), Image Element (Kind 1), index.events.pb (Document Operation Log), Archive Index Streams (index.notes.pb, index.attachments.pb, index.search.pb), Legacy RTF Text Box Element (Kind 8) (+13 more)

### Community 64 - "binary.ts"
Cohesion: 0.13
Nodes (21): bv41(), f64(), fail(), lz4Block(), length(), magic(), Node, parseFormat() (+13 more)

### Community 65 - "AppearanceSettings.svelte"
Cohesion: 0.11
Nodes (28): BUILTIN_THEMES, BuiltinTheme, LIGHT_IDS, BUILT_IN_THEMES, cleanHex(), cleanThemeName(), CONTRAST_CHECKS, contrastRatio() (+20 more)

### Community 66 - "t"
Cohesion: 0.04
Nodes (97): afterDrop(), clearSelection(), crumbs, customOrder, dateFormat, files, folders, fs (+89 more)

### Community 67 - "web.ts"
Cohesion: 0.06
Nodes (24): ALLOWED_LINK_PROTOCOLS, DEFAULT_SETTINGS, FAILED_MESSAGES, FailedAction, fileCopyWarning(), folderOrderMap(), FolderOrders, InspectedNotePayload (+16 more)

### Community 68 - "convert.ts"
Cohesion: 0.28
Nodes (15): appFont(), blocks(), centreLine(), hex(), median(), PRESETS, pressureFor(), quadPoints() (+7 more)

### Community 69 - "theme.rs"
Cohesion: 0.11
Nodes (28): a_custom_theme_cannot_take_a_built_in_id(), a_selected_theme_that_is_gone_falls_back_to_mocha(), a_theme_survives_a_round_trip_through_the_stored_file(), a_theme_with_a_bad_id_is_dropped(), an_old_settings_file_uses_the_built_in_theme(), at_most_twenty_themes_are_kept(), BUILTIN_THEME_IDS, colours_are_kept_as_lower_case_six_digit_hex() (+20 more)

### Community 70 - "convert.test.ts"
Cohesion: 0.10
Nodes (21): convert(), blob(), media(), SCALE, BOX, boxOf(), notebook(), textOf() (+13 more)

### Community 71 - ".from_note"
Cohesion: 0.30
Nodes (27): a_middle_insert_lands_after_its_predecessor(), a_new_block_the_order_does_not_name_goes_to_the_end(), added(), an_attachment_is_registered_in_the_same_update_as_the_change(), appending_or_removing_one_block_on_a_large_layer_sends_a_small_update(), apply_update_reports_a_gap_until_the_missing_update_arrives(), asset_manifest_is_written_once_and_survives_a_full_state_sync(), block_ids() (+19 more)

### Community 72 - "structs/settings.rs"
Cohesion: 0.19
Nodes (11): a_missing_export_name_is_the_notebook_name_template(), migrate_legacy(), other_double_press_values_are_left_alone(), PenPreset, PresetTool, Highlighter, Pen, stored() (+3 more)

### Community 73 - "publish"
Cohesion: 0.09
Nodes (21): GH_REPO, GH_TOKEN, RELEASE_BODY, TAG, jobs, publish, name, on (+13 more)

### Community 74 - "pdfWriter.ts"
Cohesion: 0.11
Nodes (27): base64ToBytes(), bytesToBase64(), CHUNK_TYPE, crc32(), CRC_TABLE, embedInPng(), embedInSvg(), extractEmbeddedRnpf() (+19 more)

### Community 75 - "partial.rs"
Cohesion: 0.11
Nodes (64): AssetFile, DATA, MAX_SMALL_ENTRY_BYTES, NO_FILES, PREVIEW, TEXT, a_damaged_text_entry_needs_a_full_save(), a_damaged_unchanged_page_needs_a_full_save() (+56 more)

### Community 76 - "app_src_lib_tauri_bindings"
Cohesion: 0.09
Nodes (31): arcLengths(), dedupePoints(), denoise(), gridStep(), staircase, withoutFill(), eraseEntry(), bakeStroke() (+23 more)

### Community 77 - "install_plugin_archive_into"
Cohesion: 0.18
Nodes (19): a_package_with_too_many_files_is_refused_and_leaves_nothing_behind(), announce_install(), install_event(), install_event_names_the_plugin_or_the_error(), install_plugin_archive(), install_plugin_archive_into(), install_plugin_dialog(), install_plugin_file() (+11 more)

### Community 78 - "registry.svelte.ts"
Cohesion: 0.19
Nodes (9): CommandRegistry, CommandScope, KeyContext, RegisteredCommand, isTypingTarget(), KeyLike, matchesShortcut(), ParsedShortcut (+1 more)

### Community 80 - "ContentBounds"
Cohesion: 0.14
Nodes (15): Assets, blockVisibleIn(), drawCoveredTapes(), InkColor, contains(), InkCache, InkLook, intersect() (+7 more)

### Community 81 - "driver.rs"
Cohesion: 0.05
Nodes (93): a_behind_delta_a_move_and_the_guest_timer_pull_from_the_host_only(), a_change_that_cannot_be_announced_is_resent_every_five_seconds_until_it_goes(), a_changed_notice_counts_when_it_is_signed_and_its_author_writes_or_is_ahead(), a_demotion_does_not_move_the_room(), a_gap_and_a_lagged_request_share_one_pull_that_asks_the_host_next(), a_gap_or_a_change_asks_its_author_first_and_the_host_after(), a_guest_follows_a_kick_by_pulling_the_new_topic_from_the_host_first(), a_guest_that_cannot_catch_up_is_told_to_leave() (+85 more)

### Community 82 - "iOS AppIcon Asset Set (Notes+ Red-Orange to Yellow Gradient Diagonal Pencil and Plus Motif)"
Cohesion: 0.12
Nodes (19): iOS AppIcon 20x20@1x (20x20px Notifications, Diagonal Gradient Pencil & Plus), iOS AppIcon 20x20@2x-1 (40x40px Notifications Variant, Diagonal Gradient Pencil & Plus), iOS AppIcon 20x20@2x (40x40px Notifications, Diagonal Gradient Pencil & Plus), iOS AppIcon 20x20@3x (60x60px Notifications, Diagonal Gradient Pencil & Plus), iOS AppIcon 29x29@1x (29x29px Settings, Diagonal Gradient Pencil & Plus), iOS AppIcon 29x29@2x-1 (58x58px Settings Variant, Diagonal Gradient Pencil & Plus), iOS AppIcon 29x29@2x (58x58px Settings, Diagonal Gradient Pencil & Plus), iOS AppIcon 29x29@3x (87x87px Settings, Diagonal Gradient Pencil & Plus) (+11 more)

### Community 83 - "readNotebook"
Cohesion: 0.23
Nodes (11): delimited(), str(), index(), parsePage(), readNotebook(), activate(), importGoodNotes(), mime() (+3 more)

### Community 84 - "iroh_net.rs"
Cohesion: 0.06
Nodes (13): a_shared_notebook_is_fetched_from_its_sharer(), asset_hash(), asset_info(), asset_info_describes_the_bytes_it_was_made_from(), BLOB_TIMEOUT, check_blob_size(), check_blob_size_enforces_the_transfer_limit(), IrohCollabNode (+5 more)

### Community 85 - "scrollLayout.ts"
Cohesion: 0.20
Nodes (11): columnBounds(), columnLayout(), offsetFrom(), PAGE_GAP, pageAtPoint(), pageAtY(), Size, Slot (+3 more)

### Community 86 - "goodnotes.ts"
Cohesion: 0.17
Nodes (29): bytes(), f32(), num(), pb(), sub(), A4, connector(), endpoint() (+21 more)

### Community 87 - "mathShape.ts"
Cohesion: 0.08
Nodes (51): applyMatrix(), ARITY, counterClockwise(), doubleArea(), extend(), fmt(), IDENTITY, MathBox (+43 more)

### Community 88 - "leitner.ts"
Cohesion: 0.19
Nodes (16): locale, gradeBlockedBy(), gradeCard(), NOW, addDays(), Answer, dayNumber(), formatDue() (+8 more)

### Community 89 - "vitest"
Cohesion: 0.11
Nodes (27): StrokeBlock, cursiveWord(), gauss(), ink(), InkOptions, moved(), mulberry32(), rectangle() (+19 more)

### Community 90 - "FolderPicker.svelte"
Cohesion: 0.14
Nodes (14): active, folders, {
    id,
    value = $bindable(),
    onchange,
  }, keydown(), normalize(), open, Option, options (+6 more)

### Community 91 - "app/package.json"
Cohesion: 0.05
Nodes (48): dependencies, @mathjax/mathjax-mhchem-font-extension@4.1.3, @mathjax/mathjax-newcm-font@4.1.3, @mathjax/src@4.1.3, pdfjs-dist@^6, qrcode-generator@^2.0.4, @tauri-apps/api@^2.12.5, @tauri-apps/plugin-opener@^2.7.3 (+40 more)

### Community 92 - "JotPagePicker.svelte"
Cohesion: 0.06
Nodes (32): back(), choose(), Chosen, chosen, close(), contentKey(), {
    current,
    onPick,
    onPickNote,
    heading,
    here = false,
    overlay = JOT_PAGE_PICKER,
  }, focusPages() (+24 more)

### Community 93 - "Notes+ Android Adaptive Launcher Icon Set (Diagonal Yellow-to-Red Pencil with Bottom-Right Orange Plus)"
Cohesion: 0.31
Nodes (16): Android hdpi Adaptive Foreground Icon (Notes+ Warm-Gradient Pencil & Plus), Android hdpi Launcher Icon (Notes+ Warm-Gradient Pencil & Plus), Android hdpi Round Launcher Icon (Circular-Cropped Pencil & Plus), Android mdpi Adaptive Foreground Icon (Notes+ Warm-Gradient Pencil & Plus), Android mdpi Launcher Icon (Notes+ Warm-Gradient Pencil & Plus), Android mdpi Round Launcher Icon (Circular-Cropped Pencil & Plus), Android xhdpi Adaptive Foreground Icon (Notes+ Warm-Gradient Pencil & Plus), Android xhdpi Launcher Icon (Notes+ Warm-Gradient Pencil & Plus) (+8 more)

### Community 94 - "Notes+ Master Desktop App Icon PNG (Tauri Master Raster)"
Cohesion: 0.13
Nodes (15): Notes+ Desktop App Icon 128x128 PNG, Notes+ Desktop App Icon 128x128@2x HiDPI PNG, Notes+ Desktop App Icon 32x32 PNG, Notes+ Desktop App Icon 64x64 PNG, Notes+ Master Desktop App Icon PNG (Tauri Master Raster), Notes+ Windows Store Square107x107Logo PNG, Notes+ Windows Store Square142x142Logo PNG, Notes+ Windows Store Square150x150Logo PNG (+7 more)

### Community 95 - "common-wasm/src/lib.rs"
Cohesion: 0.07
Nodes (43): a_meta_patch_sets_replaces_and_clears_the_cover(), AssetInput, AssetOutput, backlinks_json(), backlinks_list_the_most_recently_edited_note_first(), bad_patch(), caps_the_raw_bytes_of_all_assets_at_once(), classify_rnpf_error() (+35 more)

### Community 96 - "main.go"
Cohesion: 0.06
Nodes (21): acceptsEncoding(), cacheControl(), cleanPath(), contentType(), fileIn(), isRegular(), logRequests(), main() (+13 more)

### Community 97 - "tab.svelte.ts"
Cohesion: 0.13
Nodes (10): ChangedPages, changedPages(), differs(), pageKey(), sealedBlocks(), uniqueIds(), record(), jsonOf() (+2 more)

### Community 98 - "CanvasManager"
Cohesion: 0.06
Nodes (7): CanvasManager, clamp(), ScaleHandle, Ink, WritingLine, Press, Point2D

### Community 100 - "page.ts"
Cohesion: 0.05
Nodes (68): blockBounds(), {
    page,
    area,
    pixelWidth,
    background,
    only,
    keepTape = false,
  }, src, planJobs(), boxH, boxW, draft, endDrag() (+60 more)

### Community 101 - "export.ts"
Cohesion: 0.07
Nodes (45): assetDataUrl(), embeddedNote(), EmbedJob, EmbedOptions, full, keepAll, page(), stroke() (+37 more)

### Community 102 - "Slider.svelte"
Cohesion: 0.18
Nodes (14): cancel(), decimals, down(), dragging, el, fraction, key(), move() (+6 more)

### Community 103 - "importedNote.ts"
Cohesion: 0.22
Nodes (15): clampFontSize(), color(), finite(), importedFont(), runsOf(), template, toBlock(), toPage() (+7 more)

### Community 104 - "AppHandle"
Cohesion: 0.15
Nodes (22): a_settings_relay_is_trimmed_and_must_be_https(), check_window_may_use(), checked_relay(), collab_host_room(), collab_join_room(), collab_kick_peer(), collab_leave_room(), collab_receive_notebook() (+14 more)

### Community 105 - "JotStore"
Cohesion: 0.16
Nodes (5): insertJotAt(), takeJot(), list, cleaned(), JotStore

### Community 106 - "savePlan.test.ts"
Cohesion: 0.14
Nodes (17): PageKey, pageKeys(), Plain, SavedPages, NoteFile, openedBaseline(), partialInput(), planSave() (+9 more)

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

### Community 111 - "browser.ts"
Cohesion: 0.12
Nodes (18): setFolderOrder(), BrowserPrefs, BrowserView, collator, DEFAULT_PREFS, folderDropPath(), loadPrefs(), notebookMoves() (+10 more)

### Community 112 - "collab-wasm/src/lib.rs"
Cohesion: 0.09
Nodes (21): CLIPBOARD, copy_image(), copy_png(), copy_text(), with_clipboard(), decode_room_ticket(), decode_share_ticket(), encode_room_ticket() (+13 more)

### Community 113 - "ink.rs"
Cohesion: 0.11
Nodes (39): a_long_stroke_takes_at_most_12_bytes_per_point(), a_page_never_writes_an_ink_key_of_its_own(), a_page_without_strokes_is_its_plain_json(), a_stroke_with_no_points_still_holds_ink(), a_tape_and_formula_alone_are_not_ink(), a_verbose_page_reads_as_it_was(), Counter, decode() (+31 more)

### Community 114 - "steps"
Cohesion: 0.23
Nodes (12): steps, steps, steps, steps, steps, id, if, name (+4 more)

### Community 115 - "scripts"
Cohesion: 0.18
Nodes (11): scripts, bindings, build, check, check:watch, dev, licenses, prebuild (+3 more)

### Community 116 - "zoomBox.ts"
Cohesion: 0.20
Nodes (13): ZoomBoxManager, ADVANCE_STEP, advanceThreshold(), clampZoomBox(), defaultZoomBox(), lineStep(), newlineZoomBox(), shouldAutoAdvance() (+5 more)

### Community 117 - "doc.rs"
Cohesion: 0.08
Nodes (34): a_corrupt_shell_is_left_out_of_the_note_and_kept_by_a_structural_write(), apply_layer_diff_to_txn(), array_ids(), check_assets(), in_order_plan(), layer_blocks_key(), layer_ids_of(), layer_order() (+26 more)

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

### Community 122 - "fuzzy.ts"
Cohesion: 0.57
Nodes (5): fold(), fuzzyScore(), isBoundary(), rank(), wordScore()

### Community 123 - "manifest.json"
Cohesion: 0.22
Nodes (8): apiVersion, author, description, fileHandlers, id, main, name, version

### Community 124 - "importPdfPages"
Cohesion: 0.12
Nodes (16): importPdfPages(), PdfSource, render(), renderPdfPage(), oversized, resultMm, run(), scan (+8 more)

### Community 125 - "tsconfig.json"
Cohesion: 0.13
Nodes (13): compilerOptions, sourceMap, strict, exclude, extends, include, compilerOptions, lib (+5 more)

### Community 126 - "goodnotes/package.json"
Cohesion: 0.29
Nodes (6): name, private, scripts, build, test, type

### Community 127 - "appearance.svelte.ts"
Cohesion: 0.29
Nodes (8): applyLook(), cacheLook(), followAppearance(), LOOK_CACHE_KEY, settleAppearance(), settled, THEME_TOKENS, ThemeLook

### Community 128 - "importNotebook"
Cohesion: 0.22
Nodes (7): errorText(), importNotebook(), MediaStore, sniff(), ImportedMedia, Commands, Tooling

### Community 129 - "AppearanceSettings.svelte"
Cohesion: 0.13
Nodes (22): active, activeTheme, base64Utf8(), builtInDark, builtInLight, copy(), exportTheme(), full (+14 more)

### Community 130 - "default.json"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

### Community 131 - "plugin-consent.json"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

### Community 132 - "draft"
Cohesion: 0.33
Nodes (6): name, needs, outputs, runs-on, draft, id

### Community 134 - "mathAtom.ts"
Cohesion: 0.17
Nodes (20): atomGeometry(), ATOM_SELECTOR, createMathAtom(), guardAtom(), hiddenSource(), isLineEdge(), markSelectedAtoms(), rehydrateAtoms() (+12 more)

### Community 135 - "createWebBackend"
Cohesion: 0.09
Nodes (28): createWebBackend(), adoptFolder(), currentNotebooksLocation(), emitDialog(), emitError(), getChannel(), handleDrop(), handleStoreError() (+20 more)

### Community 136 - "notes"
Cohesion: 0.40
Nodes (5): notes, name, outputs, runs-on, body

### Community 137 - "NotebookDialogs.svelte"
Cohesion: 0.06
Nodes (37): allPages, busy, busyTicket, canConfirm, choosePicture(), close(), confirmLabel, copyP2pTicket() (+29 more)

### Community 138 - "tauri.release.conf.json"
Cohesion: 0.50
Nodes (3): bundle, createUpdaterArtifacts, $schema

### Community 144 - "common"
Cohesion: 0.60
Nodes (5): collab, collab-wasm, common, common-wasm, rednotes-plus

### Community 146 - "topbar.ts"
Cohesion: 0.07
Nodes (30): PORT, Report, scribble(), sleep(), Target, until(), draw(), onPage() (+22 more)

### Community 151 - "text.ts"
Cohesion: 0.08
Nodes (37): TextBlock, MathShape, baselineOf(), blockLocalPoint(), cache, estimateMathEm(), FontOption, hitMathRun() (+29 more)

### Community 152 - "resync.rs"
Cohesion: 0.07
Nodes (17): a_fresh_schedule_after_giving_up_starts_normally(), MIN_PULL_INTERVAL_MS, Next, GiveUp, Idle, Retry, PullReason, Behind (+9 more)

### Community 153 - "with"
Cohesion: 0.05
Nodes (40): concurrency, cancel-in-progress, group, OWNER, TAGS, name, permissions, runs-on (+32 more)

### Community 154 - "wire.rs"
Cohesion: 0.04
Nodes (55): ASSET_MIMES, check_ticket_len(), InvalidRelayUrl, FALLBACK_FILE_NAME, is_reserved_device_name(), is_share_id(), LayerDiff, MAX_FILE_NAME_CHARS (+47 more)

### Community 155 - "CollabManager"
Cohesion: 0.05
Nodes (30): CollabManager, colorForPeer(), PendingIds, bumpAsset(), checkSaveGuard(), handleSave(), keepSaved(), LINKED_NEW_NOTE (+22 more)

### Community 156 - "licenses.ts"
Cohesion: 0.05
Nodes (48): appDir, data, npmPackageJson, appDir, byClass(), cargoDrafts(), CargoMetadata, cargoMetadata() (+40 more)

### Community 157 - "plugins.rs"
Cohesion: 0.07
Nodes (28): a_capped_read_stops_one_byte_past_the_limit_however_long_the_entry(), an_install_is_announced_to_one_editor_window(), announce_target(), API_VERSION, backup_id(), backup_names_are_read_back_to_their_plugin_id(), CONSENT_FILE, CONSENT_LOCK (+20 more)

### Community 158 - "writing.ts"
Cohesion: 0.14
Nodes (29): median(), nearestAxis(), percentile(), profileSharpness(), sharpestAngle(), theilSen(), around(), attachAsRider() (+21 more)

### Community 159 - "images.ts"
Cohesion: 0.13
Nodes (15): ByteLru, bucketPx(), decodeSize(), imageSizeFromBytes(), Size, decodeSized(), FULL_IMAGES, ImageLike (+7 more)

### Community 160 - "webSvg.ts"
Cohesion: 0.11
Nodes (22): browserSvgDom(), cleanCss(), cleanSvgTree(), compact(), descendants(), isHrefAttr(), isSafeCssUrl(), isSafeHref() (+14 more)

### Community 161 - "room.rs"
Cohesion: 0.13
Nodes (47): a_busy_host_refuses_and_a_join_retries_until_it_has_room(), a_delta_is_checked_against_the_policy_its_author_saw(), a_demoted_peer_that_rejoins_with_its_key_stays_a_viewer(), a_guest_fetches_an_attachment_the_host_holds_and_it_matches(), a_host_that_holds_other_bytes_ends_the_fetch(), a_host_that_is_serving_its_limit_of_attachments_says_busy(), a_host_without_the_attachment_and_no_origin_gives_an_error_not_bytes(), a_host_without_the_attachment_hands_the_fetch_to_its_origin() (+39 more)

### Community 162 - "Notice"
Cohesion: 0.09
Nodes (25): a_change_too_big_for_gossip_reaches_the_peers_as_a_changed_notice_and_a_pull(), a_dropped_delta_is_recovered_by_pulling_the_state_it_was_missing(), a_kicked_peer_never_learns_the_new_topic_and_cannot_rejoin(), a_moved_guest_keeps_editing_on_the_new_topic(), a_removed_peer_is_told_and_its_driver_ends(), after_a_kick_the_remaining_peer_learns_the_new_topic_and_keeps_syncing(), append_text(), Draining (+17 more)

### Community 163 - "NeedsFull"
Cohesion: 0.08
Nodes (41): a_note_may_have_up_to_the_page_cap(), check(), check_page_count(), entry_names_are_fresh(), entry_names_are_one_plain_name_under_pages(), INK_SUFFIX, is_valid_page_entry(), Manifest (+33 more)

### Community 164 - "webFsStore.ts"
Cohesion: 0.11
Nodes (9): FsAccessBlobStore, FsDirectoryHandle, FsFileHandle, isNotFound(), isSafeNoteFilename(), pickDirectoryHandle(), requestDirectoryPermission(), supportsDirectoryPicker() (+1 more)

### Community 165 - "ThemeEditor.svelte"
Cohesion: 0.13
Nodes (15): change(), changedCount, colors, coloursOpen, commitName(), label(), nameDraft, open (+7 more)

### Community 166 - "data.rs"
Cohesion: 0.06
Nodes (86): a_folder_is_listed_once_however_its_path_is_spelled(), a_full_list_refuses_a_new_folder_and_drops_nothing(), add_known(), change_folder(), change_notebooks_folder(), check_forget(), check_room(), current_location() (+78 more)

### Community 167 - "note.rs"
Cohesion: 0.20
Nodes (18): new_note(), text_len(), duplicate_tapes(), is_drawing(), normalize_fixes_page_ids_and_folded_sections(), normalize_prunes_cards_no_tape_uses(), normalize_prunes_chosen_layers_that_are_gone(), note_with() (+10 more)

### Community 168 - "MathEditor.svelte"
Cohesion: 0.08
Nodes (30): insertSnippet(), nextSlot(), PaletteItem, PaletteTab, slotsOf(), SnippetEdit, SYMBOL_TABS, blockStatus (+22 more)

### Community 169 - "layerDiff.ts"
Cohesion: 0.16
Nodes (7): LayerUpdate, applyLayerDiff(), diffBlocks(), isEmptyDiff(), LayerDiff, OrderedDiff, rebaseBlocks()

### Community 170 - "change_consent_at"
Cohesion: 0.33
Nodes (6): a_consent_change_that_changes_nothing_writes_nothing(), change_consent_at(), concurrent_consent_changes_keep_every_one(), consent_lock(), read_consent_at(), write_consent_at()

### Community 171 - "smooth.ts"
Cohesion: 0.16
Nodes (23): arcLengths(), bernstein(), chainPoints(), cornerTip(), displaces(), dist(), distToPolyline(), findPeaks() (+15 more)

### Community 172 - "linkBadges.ts"
Cohesion: 0.17
Nodes (16): BADGE_SIZE, BadgeAction, badgeBox(), badgeMenu(), BadgeMode, badgeMode(), badges, INK_COOLDOWN_MS (+8 more)

### Community 173 - "lint.ts"
Cohesion: 0.13
Nodes (16): app, pkg, problems, sources, directTauriImports(), eventsWithoutWrapper(), eventWrapperNames(), iconButtonsWithoutTitle() (+8 more)

### Community 174 - "WebAssetManager"
Cohesion: 0.07
Nodes (19): isSafeNoteId(), hasWasmBuild, loadTestWasm(), makeFakeUrls(), setup(), wasmBinaryPath, WebBackendOptions, base64ToBytes() (+11 more)

### Community 176 - "pageClipboard.svelte.ts"
Cohesion: 0.24
Nodes (11): absolutizeLinks(), absolutizePage(), isPasteBack(), keptPageIds(), mapBlocks(), pageAssets(), relativizePage(), page (+3 more)

### Community 177 - "session.test.ts"
Cohesion: 0.12
Nodes (21): NO_CHANGE, planStraighten(), previewStraighten(), Release, releaseAt(), releasedBlock(), sameIds(), sameStrengths() (+13 more)

### Community 178 - "paths.rs"
Cohesion: 0.13
Nodes (18): JotNote, JotPageRef, list_jot_notes(), load_jot_notes(), parse_jot_value(), save_jot_notes(), set_jot_notes(), data_dir() (+10 more)

### Community 179 - "mathEdit.ts"
Cohesion: 0.09
Nodes (23): inlinePopoverPlacement(), PopoverBox, PopoverViewport, blockPopoverPlacement(), decideMathCommit(), failedMathSize(), mathBlockAt(), mathBlockFromEdit() (+15 more)

### Community 180 - "AppHandle"
Cohesion: 0.11
Nodes (32): answer(), answer_plugin_consent(), change_consent(), clear_plugin_data(), consent_path(), disable_plugin(), editor_only(), enable_plugin() (+24 more)

### Community 181 - "describe_held_in"
Cohesion: 0.38
Nodes (6): a_held_attachment_is_described_by_its_bytes_and_one_not_held_is_left_out(), describe_held(), describe_held_in(), HeldAsset, servable(), collab_send_change()

### Community 182 - "penButtons.ts"
Cohesion: 0.17
Nodes (16): sameTwoTools, BARREL_TAP_MAX_DIST, BARREL_TAP_MAX_MOVE, BARREL_TAP_MAX_MS, BarrelAction, BUTTON_AUXILIARY, BUTTON_ERASER, BUTTON_PRIMARY (+8 more)

### Community 183 - "arrange.test.ts"
Cohesion: 0.32
Nodes (3): Arrange, arrange(), blocks

### Community 184 - "routes/+layout.svelte"
Cohesion: 0.11
Nodes (11): @fontsource-variable/funnel-display@^5.3.0, @fontsource-variable/funnel-sans@^5.3.0, AUDIENCE, GESTURE_EVENTS, installPageZoomGuard(), nudgedViewport(), resetPageZoom(), { children } (+3 more)

### Community 185 - "thumbQueue.ts"
Cohesion: 0.14
Nodes (14): createThumbQueue(), cancel(), finish(), forget(), pump(), startNext(), depsKey(), Idle (+6 more)

### Community 186 - "run"
Cohesion: 0.12
Nodes (6): create_main_window(), run(), init_safe_mode(), export_bindings(), get_builder(), enable()

### Community 187 - "topbar.ts"
Cohesion: 0.08
Nodes (21): bad, clickAt(), clickSel(), draw(), first(), exeInTemp, exePaths, history (+13 more)

### Community 188 - "MemoryBlobStore"
Cohesion: 0.16
Nodes (4): createDefaultBlobStore(), IndexedDbBlobStore, MemoryBlobStore, txDone()

### Community 189 - "ColorSwatch.svelte"
Cohesion: 0.07
Nodes (32): draft, {
    id,
    value = $bindable(),
    onChange,
    label,
    description,
    placeholder,
  }, anchor, button, hide(), measure(), onKeyDown(), onMove() (+24 more)

### Community 190 - "MathEditor"
Cohesion: 0.06
Nodes (7): requestRedraw(), InlineMathEdit, MathEditor, RichEditorBridge, sameRuns(), TextEditor, trimRunsEnd()

### Community 191 - "commands/versions.rs"
Cohesion: 0.44
Nodes (10): dir_for(), keep_version(), list_versions(), note_id(), NoteVersion, open_version_copy(), prune_versions(), restore_version() (+2 more)

### Community 192 - "Page"
Cohesion: 0.17
Nodes (4): Page, Data model and file format, Data model (`common/src/structs/data/`), File format: `.rnpf`

### Community 193 - "SegmentedControl.svelte"
Cohesion: 0.17
Nodes (14): highlightStyle(), keyTarget(), SegmentOption, tabStop(), none, buttons, choose(), cols (+6 more)

### Community 194 - "tabBarLayout.ts"
Cohesion: 0.11
Nodes (16): BarAction, barChromeWidth(), BarPlan, MIN_TAB_AREA, planBar(), revealOffset(), WIDE_MERGED, revealActive() (+8 more)

### Community 196 - "historyManager.svelte.ts"
Cohesion: 0.18
Nodes (9): selectionIds(), plural(), record(), Recorded, unrecorded(), HistoryEntry, idsChanged(), itemsChanged() (+1 more)

### Community 197 - "PageRail.svelte"
Cohesion: 0.16
Nodes (14): current, down(), dragging, left, move(), n, pageAt(), pages (+6 more)

### Community 198 - "unloadGuard.test.ts"
Cohesion: 0.20
Nodes (12): flushableTabs(), GuardedTab, installUnloadGuard(), flush(), onBeforeUnload(), onVisibilityChange(), needsLeaveGuard(), dirty (+4 more)

### Community 199 - "install_with_limits"
Cohesion: 0.17
Nodes (15): a_file_that_is_larger_than_it_declares_is_refused_while_extracting(), a_manifest_that_lies_about_its_size_is_refused_while_read(), a_package_that_declares_too_much_data_is_refused_before_extraction(), check_declared(), default_main(), fingerprint(), inside(), install_with_limits() (+7 more)

### Community 200 - "links.ts"
Cohesion: 0.05
Nodes (58): here(), linkNote(), linkPage(), merged, blockLink(), canCarryLink, deletedPageNotice(), fileName() (+50 more)

### Community 201 - "collab.test.ts"
Cohesion: 0.25
Nodes (7): collabWasmPath, hasCollabWasm, CollabWasm, loadCollabWasm(), qrCodeSvg(), qrCodeSvgForBytes(), load()

### Community 202 - "Dev orchestrator (main model)"
Cohesion: 0.17
Nodes (11): Advisor, Dev orchestrator (main model), Final report, Models, Parallel work, Preparing, Review, The brief (+3 more)

### Community 203 - "isContentLayer"
Cohesion: 0.23
Nodes (6): LayerRef, resolveActiveLayer(), withActiveLayer(), firstContentLayerIndex(), isContentLayer(), usable()

### Community 205 - "webSaveFile.ts"
Cohesion: 0.20
Nodes (7): FsWritable, chooseSaveFile(), FsSaveFileHandle, NOTEBOOK_TYPES, SaveFilePickerOptions, SaveTarget, writeFileCopy()

### Community 206 - "Tabs.svelte"
Cohesion: 0.03
Nodes (59): compact, contentLayerCount, editable, insertPdf(), layerMenu(), renaming, rightBarTabs, startRename() (+51 more)

### Community 207 - "pageDiff.ts"
Cohesion: 0.25
Nodes (8): diffOrdered(), byId(), droppedPageIds(), rebaseFields(), rebaseLayers(), rebasePage(), rebasePages(), sameValue()

### Community 208 - "linkedCards.test.ts"
Cohesion: 0.48
Nodes (3): applyCardsMessage(), CardsMessage, CardProgress

### Community 210 - "registrations.test.ts"
Cohesion: 0.57
Nodes (5): names(), ownedBy(), pluginIdPrefix(), registrationName(), items

### Community 212 - "bump.ts"
Cohesion: 0.14
Nodes (11): current, edits, esc, files, json, next, repo, tauriConf (+3 more)

### Community 213 - "mergeContent.ts"
Cohesion: 0.28
Nodes (12): MergedPages, mergeNotePages(), mergeBlocks(), mergePage(), storedBlock(), MergeOptions, NONE, pageShape() (+4 more)

### Community 214 - "FileSystemNavigator"
Cohesion: 0.11
Nodes (10): count(), FileSystemNavigator, walk(), getAllFolders(), isFile(), isFolder(), Portable mode, Third-party notices (+2 more)

### Community 215 - "hslToRgb"
Cohesion: 1.00
Nodes (3): hslToRgb(), f(), k()

### Community 216 - "ActiveSession"
Cohesion: 0.22
Nodes (6): ActiveSession, close_collab_for_window(), CollabRuntime, only_the_matching_session_is_taken(), PresenceState, take_if()

### Community 217 - "AppShell.svelte"
Cohesion: 0.03
Nodes (86): openSettingsSection(), commandRegistry, announcePluginInstall(), { children }, hideChrome, openNote(), quit(), attachments (+78 more)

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

### Community 223 - "Settings"
Cohesion: 0.29
Nodes (10): get_settings(), load_settings(), save_settings(), set_settings(), SettingsUpdate, PenPressure, Light, Off (+2 more)

### Community 224 - "figures.ts"
Cohesion: 0.27
Nodes (8): arrowHead(), axis(), figureIcon(), FIGURES, figureShapes(), ORIGIN_3D, shapeSvgPath(), o

### Community 225 - "touchUp"
Cohesion: 0.24
Nodes (9): endInk(), onPointerUp(), touchLifted(), touchUp(), isSelectionTap(), cancel(), up(), isRevealTap() (+1 more)

### Community 226 - "Dev worker (delegated)"
Cohesion: 0.29
Nodes (6): All modes, Dev worker (delegated), Keep your context small, Mode A: implement, Mode B: fresh-eyes review, Mode C: advise

### Community 227 - "pageDate.ts"
Cohesion: 0.29
Nodes (9): CalendarDay, firstWeekday(), format, isSameDay(), monthGrid(), weekdayNames(), WeekInfoLocale, withDay() (+1 more)

### Community 228 - "pageRail.ts"
Cohesion: 0.24
Nodes (5): pageRailSide(), RailSide, Pages, Pages, layers and scrolling, Scroll mode

### Community 230 - "BackgroundPattern"
Cohesion: 0.22
Nodes (9): BackgroundPattern, Cornell, Dots, Isometric, Lines, Margin, Squares, Staff (+1 more)

### Community 232 - "CollabDoc"
Cohesion: 0.25
Nodes (3): asset_info(), asset_manifest_skips_entries_it_cannot_read_and_register_refuses_bad_ones(), CollabDoc

### Community 234 - "releaseNotes.ts"
Cohesion: 0.38
Nodes (4): InlinePart, NoteBlock, parseInline(), parseReleaseNotes()

### Community 235 - "BarrelDoublePress"
Cohesion: 0.29
Nodes (7): BarrelDoublePress, CyclePresets, FocusMode, LastTool, Off, TwoTools, Undo

### Community 237 - "activeLayer.test.ts"
Cohesion: 0.33
Nodes (5): a, b, bg, layers, pdf

### Community 239 - "coverIcons.ts"
Cohesion: 0.60
Nodes (3): COVER_ICONS, CoverIcon, CoverIconComponent

### Community 240 - ".cleanCache"
Cohesion: 0.40
Nodes (3): Decisions and tech debt, Stay on Tauri — do not rewrite in GPUI, Tech debt / known issues

### Community 242 - "Live collaboration"
Cohesion: 0.50
Nodes (3): Crates, Live collaboration, Sessions

### Community 243 - "plugins"
Cohesion: 0.50
Nodes (4): plugins, name, needs, runs-on

### Community 244 - "ToolbarDock"
Cohesion: 0.40
Nodes (5): ToolbarDock, Bottom, Left, Right, Top

### Community 245 - "BarrelButton"
Cohesion: 0.50
Nodes (4): BarrelButton, Eraser, Highlighter, Lasso

### Community 246 - "Language"
Cohesion: 0.50
Nodes (4): Language, De, En, System

### Community 253 - "PageRailMode"
Cohesion: 0.50
Nodes (4): PageRailMode, LeftHand, Off, RightHand

## Knowledge Gaps
- **228 isolated node(s):** `Found`, `Missing`, `Refused`, `BadInvite`, `Busy` (+223 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 2579 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **34 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `create_main_window()` connect `run` to `AppShell.svelte`, `paths.rs`?**
  _High betweenness centrality (0.421) - this node is a cross-community bridge._
- **What connects `Found`, `Missing`, `Refused` to the rest of the system?**
  _228 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `registry.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.061495457721872815 - nodes in this community are weakly interconnected._
- **Why does `t()` connect `t` to `importNotebook`, `AppearanceSettings.svelte`, `plugins.ts`, `app_src_lib_tauri_bindings_page`, `PageOverview.svelte`, `registry.ts`, `mathAtom.ts`, `math.ts`, `createWebBackend`, `NotebookDialogs.svelte`, `LassoMenu.svelte`, `Paper.svelte`, `ColorPicker.svelte`, `Toolbar.svelte`, `topbar.ts`, `PdfImportDialog.svelte`, `#lib`, `text.ts`, `ZoomWritingBox.svelte`, `export/[id]/+page.svelte`, `CollabManager`, `settings/+page.svelte`, `present/+page.svelte`, `PopupManager`, `ThemeEditor.svelte`, `MathEditor.svelte`, `LassoManager`, `inlineMath.ts`, `workspace.ts`, `PenSettings.svelte`, `canvasManager.svelte.ts`, `session.test.ts`, `CropDialog.svelte`, `TextEditorOverlay.svelte`, `cover.ts`, `ColorSwatch.svelte`, `MathEditor`, `StudyReview.svelte`, `tabBarLayout.ts`, `web.ts`, `PageRail.svelte`, `links.ts`, `isContentLayer`, `Tabs.svelte`, `openPdf`, `leitner.ts`, `AppShell.svelte`, `FolderPicker.svelte`, `JotPagePicker.svelte`, `ContentManager`, `page.ts`, `export.ts`, `importedNote.ts`, `.mergePages`, `browser.ts`, `coverIcons.ts`, `translate.ts`, `importPdfPages`?**
  _High betweenness centrality (0.097) - this node is a cross-community bridge._
- **Should `plugins.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.03581929965249933 - nodes in this community are weakly interconnected._
- **Why does `PopupManager` connect `PopupManager` to `AppearanceSettings.svelte`, `plugins.ts`, `t`, `export.ts`, `NotebookDialogs.svelte`, `Tabs.svelte`, `pageClipboard.svelte.ts`, `canvasManager.svelte.ts`, `CropDialog.svelte`, `#lib`, `routes/+layout.svelte`, `AppShell.svelte`, `CollabManager`, `settings/+page.svelte`?**
  _High betweenness centrality (0.031) - this node is a cross-community bridge._
- **Should `app_src_lib_tauri_bindings_page` be split into smaller, more focused modules?**
  _Cohesion score 0.04695304695304695 - nodes in this community are weakly interconnected._
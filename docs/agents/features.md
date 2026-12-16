# Features

What is done and how it was built (see `ROADMAP.md` for the plan), the zoom writing box, reordering by hold, notebooks embedded in exports and study mode.

## Tier 1 — blockers for real classroom use

- [x] **Autosave.** 1.5 s after the last change; also on quit. Setting to turn off.
- [x] **Text blocks.** Text tool, rich-text `contenteditable` overlay (bold, italic,
      underline, strikethrough, inline colour/size/font, alignment, offline font
      presets), wrap shared with the canvas.
- [x] **Images and attachments.** Toolbar, paste, or drag and drop from the
      file manager (`import/drop.ts`); stored as archive assets.
- [x] **PDF import + annotation.** A dialog (`import/PdfImportDialog.svelte`)
      shows page thumbnails; pick pages by tapping or ranges ("1-3, 7"), then
      insert them as new pages (PDF page as background; after the current page
      or at the end) or as images on the current page. From the sidebar or the
      toolbar's insert button. Scans stored too large are detected and offered
      at their real paper size (`import/pdfScale.ts`).
- [x] **Export.** Dedicated page (`routes/export/[id]`, Ctrl+E): all/current
      pages, the lasso selection, or **regions** saved on each page (a
      format such as A4 or free-form; drag to move/resize, drag handle to
      reorder, all undoable; "Cover content" tiles the drawing). PDF, PNG, JPG, SVG; resolution and a background choice
      (paper, white, colour or transparent, plus a ruling switch; `render/background.ts`, the one place that decides it).
      Transparent is white for PDF and JPG. PDF is raster (JPEG); SVG is vector.
      **Keep tape over content** is off by default, so tape is left out
      (see Study mode below).
- [x] **Touch-only operation.** Undo/redo buttons and 2-/3-finger taps.
- [x] **Highlighter.** `Stroke.opacity`, drawn with a multiply blend (`screen`
      on dark paper) so ink underneath stays crisp. The blend is isolated per layer in every
      renderer (`drawLayer` draws a layer with highlighter on a scratch
      canvas; SVG `isolation: isolate`; PDF transparency-group forms), so a
      highlighter never darkens the paper or the layers below differently
      on screen and in export.

## Tier 2 — competitive

- [x] Shapes and straightedge: hold-to-snap shapes (`shapes.ts`; keep
      the pen down after the snap to resize and turn it, `dragTransform`), the ruler
      (`ruler.ts`), and a shape tool (`figures.ts`: lines, arrows,
      rectangles, ellipses, triangles, 2D/3D coordinate axes), each shape
      saved as plain strokes
- [x] Layer panel
- [x] Page navigator with real thumbnails, reorder, duplicate
- [x] Page overview (`PageOverview.svelte`, Ctrl+G or the page counter):
      grid of all pages, drag to move (grip, or anywhere with a mouse),
      select several to duplicate/delete/merge/copy/cut/make a section,
      context menus; paste pages from the page clipboard, also from another
      note.
- [x] Sections: a section is a run of consecutive pages with the same
      `Page.section` id; every page carries the name, so section edits are
      ordinary `pages` changes and undo works unchanged. Pure helpers in
      `lib/editor/sections.ts` (tested); `contentManager.restructure(label,
      fn)` applies one as an undo step and stays on the same page. A run
      split in two becomes two sections (`splitRepeats`). Folding is view
      state (`State.collapsed_sections`), not an undo step.
- [x] Scroll mode for fixed pages (`scrollLayout.ts`, `ScrollPages.svelte`)
      and Endless vertical pages (`width > 0, height = -1`, `pageFormats.ts`):
      see `pages.md`.
- [x] Pen presets (saved colour + width, one-tap switch)
- [x] Search across notes: Ctrl+K "In notes" (`common::io::search`, a `text`
      entry per file, cached in `src-tauri/src/search.rs`); tags: notebook
      settings, "Tags…" in the menu, dashboard filter (`library/tags.ts`)
- [ ] Stroke eraser vs pixel eraser; erase-by-lasso
- [x] Selection transforms: move, scale, rotate, flip, level (turn on to the
      nearest page axis, `editor/straighten/level.ts`; lines of writing
      lined up by a slider, `editor/straighten/writing.ts`; wobbly lines
      smoothed by a slider, `editor/straighten/smooth.ts`), move to another page
      (`movePage.ts`), copy/cut/paste also between notes (`blockClipboard`);
      text and images keep a stored rotation, images also flips and a crop
      (see `pages.md`)
- [ ] Snapping, stroke stabilization (straight-line snap: hold at the end;
      smoothing after the fact is the Straighten popover's "Smooth lines"
      slider, `editor/straighten/smooth.ts`)
- [x] Hold-to-switch tools: the `barrel_button` setting (lasso, or eraser /
      highlighter while held). A double-press (`barrel_double_press`) can swap
      between `barrel_tool_a` and `barrel_tool_b` (`two_tools`, default pen and
      lasso; `nextTwoTools` in `penButtons.ts`; the laser is never offered).
      A settings file that still has the removed `pen_highlighter` value loads
      as `two_tools` over pen and highlighter (`Settings::from_stored` on
      desktop, `migrateLegacySettings` in `platform/webSettings.ts` on web).

## Tier 3 — beyond class

- [ ] Audio recording synced to strokes (tap a stroke, hear that moment)
- [ ] Mobile/tablet builds
- [ ] Sync (folder-based may be enough, given the file format)
- [x] Templates: margin, Cornell, isometric, staff and weekly planner (`paper.ts`)
- [x] LaTeX blocks (`editor/math/`, see `editor.md`; the Formula tool and its palette)
- [ ] Shape/handwriting recognition, including handwritten maths
- [ ] Note linking and backlinks, custom themes

## Formulas

A formula is a LaTeX block: typeset to vector paths, drawn on the page, kept
in SVG and vector PDF exports, and selectable with the lasso. The Formula tool
and "Insert formula" (Alt+=) open the editor; the editor's source, palette,
Tab slots and leave routes are in `editor.md` (Formulas). Its typesetter and
file format are in `editor/math/` and `file-format.md`.

## Zoom writing box

A magnified writing strip docked at the bottom of the editor (OneNote /
GoodNotes style; `ZoomWritingBox.svelte`, state in
`state/zoomBoxManager.svelte.ts`, geometry in `zoomBox.ts`, tested). The
same component draws the dashed target frame on the page (`part="target"`,
dragged to move) and the strip (`part="strip"`). The strip only writes: it
takes the pen or highlighter and ignores other tools, and wraps each stroke
in its own history step like `canvasController`, so undo and linked windows
see it. Auto-advance moves the box right after a stroke reaches the last
quarter of the **box** (`advanceThreshold`); the strip usually shows more
than the box, so its tint is drawn from that page position, not as a
fraction of the strip.

## Study mode

Tape (`Block::Tape`, format v11) covers part of a page until it is tapped.
It is drawn above every layer of its page, so a layer decides only the
tape's visibility and locking. Ink written later over a covered tape ends up
under it: reveal the tape first. Reveal is per-window view state
(`study/tapeView.svelte.ts`), never saved, so reopening a note covers
everything again.

- **Tools.** The tape tool (`tools/tapeHandlers.ts`) drags a strip or a box
  in one of the four `TAPE_COLORS` (`editor/tape.ts`); each one is one undo
  step. A drag of at most `REVEAL_TAP_MOVE` (12) screen px is a tap, measured
  at the zoom: it toggles the tape under the press, and on empty paper makes
  nothing. A box needs both sides of at least `TAPE_MIN_LENGTH` (8 units).
  The preview and the lift use the same rule (`tapeFromDrag`, `tapeGesture`).
  "Cover with tape" in the lasso menu covers a selection. In any tool, a
  quick one-finger tap with touch drawing off toggles a tape too; in scroll
  mode it first makes the page it lands on current, as the pen does.
- **Study mode** (`TOOLS.study`, `tools/studyHandlers.ts`, transient and
  hidden from the tool list). A tap toggles a tape and a drag pans the view;
  nothing is drawn. The options bar has five icon buttons (each with a tooltip): Reveal all, Hide all, remove tape from the page or the notebook, and Review cards.
  Reveal and hide change no blocks, so they add no history entry. View-only
  guests may use it.
- **Removing tape** (`study/removeTape.ts`, `study/RemoveNotebookTape.svelte`).
  Quick Open and the options bar (not for view-only tabs) offer "Remove tape
  from this page" and "Remove tape from this notebook…". Each is one undo step
  via `contentManager.restructure`. The notebook one asks first, with the count
  in its question. The pure part (which tapes go, the new layers, the counts,
  the toast) is `removeTapesFromLayers` and `removeTapesFromPages` in
  `editor/tape.ts`. A tape on a locked layer stays and is counted in the toast;
  a hidden, unlocked layer's tape goes, since the tape is still in the note. A
  removed card's reveal is dropped (`tapeView.forget`). Its flashcard progress
  in `state.cards` is left in the file: no code prunes progress when ink or a
  page is deleted, so the removal does not either.
- **Flashcards.** Every tape is a card. The prompt is the page area around the
  tape with it covered, the answer the same area revealed (`study/deck.ts`,
  `cardArea`). Scheduling is Leitner, 5 boxes at 1, 3, 7, 14 and 30 days
  (`study/leitner.ts`), keyed by `card_id` in the note's `state.cards`. Again
  drops a card to box 1; Got it moves it up one box. Progress is kept in this
  copy of the file only: `share.ts` and `embedNote.ts` clear it. Review
  (`study/StudyReview.svelte`, `study/grading.ts`) covers this page, this
  section or the notebook. The card picture keeps its own ratio and is
  centred in the space the dialog leaves (at most 55vh): its container is a
  size container and `CardImage` sizes the picture in its `cqw`/`cqh`, so a
  short window shrinks the picture and the grading buttons stay on screen.
  Grading is disabled, with the reason shown, in a linked mirror and for a
  view-only guest, since their progress would not be saved.
- **Presenter.** The audience window draws the presenter's revealed tapes
  (the `tapes` message in `present/protocol.ts`).
- **Exports.** "Keep tape over content" (off by default) draws covered tape
  over the content in PNG, JPG, SVG and PDF exports, and in the export page's
  copy. Off, the export shows the notes as if revealed, so the answers stay
  hidden. The lasso "Copy as image" leaves tape out. There is no separate
  print path.
- **File names.** The export page's "File name" template (`export/fileName.ts`,
  tested; the `export_name` setting, `{notebook}` by default) fills in
  `{notebook}`, `{page}` and `{date}` (the local day, `YYYY-MM-DD`), keeps other
  text, and cleans the result for Windows and Linux. Several files are numbered:
  the number leads the name when the template has `{page}`, and otherwise
  follows the notebook's name as before. `.rnpf` copies still take the
  notebook's title.

## Reordering by hold

`editor/holdReorder.svelte.ts` (`HoldReorder`, the `item` action) reorders
toolbar swatches and pen presets: hold then drag with pen or finger, drag
with a mouse; a hold without a move opens the editor. The Windows pen
press-and-hold `contextmenu` counts as the hold. Use it for any in-place
reorder.

## Embedded notebooks in exports

Exports can carry the notebook itself (`export/embed.ts`, tested): a PNG
`rnPf` chunk, SVG metadata, or a PDF embedded file. Dropping or opening
such an export (`open_embedded_note`) opens the note as **external and
unfiled** (`Tab.unfiled`): it has no file of its own, counts as unsaved,
autosave skips it, and the editor banner offers "Save to library…".
`<cache>/embedded` is emptied at startup.

The embedded copy is the exported pages (a selection: only its selected
blocks), built by `embeddedNote` (`export/embedNote.ts`, tested). It always
carries the tape blocks, but never the study progress, the folder or tags, and the cover only with "Include the cover" on (off by default; the share dialog's switch is on by default, and `shareCopy` clears `meta.cover` when it is off). The
"Leave out dates / bookmarks / export regions / links to other notebooks"
switches under "Embed editable notebook" apply `withoutPrivate`
(`library/share.ts`, also used by the share dialog). Dates, bookmarks and
regions default to off; links to other notebooks default to on, as in the
share dialog. `withoutPrivate` always makes a link that names the source note
relative (no `note`), since the copy has a new id; with the switch on it also
removes every link that still names a note, label included.

## Links

A link is an optional `link` (`BlockLink`: `id`, `note?`, `page?`, `label`)
on ink, text boxes and images (format v11). The blocks linked in one action
share `link.id` and form one group. `editor/links.ts` (tested) has the pure
parts: `linkGroups` reads the visible content layers and caches the linked
blocks per `blocks` array, with the bounds read each time (a text box's
bounds change when its font loads); a block on a locked layer stays in its
group, marked `locked`. `resolveLink` decides where a link leads. The on-page link buttons (`editor/LinkBadges.svelte`, mounted in the
editor route) sit just outside each group's top-left corner at a constant
screen size; `editor/linkBadges.ts` (tested) holds their placement, culling,
inert and hidden modes and menu choices. A tap follows the link. A long
press or right click opens Open, Change link…, Select ink and Remove link
(Open only in a view-only tab). Change link and Select ink select the group's
ink on unlocked layers (`editableBlockIds`) with the lasso
(`lassoManager.selectBlocks`); a group with only locked ink offers Open alone. Hover or keyboard focus
outlines the group. The buttons are not drawn in the presenter, thumbnails or
exports, which do not mount the editor route. Their titles and menus come from
`linkTitle` and `editor/linkActions.ts`, which the Links panel shares.

The Links segment of the right bar (`components/LinksPanel.svelte`; its lists
are in `editor/linksPanel.ts`, tested) has two lists. "Linked from" shows the
backlinks to this note: rows to the open page first (`mergeBacklinks`), then
rows to other pages or the whole notebook. A row from this note shows its
`PageThumbnail`; a row from another notebook shows that file's library
`preview` in a `bg-base-3` well. A tap opens the row's page with `openJotRef`.
"On this page" lists the page's link groups with the target's current title
(`linkTitle`, plus the page part of the label), or "Missing: {label}". A tap
follows the link. The ⋯ menu offers Select ink, Change link… and Remove link,
nothing in a view-only tab, and only Open for a group with only locked ink.

The index is asked only while the panel is open: when it opens, on a tab or
window change, on window focus, and after each save in this window
(`saveCount`, from `handleSave.svelte.ts`). A result that arrives after a newer
refresh, or for another note, is dropped. Open tabs are counted from memory at
each refresh, so an unsaved edit in another tab shows at its next refresh.
Edits in other windows show after their autosave (1.5 s).

A copy of a notebook file keeps the note id, so its links to itself are rows
with the original's id. `mergeBacklinks` drops every indexed row whose source
id is an open note's id, so they never show in that note's panel. No Rust
change is needed for this.

A link to this note has no `note`, so a duplicate, a saved or embedded copy
of the note still points into the copy it lives in. A link to another note
stores its `Meta.id` and a page id, never a path. The label is a snapshot
shown only when the target is gone. `noteBacklinks` and `mergeBacklinks`
follow `common/src/io/links.rs`: an open note's rows, merged over the
indexed ones. A linking page has one row per target page, after the note
filter: `(no note, X)` and `(own id, X)` on one page are one row, and the
Rust side drops the duplicate before the limit is counted. The panel keys
its rows by `backlinkKey` (path, linking page, target page).

The lasso menu makes and follows them. "Link…" opens `LinkPicker.svelte`
(the `JotPagePicker` with a heading, "This notebook" listed first and a
"Link the notebook" button; an untitled open note is linked as "Untitled") and gives every linkable block of the selection
(ink, text, images, not tape or formulas) one new group with `linkSelection`,
as one undo step. The selection stays on the same blocks. "Open link" and
"Remove link" show when the whole selection shares one group (`sharedLink`).
Removing keeps the ink. `linkMenuOffer` decides what shows: no "Link…" in a
view-only tab, and no "Remove link" there either. `followLink`
(`util/notes.svelte.ts`) goes where `resolveLink` says: this note's page, a
tab of this window, a library note open in another window (its
`focusFileWindow` shows the page), or a library note, opened. A note that is
not in the library is looked up again after a library reload; if it is still
gone, a warning offers "Remove link" (`removeLinkGroup`, one undo step on the
current page; ink on locked layers keeps its link). That action is not
offered in a view-only tab, and it acts only while the same tab and page are
still current (`sameTabPage`). A page that was deleted gives
`deletedPageNotice`, in `followLink` and in `goToPage`, the event a window
gets when another window follows a link to its note. A jot reference
(`openJotRef`) falls back to its page number instead. The tab and page
changes of these three run inside `mathEditor.leaveThen`, and show the page
in that same callback, so they never run against the old tab while a math
draft lands.

Copies keep links. A copy or paste out of a note names it on the copy's
links to "this note" (`absolutizeLinks`, `absolutizePage`). A paste into
that note drops the name again (`relativizeLinks`, `relativizePage`), and
every copy gets new group ids (`relinkCopies`, one map per paste, so a
group over several layers or pages stays one). Duplicate uses the same
relink. A cut page keeps its id when it is pasted back into the note it was cut from
and that note has no page with it (`keptPageIds`, `isPasteBack`, recorded by
`pageClipboard`), so links to it work again; the paste back also keeps the
tape progress. A copy, a second paste of the cut, or a paste into another
note gets new ids; a paste into another note leaves the cut for its paste
back. Block transforms keep `link` because they spread the block, and
`links.test.ts` checks each one.

# Data model and file format

`NoteData`, the `.rnpf` archive, migrations, atomic writes and incremental saves.

## Data model (`common/src/structs/data/`)

```
NoteData { meta, content, state }
  Meta    -> id, title, folder, tags, created_at, edited_at,
             cover (optional NoteCover { color, image, title, subtitle, icon },
             every part optional; no part set is no cover. color is a palette
             key, 1-32 letters a-z, never a colour value, and a key the app
             does not know is kept and drawn as none; image is the attachment
             id of the cover picture; title and subtitle are text, cleaned by
             `normalize_cover_text` (control characters become spaces, trimmed,
             cut at 80 characters, empty is absent); icon is a Tabler name in
             kebab case, 1-48 of `[a-z0-9-]`, kept when unknown and drawn as
             none. Absent when the note has no cover.
             Read leniently: each part is read on its own, and a value of the
             wrong shape, an invalid id, a colour or icon that is not a key, or
             empty text reads as absent, so a bad cover never makes the note
             unreadable. `build_data` (every open) clears an image a save would
             refuse (not held, not a cover type, or over `MAX_COVER_BYTES`),
             keeping the other parts. Since v11.)
  Content -> pages: Vec<Page>
    Page  -> id (unique, stable), section: Option<PageSection { id, name }>,
             layers, width, height, pattern, pattern_scale, colors, name,
             background_asset (imported PDF page),
             background_crop (optional CropRect of that PDF page),
             regions: Vec<ExportRegion> (export order; format id or "free"),
             created_at (optional, ms; shown with the `page_dates` setting)
             default is A4 (1587 x 2245 units, 192 units per inch,
             `UNITS_PER_INCH` in `pageFormats.ts`; before Nov 2026 it was 96);
             width/height of -1.0 means INFINITE
    Layer -> id, blocks, visible, locked, name,
             kind (optional: absent/"content" = drawing layer; "pattern" =
             the page's ruling, named "Background"; "pdf" = the page's PDF
             background. Both special layers hold no blocks, stay locked and
             are never active; see `pages.md`)
    Block -> #[serde(tag = "type")] enum { Stroke, Text, Image, Tape, Math }
             TS: ({ type: "Stroke" } & Stroke) | ... -- every variant has `id`
             `Block::link()` is the link of a Stroke, Text or Image (none for
             Tape and Math); `Block::asset()` is the image's asset
    Stroke-> id, points (x, y, pressure), color, thickness, opacity,
             smoothed (optional: points are the drawn centre line, as left
             by the eraser; drawn without smoothing again, see `strokeToPath`),
             thinning (optional: pressure response it was drawn with, from
             the `pen_pressure` setting; absent = even width),
             fill / fill_opacity (optional: a closed shape's fill, drawn
             behind the outline along its points; see `editor/fills.ts`),
             link (optional BlockLink, as Image)
    Text  -> id, x, y, width, text, font_size, color,
             rotation (optional, radians clockwise around the box centre),
             font_family (optional preset key or CSS family),
             align (optional "left" | "center" | "right"),
             runs (optional Vec<TextRun>: bold, italic, underline, strikethrough,
             optional color / font_size / font_family; `text` keeps plain text;
             `math` (optional bool): the run is an inline formula and its `text`
             is the LaTeX source, so only color and font_size apply),
             link (optional BlockLink, as Image)
    Image -> id, x, y, width, height, asset,
             crop (optional CropRect), rotation (as Text),
             flip_x / flip_y (optional, mirrored in image space before rotation),
             link (optional BlockLink: the image points somewhere)
    CropRect -> x, y, width, height, normalised 0..1 over the source image;
             absent = uncropped (`editor/crop.ts`)
    BlockLink -> id (shared by the blocks linked in one action, so they get
             one button), note (optional `Meta.id` of the target note; absent
             = the note the block is in), page (optional page id; absent = the
             note as a whole), label (a snapshot of the target's name, shown
             only when the target is gone). Since v11.
    Tape  -> id, card_id (the flashcard identity: moves, resizes and recolours
             keep it, a copy gets a new one), x, y, width, height, rotation
             (optional), color. An opaque cover, tapped to reveal. Drawn above
             every layer of its page; its layer decides only visibility and
             locking. Since v11. Tapes that share a card_id (a merged or
             hand-edited file) share one card and its progress; open keeps
             every id as it is.
    Math  -> id, x, y, width, height, latex, font_size (one em, in content
             units), color, rotation (optional), inline (optional; absent =
             display style). A formula typeset from LaTeX; (x, y, width, height)
             is its box as typeset at the last edit, so bounds and the lasso
             never need the typesetting engine. Since v11.
  State   -> zoom, pan_x, pan_y, current_page,
             active_layers (page id -> the drawing layer id it shows),
             current_layer (that layer's index on the current page; kept
             for older versions, see `pages.md`),
             collapsed_sections  (persisted per note),
             cards (card_id -> { level 1..5, due in ms since the epoch };
             study progress, always written; open drops the cards no tape uses).
             Read leniently: an entry that does not parse, or whose level is
             outside 1..5, is dropped; a null map reads as empty. Copies for
             someone else (share, embed, collab share) are written with no cards.
  attachments are not in NoteData: blocks/pages hold an asset id, and the
  bytes stay in the archive or the cache (see `attachments.md`)
```

## File format: `.rnpf`

A zip archive (`common/src/io/archive.rs`) containing `version`, `meta`,
`state`, `text` (what search and backlinks read: typed text, a formula's LaTeX
source on its own line and a PDF page's text; written on every save; absent in
older files), `assets/index` + `assets/<id>` (raw attachment bytes), an optional
`preview` (PNG of the first page, rewritten on every save, read by the file
browser; absent in older files, which show an icon), `data` and one
`pages/<name>` entry per page. The text entry's per-page `links` are the deduped
targets of that page's links, as `{ note?, page? }` (`[]` when none). A page's
`links` is absent only in an entry from before links were indexed: `get_text`
rebuilds such an entry from the pages, and a partial save parses that page again
rather than reuse it. Current version is **11**: `data` is a manifest
(`common/src/io/manifest.rs`), `{ "revision", "pages": [{ "id", "entry",
"assets", "size" }] }`, listing the pages in note order; each page entry holds
one `Page` in the stored form below, and its `assets` are what
`Page::used_assets` returns. The
reader refuses more than 10,000 pages, entry names that are not `pages/` and
one plain name (optionally ending in `.i`), duplicate page ids, a missing entry, and a page whose id or
attachments differ from its manifest entry, each as `RnpfError::DamagedPages`.
Page entries are written and read only by `common/src/io/ink.rs` (`encode_page`,
`decode_page`). A stroke's `points` are kept empty in the page JSON, and its
points go under the page key `ink`: one flat array of integers per stroke, in
layer then block order. Each point's x and y are in hundredths of a unit (scale
100), its pressure in thousandths (scale 1000), each stored as the difference
from the point before it in the same stroke (the first from 0, 0, 0). A point
reads back within 0.005 units of x and y and 0.0005 of pressure, plus half an
f32 step. A synthetic smooth stroke took about 9 bytes a point (the test
`a_long_stroke_takes_at_most_12_bytes_per_point` holds it to 12). `ink` is absent when the page has no strokes. An entry without it is a verbose
page (the plain `Page` JSON, which v11 files saved before this encoding hold) and
reads as it is. With `ink`, its arrays must match the strokes one for one and
each hold whole points, else the page is `DamagedPages`; `ink: null` is refused
too. `Page` must never write an `ink` field of its own, since `Stored` puts that
key beside the page's fields. A page with strokes is named `pages/<uuid>.i`
(`manifest::INK_SUFFIX`). A build without this encoding refuses that name, because
its name check takes no dot, so it reports the note as damaged rather than reading
the strokes blank. A page with no strokes keeps the plain name (tapes and
formulas are not ink), and a partial save keeps the names of the entries it
copies. The scales are part of v11, which is not released yet.

The pages of a note are capped at 256 MiB together (`MAX_PAGES_TOTAL_BYTES`), on
read and on write: a save over it fails with `RnpfError::NoteTooLarge` before the
note is replaced, so a saved note always reads back. A write counts each page as
`ink::page_size`: the larger of its verbose JSON (the points as floats, the size
the app holds, so the limit still means what it did) and its stored entry. The
manifest records that as `PageRef.size` (0 in files saved before it, which then
count their entry). A read counts each page as `ink::read_size`: its stored bytes,
or 32 bytes a point if more. 32 is the smallest a point takes as verbose JSON
(`{"x":0.0,"y":0.0,"pressure":0.0}`), so the read count never exceeds the write's
`page_size`. A page of zero deltas takes six bytes a point stored, so the reader
counts its points, and it counts them before it builds any point: a page with more
points than the rest of the budget allows is `DamagedPages`. There is no per-page
cap.

The cover picture is capped at 1 MiB uncompressed (`MAX_COVER_BYTES`), on read
and on write. Every writer checks it in `write_assets` (whole and partial saves,
copies, the wasm writer): a save whose cover is over it fails with
`RnpfError::CoverTooLarge` before the note is replaced. Opening (`build_data`)
clears a cover picture that a save would refuse, by the same stated checks and
without reading the picture: the index does not list it, its mime is not one of
the four, or its entry states more than the cap. The other parts stay, and the
picture leaves the file on the next save unless a page uses it. Listings read it with
`Rnpf::cover_image`, which reads `assets/index` and the cover's entry up to the
cap and returns a data URL only for `image/jpeg`, `png`, `webp` or `gif`; on any
problem (too large, missing, another type, damaged) it returns `None` and never
an error, so a bad cover never moves a note to the Problems page. `index::File`
carries `cover_color`, `cover_image`, `cover_title`, `cover_subtitle` and `cover_icon`
(all `#[serde(default)]`, so a stored `File` from before them still loads), and the
wasm `inspect_rnpf` / `inspect_rnpf_meta` return `cover_image` beside `meta`. Earlier versions (v5 added
page ids and sections; v6 the paper patterns
Isometric, Staff, Cornell and Margin; v7 shape fills; v8 the Weekly planner
pattern; v6–v8 with no data change; v9 layer kinds, crops, and rotation and
flips of text and images: `v8_to_v9` puts a "PDF" layer (PDF pages only) and
a "Background" layer below each page's layers; v10 rich text runs, font family
and alignment on `TextBlock`, no data change). Files up to v10 keep the whole
note as `Content` JSON in `data`, which `common/src/io/migrate.rs` upgrades step
by step before deserializing; `get_data` is the one reader of `data`. To change
the format, bump `CURRENT_VERSION` and add a `vN_to_vN+1`.

**Decided by the author:** note links, study tape, LaTeX blocks, inline maths
and notebook covers are part of v11, with no new version or migration, because v11 has not been
released. Once v11 is released, ask the author before changing that: a build
without these types would not read them. The compact ink encoding is the same
case: an older v11 build refuses a note with ink (the `.i` names) rather than
reading it blank.

`migrate_state` fixes `state` to match (v9 shifted
`current_layer`, which counts every layer). Notes from `v0.1.0-alpha.3` and earlier (a gzip stream
with a `REDNOTES` header and MessagePack, not a zip) are converted in place
the first time `Rnpf::new` meets one (`common/src/io/legacy.rs`), keeping the
original as `<name>.alpha3`.

Every write that replaces a note or a version file goes through
`io::atomic::atomic_replace`: the finished temp file (same directory) is
synced, renamed over the target (retried briefly on Windows sharing
conflicts), and removed on failure, leaving the target as it was.
`Rnpf::create_from_data` is the one whole-note writer (`write_copy`, saves and the
alpha.3 upgrade go through it; `update_meta_with_assets` writes whole through the
same `write_archive` on files before v11 and when the cover picture changes;
`create_from_data_revised` is the same writer and returns the revision it wrote); version
copies and `restore_version` call the helper themselves. A backup copied before
a note is replaced is synced first. With no `preview`, a save over the note's own
file keeps that file's preview; a copy saved to another file has none unless given one.

Incremental saves (`Rnpf::save_pages`, `io/partial.rs`) write only the changed
pages. The caller gives the new page order, the changed pages whole, the
attachments of this save as loose files and the revision it last read. The save
returns `NeedsFull`, and the caller writes the whole note instead, unless the
file is v11, has that revision, and every page of the order is changed or in the
manifest; nothing is written before that is known. Each unchanged page's entry is
copied raw under its own name, after the zip reader has checked its CRC; its
attachments are the ones its manifest lists, and its text comes from the old
`text` entry when that lines up with the manifest (otherwise the page is parsed).
The attachments kept are the union over all pages of the new order plus the
cover picture of the save's `meta`, so an unchanged page's attachment is never
dropped, and the new manifest has a fresh revision. `update_meta` on a v11 file copies every entry raw except `meta`, which
keeps the revision and the pages; older files are rewritten whole, and so is a
change of the cover picture (`update_meta_with_assets`, see `library.md`). A revision
names one state of the pages: each full write makes a new one, and a copy or
`update_meta` keeps the one it has. `save_pages_with` takes a hook that runs
once the new file is complete and before it replaces the note; a `NeedsFull`
or an error never reaches it.

Desktop saves use it through `save_note_pages` (`commands/notes.rs`). The
frontend never sends a revision. Each attachment session (`AssetStore`) keeps
the revision of the file it last opened or wrote, with the path it belongs to
(`Session::revision`). A whole save (`save_note`, `save_note_to_storage`,
`save_note_dialog`) records the revision it writes; a Save As or a new note
moves it to the new file. A partial save returns `NeedsFull` with
`UnknownRevision` when the session has none for that path (a new note, an
older file, another file), and with `RevisionChanged` when the file was saved
since, and writes nothing in either case. Only the session's own writes change
the revision it holds, so a file changed by someone else is never merged into.
The hook keeps a version of the file as it was (`keep_version`) and copies the
attachments the save drops into the session cache, so undo still finds them.
Both kinds of save take the same steps, in `save_full` / `save_partial`
(`with_save_steps`): the version, then the recent list, and only for a write.
A failed save changes nothing; the command returns `status: "failed"` after
showing the error, as `save_note` does.

The frontend chooses the save in `editor/savePlan.ts` (`saveTab`, Save As is
always whole). `Tab.savedPages` holds the page keys (`savedPages.ts`) of the
file the window last read or wrote, tagged with its path, and is used only
while the tab's path is that path. It is set in `tabManager.add` for a note
read from a file (not a linked mirror) and by each save that wrote the file; a
promoted mirror drops it, and `markSaved` without keys does too. A page is changed when its settings JSON or a
layer's `blocks` array (by identity, the live Svelte proxies) differs. Blocks
are never edited in place, so a change always gives a new array; a block pushed
in place is missed here and `saveGuard.ts` reports it in dev builds. Keys and
the save payload are taken in one step before the first `await`, so an edit
made while the file is written is sent by the next save. `needsFull` falls back
to the whole note in the same operation; `failed` stops there. The web build has
`capabilities.partialSave` false and writes whole notes.

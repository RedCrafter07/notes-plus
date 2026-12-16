# Library

Recent, pinned and external notebooks, notebook management, file problems and version history.

## Recent, pinned and external notebooks

Recent and pinned notebooks are lists of paths in `data.json`
(`commands/library_state.rs`), not in the notes, so pinning never rewrites
an archive and works for files outside the library. Opening or saving any
note puts it at the top of the recent list (in Rust, `touch_recent`); the
lists are resolved with `index_file` when the dashboard loads and missing
files drop out. `OpenData.is_external` marks a note outside the notebooks
folder: the editor shows a "Save to library…" banner (or opens the dialog
automatically with `prompt_save_external`), which saves it into
the library under a fresh id (`saveToLibrary`, the original stays).
"Share .rnpf…" writes a clean copy (`library/share.ts`) with
`AssetStore::write_copy`, which leaves the tab's own file alone. Export's
Copy and the lasso menu's "Copy as image" go through `arboard`
(`commands/clipboard.rs`), whose clipboard lives as long as the app (on
Linux the app serves what it copied).

The file browser drags with pointer events (`library/dragDrop.svelte.ts`):
drop targets carry `data-drop-folder`, folder cards also `data-spring`, and
custom-ordered notebooks carry `data-notebook-index` (manual order per folder
stored under `folderOrder` in `data.json`, rebased on folder rename). Multi-select
mode (or Ctrl/Shift-click) lets several notebooks be moved or reordered at once.

## Notebooks folder

The library is the `.rnpf` files at the top level of the notebooks folder
(`notebooks_dir`: the folder chosen in Settings, saved as `notebooks_dir` in
`data.json`, else `<app data>/notebooks`). `build_index` lists no other file,
and folders exist only as `Meta.folder`, so a transfer carries only those
files. Versions live in app data and attachments inside each notebook; a
subfolder made by hand is not indexed and is never touched.

Changing the folder is two commands. `pick_notebooks_folder` shows the folder
dialog and returns a `NotebooksFolderSummary` (the path, how many notebooks
each folder holds, how many notebooks of the current folder are open in a
window, and a `FolderRelation`: `Same`, `Inside`, `Contains` or `Separate`); it
switches nothing. Settings then switches at once when the current folder holds
no notebooks, or opens `components/settings/NotebooksFolderDialog.svelte` with the choices
Move, Copy or Don't transfer (Cancel changes nothing). `change_notebooks_folder(target,
transfer)` switches, with `None` for the default folder; "Use default" first
asks `inspect_notebooks_folder(None)` for its summary.

Settings lists the known folders as a radio group (`components/settings/NotebooksFolderList.svelte`,
built from `get_notebooks_folders`). The default folder comes first (`path` None,
`full_path` always set, created when used so it never shows as missing), then the custom
folders kept in `data.json` under `notebooks_folders`, in the order they were chosen. Each row
says whether it `exists` and whether it is `active`, and counts its `.rnpf` notebooks (`None`
when missing). A folder joins the list when a switch to it succeeds (`remember_folder`), and
the folder in use is added when the list is read, so a folder chosen before the list existed
shows up. The default folder is never stored: a switch to its path is a switch to the default.
Choosing a row runs the same `inspect_notebooks_folder` → review → `change_notebooks_folder`
flow as a picked folder; a missing folder cannot be chosen. `forget_notebooks_folder(path)`
removes only the entry: it refuses the folder in use and the default, and never touches a
file. The list holds 20 custom folders; a switch to a new one is refused while it is full
(nothing is dropped). The web build lists no folders and keeps its single-folder display.

The transfer lives in `util/notebooks_transfer.rs` (plain functions over paths,
unit-tested against temporary folders); `commands/data.rs` orders the steps:

- **Refused:** a folder inside or containing the current one (any transfer). A
  move is also refused while a notebook of the current folder is open in a tab
  or window: `WindowRegistry::open_in` counts the registered tab paths, and an
  open tab would save its notebook back into the old folder. Copy has no such
  rule (nor Keep): the open tab keeps its old file, which then shows as external.
- **Copy:** each `.rnpf` is written under a hidden `.<name>.<uuid>.part` name,
  compared byte for byte with its original, then renamed into place
  (`atomic_replace`). Nothing is overwritten. A file identical to the original
  already in the new folder counts as present (a move may still remove the
  original); a different file with the same name is a conflict, left alone and
  reported by name. A failed copy removes the files this run wrote, so the new
  folder and the originals are as they were, and the error names the file.
- **Switch:** only after every copy is in place is `notebooks_dir` saved, under
  `DATA_LOCK` with the cache. If the save fails, the copies are removed again.
- **Move:** recent, pinned and folder-order entries that name a moved notebook
  are rebased to the new folder (`follow_moved_notebooks`) before any original
  goes. Each original is then removed only if it still has the size and
  modification time it had when it was copied and its copy is still there. One
  that changed or cannot be removed stays in the old folder and is reported.
  The old folder itself is never removed.
- **Keep:** the switch alone. The old notebooks stay where they are and leave
  the library; stored paths still name them, so they show as external.

A copy keeps the notebooks' ids, as copying the files by hand would. The web
build switches folders without a transfer: its folder is a browser handle that
cannot be read or removed by path, so its summary reports no notebooks and the
dialog never opens. Conflict and "left behind" reports name the files
(`<id>.rnpf`), since the transfer does not read titles.

## Backlinks

`note_backlinks(note_id)` lists the pages that link to a note, at most 200
(`SearchCache::backlinks`, `common/src/io/links.rs`). It reads only the `text`
entries that search reads, and refreshes the cache from disk on each call, so
it sees saved notes only. The web build computes the same list in
`common-wasm` (`backlinks_json`) from `inspect_rnpf` text (`web.ts`
`noteBacklinks`). Edits in another window show up once they are saved.

Web listings and folder renames read a note through `inspect_rnpf_meta`, which
takes only `meta` and the preview, so a damaged `text` entry does not hide the
note. For a note saved before links were indexed, the desktop reads all its
pages once per session, and the web does so on every search and backlinks call,
until the note is saved.

## Notebook management

Notebooks have a context menu (`use:contextMenu` action: right-click, or a
long press with pen/touch; plus a ⋯ button) with Open, Rename, Move to folder,
Tags, Cover…, Duplicate, Show in file manager and Move to trash; folders have Open and
Rename. Commands live in `commands/library.rs` and rewrite metadata with
`Rnpf::update_meta`, after checking the path is a note in the notebooks
folder. A notebook that is **open in a tab** is changed in the tab and saved
from there instead, or the tab's next save would undo the change. Folders
exist only as `Meta.folder` of the notes in them, so renaming a folder rewrites
every note below it (`rename_folder`).

A notebook's **cover** (`Meta.cover`: a palette key, a picture, a title, a
subtitle and an icon; any one of them is a cover; see `file-format.md`) is
metadata like its title: no undo entry. On a notebook that is not open,
`set_note_cover(path, style, picture)` sets it. `style` is a `CoverStyle`
(`color`, `title`, `subtitle`, `icon`), and each part replaces the stored one,
so `None` clears it: a caller that keeps the text sends it back. `picture` is
a `CoverPicture` (`Keep`, `Remove`, or `Replace { data_url }` with an already
cropped and encoded raster within `MAX_COVER_BYTES`). It refuses a colour that
is not a palette key (1 to 32 letters a to z) or an icon that is not a Tabler
name (`[a-z0-9-]`, 1 to 48), normalises the title and subtitle, refuses a
picture that is not a JPEG, PNG, WebP or GIF data URL, one over the cap, and a
note another live window has open (`held_elsewhere`: a save there would drop the
cover). It stores a new picture under a fresh id through
`Rnpf::update_meta_with_assets`. That writer copies the note raw with only
`meta` changed when nothing is added and the picture stays (a colour change,
and every rename, move or tag change through `update_meta`); otherwise it
writes the whole note from itself plus the new picture, which drops the old
one and keeps the preview. Duplicate keeps the cover (`Meta::copy_as`, which
`open_version_copy` uses too), and so does the web duplicate. A meta change
that would name a picture the note does not hold fails with `MissingAsset`
and leaves the note as it was. The web build does the same with `update_rnpf_meta`, whose patch takes `cover`
(omitted, `null` or a cover) and `cover_image` (`{ mime, base64 }`, stored
under the patch's `cover.image`, which the caller picks); `setNoteCover` in
`platform/web.ts` builds it. The web listings fill `File.cover_color`,
`cover_image`, `cover_title`, `cover_subtitle` and `cover_icon` from
`inspect_rnpf_meta`, as `index_file` does on desktop.

**Cover…** (also a button in Notebook settings, which takes external notebooks
too; not in the external-file menu, nor for a notebook a view-only guest
has open) opens the cover dialog, a `NotebookDialogs.svelte` `cover` dialog. It
edits a colour from the palette (or none), a title, a subtitle, an icon (the
grid of `library/coverIcons.ts`; none, or one icon) and a picture. The edit
starts from the notebook's stored parts (`coverEditFor`), and a stored colour or
icon key this build lacks stays in the edit and is sent back unchanged unless
the user picks another. Save is enabled when the style it would save
(`coverEditStyle`) differs from the one the dialog opened with, or a picture
changed (`coverEditDirty`), so a title typed as the notebook's name is no
change. It sends `coverEditStyle` to `setNotebookCover` in
`actions.svelte.ts`: text is trimmed with control characters turned into
spaces (as `normalize_cover_text` does in Rust), and a title equal to the
notebook's name is saved as none, so a rename still shows. An open notebook changes through its
tab and is saved from there (`changeCover` in `cover.ts`, which also puts the
old cover back if the save fails); a closed one goes through `set_note_cover`.
A notebook another window has open is refused by `set_note_cover` on the
desktop, when `WindowRegistry::owner_of` names a different window that still
exists: that window's next save would drop the cover. The dialog gets `false`
and the command shows "Close this notebook's other windows first, then change
its cover." The check is not in the web build. A picked picture is decoded first (a file the webview
cannot open, and SVG, are refused), then cropped in `CropDialog` locked to 3:4
(`aspect: COVER_W / COVER_H`): every handle keeps the ratio, and the crop starts
as the largest centred 3:4 area. So the crop is the cover, and `coverGeometry`
takes the centred 3:4 part of it, which is the whole crop up to rounding. The result is
encoded as JPEG, and `fitCoverPicture` steps its size and quality down until it
is within `MAX_COVER_BYTES`. A failure leaves the note as it was: the reason is
the one the command or the save reports, and a picture the frontend could not
prepare gets its own toast.

The frontend's palette is `library/cover.ts` (`COVER_COLORS`: red, peach,
yellow, green, teal, blue, mauve, pink). A key outside it is kept in the file
and in the dialog's edit (`CoverEdit.color` holds the stored key), and drawn as
no colour (`coverColor`, used for the swatches and drawing). The icons are
`library/coverIcons.ts` (`COVER_ICONS`: 88 Tabler icons, school subjects first;
`coverIcon` looks a key up, null for an unknown one). A card draws its cover
with `hasCover` (any picture or text, or a known colour or icon). A small tile
(a list row, the jot picker) uses `hasCoverLook` (a picture, a known colour or
a known icon, since it has no room for text), else it keeps its first-page
preview. An unknown icon key alone is drawn nowhere, though Save keeps it. `coverGeometry` works out the 3:4 area
a picked picture is cut to, at most `COVER_W` x `COVER_H` and never scaled up;
`MAX_COVER_BYTES` there mirrors the Rust cap. A shared copy (`shareCopy`)
keeps the cover, picture included, whatever the privacy options.

## File problems

`get_notebooks` returns the folder tree **and** `problems`: files that could
not be indexed, classified by `common::io::index::FileProblem` (newer version,
unknown version, damaged, not a note, unreadable). They are listed on the
dashboard's Problems page (sidebar badge + home banner) with "Show in folder"
(opener plugin) and "Move to trash" (`trash_note_file`, which only accepts
`.rnpf` files inside the notebooks folder and uses the system trash).

## Version history

Before a save replaces a note, `keep_version` (`commands/versions.rs`)
copies the file as it was to `<app data>/versions/<note id>/<saved at ms>.rnpf`
(`common::io::versions`): at most one per 10 minutes, both since the last
version was taken and between the saves they hold. They are thinned to all
from the last hour, one per hour for a day, one per day for
`version_history_days` days (default 30; 0 keeps them with no age limit),
within a size budget per note (copies carry their attachments). The
`version_history` setting turns it off, except for the forced copy a
restore keeps; `prune_all` runs at
startup, so versions of deleted notes age out too. "Version history…" (notebook
menu, notebook settings; `VersionHistory.svelte`) lists them with previews:
"Open copy" puts one into the library as a new note, "Restore" closes the
note's tab, keeps the current file as a version, writes the old one over it
with today's title, folder, tags and cover, and reopens it. The old file may
not hold today's cover picture, so restore reads it first (capped, as
`Rnpf::cover_bytes`) and writes it in with `update_meta_with_assets`; a
picture that cannot be read is left out (the colour stays) rather than
failing the restore. "Open copy" keeps the version's own folder, tags and
cover (`Meta::copy_as`).

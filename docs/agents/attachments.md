# Attachments

Asset sessions, `rnasset:` URLs, room attachment transfer and the web target.

## Attachments (`app/src-tauri/src/assets.rs`, `lib/editor/assets.ts`)

Images and PDF page renders never travel to the frontend as data and are
never all in memory. Each open tab has an **asset session** (`Tab.assets`,
from `OpenData.assets` or a fresh UUID for a new note). The webviews load an
attachment from `rnasset://localhost/<session>/<id>` (`http://rnasset.localhost/`
on Windows/Android; `sessionAssets()` builds it), which `AssetStore` answers
from the note's file, or from a cache file in `<app cache>/assets/<session>/`
for new attachments (`addAsset` sends one once, as a data URL) and for ones a
save dropped. Saves send no attachment data: `AssetStore::save` writes them
from the cache and copies the rest from the old file as raw zip entries
(`AssetSources`). An attachment used but found nowhere fails the save
(`MissingAsset`) instead of vanishing.

Pages copied between notes take their attachments along: the page
clipboard (`state/pageClipboard.svelte.ts`) copies them into a session of
its own, and pasting copies them into the target's (`copy_assets`).

The notebook's cover picture (`Meta.cover.image`) is the one attachment
referred to from meta rather than from a page. Every set of "the attachments a
note uses" must count it: `NoteData::used_assets` (full saves, `write_copy`,
the collab host's listing), the partial save's `used_assets` in `io/partial.rs`
and the web's `usedAssetIds` (`platform/web.ts`). `Page::used_assets` and `PageRef.assets` stay
page-only. A new place that works out the used set must count it too, or the
next save drops the picture.

Unused attachments leave the file at save time, never on delete, and the
session keeps a cache copy, so undo can restore a block whose asset was
"removed". Closing a tab deletes its cache; the cache is also emptied at
startup. Responses carry `Access-Control-Allow-Origin: *` and images load with
`crossOrigin = "anonymous"`, or canvases drawing them could not be exported.
SVG export embeds attachments as data URLs (`assetDataUrl`). The decoded
image cache (`render/images.ts`) keeps the 48 most recently used.

A live room shares its attachments on desktop, over `rednotes/asset/1`
(`collab/src/room.rs`, `app/src-tauri/src/collab_assets.rs`). The room's CRDT
holds only a manifest (`assets`: id -> `AssetInfo`, with mime, size, BLAKE3
hash and origin; the bytes never enter it). The host lists the attachments its
note uses when it opens the room (`collab_host_room`, given the tab's session);
a sender lists new ones in the same update as its change (`collab_send_change`,
read and hashed before the session lock). A node serves an attachment only to
an admitted peer the policy lets read, only for an id `is_valid_asset_id`
accepts, at most 4 at once, and only up to 64 MiB (`MAX_ASSET_BYTES`). A joined
window fetches the attachments the room lists that it lacks: 3 at once,
the host first and then the entry's origin only when the room admits it
(`RoomShared::may_read`; the manifest is written by any editor), 5 tries with
waits of 2, 4, 8 and 16 s, and at most 256 attachments and 512 MiB stored or
in flight per room at once (a given-up one frees its place; the caps' first
refusal is reported once per session to the session's window). When the host holds the id and its reply
does not match the manifest, the fetch ends there and the origin is not asked.
A body may take 30 s plus its size at 256 KiB/s, at most 5 min
(`transfer_timeout`). A reply is kept only when its mime and size are the
manifest's and its bytes hash to the manifest's hash. `AssetStore::put` stores it in the window's session, which
never replaces an id it already holds, and the owning window gets
`collab-asset-ready { assetId }`. Until then a save that uses the attachment
fails with `MissingAsset`. The webview then adds the arrival to the URL:
`sessionAssets` appends `?r=<revision>` (`editor/assetRevisions.svelte.ts`) to
`rnasset:` URLs, and the editor, thumbnails and scroll pages repaint on it, since
a failed load of the old URL would otherwise stick.

On the web target (`platform/webAssets.ts`) attachments are `blob:` URLs, and
only raster types are served as themselves. An SVG is kept only as the bytes
`platform/webSvg.ts` cleans (script, handlers, external links and CSS
`url()` removed); one it refuses is stored as `application/octet-stream`.
Files dropped on the page (`platform/web.ts` `handleDrop`, classified by
`platform/webDrop.ts`) open `.rnpf` notes as desktop does, and images and
PDFs reach the editor through `droppedFiles` in the same shape as desktop.
Other files are refused with a message: the web has no importers.

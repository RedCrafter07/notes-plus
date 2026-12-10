# Plugins

Packages, the plugin API, importers, the trust model and consent.

## Plugins

`<data>/plugins/<id>/manifest.json` (`id` = folder name, `name`,
`version`, `apiVersion`, optional `description`, `author`, `main` =
`main.js`, optional `fileHandlers: [{ label, extensions }]`) plus an ES module
whose default export (or `activate`) gets the `PluginApi` (`lib/plugins/plugins.ts`:
commands, sidebar/toolbar items, importers, `note` snapshot/transact facade,
scoped `storage` persisted at `<data>/plugins/<id>/data.json`) and may return
a cleanup. Rust (`src-tauri/src/plugins.rs`, tested) scans the folders, installs
`.rnpp` zip packages (via Settings → Plugins, drag-and-drop, the `.rnpp` file
association, or CLI / second-instance arguments, preserving `data.json` and
keeping consent required), adds enabled plugins'
`fileHandlers` to `open_notes_dialog` and CLI routing, and serves an enabled
plugin's files from `rnplugin://localhost/<id>/<path>`; every editor window
loads the enabled ones at start (`startPlugins` in `AppShell`) and follows
`plugins-changed`. Everything registered through the API (commands, sidebar and
toolbar items, all ids prefixed `plugin:<id>:`) is tracked and removed when the
plugin is turned off. `--safe-mode` loads none. A window waits
for its first plugin load (at most 3 s, `pluginsLoaded`) before `ready()`,
which emits the files of "Open with": a plugin's file type needs its
importer by then. An upgrade install moves the old folder aside and puts it
back if the new one cannot be moved in; staging, trash and backup folders
start with a dot and are not listed. A package is capped at 2,000 files,
64 MiB unpacked and a 64 KiB manifest (`Limits::PACKAGE`): the declared sizes
are checked before extraction and the bytes read are counted while it runs,
so a package that lies about its sizes is refused too, and nothing is left
behind. At startup `sweep_leftovers` finishes what a crash interrupted:
`.install-*` and `.trash-*` folders are deleted, and a `.backup-<id>-*` is
renamed back when `<id>` is missing (otherwise it is stale and deleted).

**Opening, uninstalling and data.** `.rnpp` is a registered file type
(`fileAssociations` in `tauri.conf.json`, MIME `application/x-rednotes-plus-plugin`;
Linux: `linux/rednotes-plus-mime.xml`). Double-click, drag, "Open with" and a
second instance's arguments all reach `install_plugin_archives`
(`util/handle_drag_drop.rs`), which installs the package disabled. Each install
from such a file emits `PluginInstalled { id, name, version, upgraded,
previous_version, enabled, error }` to one editor window (`announce_target`: the
focused one, else `main`, else another editor window). `is_editor_label` is an
allowlist (`main` or a `win-<n>` window), so the audience and consent windows
never receive it. With no editor window open, a native message dialog says so
instead. `install_plugin_dialog`
and `install_plugin_file` return `InstallOutcome { info, upgraded, previous_version }`. An
upgrade is judged by the fingerprint consent was given for, so changed code is
off again. `uninstall_plugin(id)` is for editor windows only and works in safe
mode: it removes the plugin's consent first, then renames the folder to a
dot-prefixed `.trash-<id>-<uuid>` (the name is made inside `uninstall_in`, after
the id check) and deletes it, so a failed rename leaves the whole plugin in
place, off. A successful uninstall emits `plugins-changed`, with or without
consent. `plugin_details(id)` gives
`storage_bytes` (`data.json`) and `files_bytes` (the rest of the folder; links
are neither followed nor counted, and the walk stops at 10,000 entries).
`clear_plugin_data(id)` is for editor windows only and deletes just `data.json`.
Both check the id like the installer does and refuse a folder that is a link,
including a Windows junction (`is_link` checks the reparse-point attribute as
well as symlinks); the size walk never enters one.

**Settings → Plugins** (`settings/PluginsSettings.svelte`) is one card per
plugin: an "Enabled" switch (turning it on still asks in the consent window), a
status chip (On, Off, or Error with the message), Details (saved-data and file
sizes, the id, the file types it opens, and what the running copy adds in this
window: `pluginRegistrations` in `plugins.ts`, filtered by the id prefix with
`plugins/registrations.ts`), Clear data… and Uninstall…, both of which ask
first in an `Overlay`. The page reads `InstallOutcome` for its own install
button. The `pluginInstalled` event reaches `AppShell`, which toasts it with
`plugins/installNotice.ts` and an "Open settings" action (`openSettingsSection`
in `commands/builtin.ts`). Only the editor window the event went to toasts it,
and `installNotice` words an upgrade as `Replaced "X" 1.2 (was 1.1).`, keyed on
`upgraded`. The loaded
plugins are a `SvelteMap`, so the page updates when one starts. A changed plugin
shows Off, not a separate "needs review" state: the backend sends no field
that tells it apart from a new one.

**Importers** (`registerImporter`, `lib/plugins/importers.svelte.ts`)
open other apps' files as notebooks. An importer returns an
`ImportedNote` (`plugins/importTypes.ts`: pages in content units, blocks
without ids, attachments as Blobs, shapes as `Shape`s), never `NoteData`,
so format changes stay inside the app. Text blocks may also carry
`font_family`, `align` and `runs`; the builder drops runs that do not join to
the text and any font name the app cannot draw. `editor/import/importNote.svelte.ts`
stores each Blob once in a fresh asset session (PDF pages rendered as
JPEG backgrounds), builds the pages (`importedNote.ts`, tested) and opens
the note unfiled, like an embedded export. Rust passes dropped files that
are not notes, images or PDFs on as `application/octet-stream`
(`dropped_mime`), and `drop.ts` hands them to the importer for their
extension. "Import…" (sidebar, Quick Open) shows only while an importer
is registered.

**Tape in the `note` facade.** A note's blocks include `type: "Tape"` since
format v11 (`card_id`, `x`, `y`, `width`, `height`, optional `rotation`,
`color`). Tape is drawn above the layers of its page and is a flashcard, so a
plugin that switches on block `type` must handle it.

Plugins built in this repo live in `plugins/<id>/` (TypeScript, `bun run
build` bundles `dist/main.js` + `manifest.json`, `bun test` runs their
tests, in CI too); copy `dist/` into the plugins folder as `<id>/` to
install. `release.yml` attaches each as `RedNotes-Plus_<version>_<id>.rnpp`.
`plugins/goodnotes/` imports `.goodnotes` notebooks.

**Trust model (decided Dec 2026): full access, explicit consent.** An
enabled plugin runs in the webview with everything the app can do. So:
nothing is enabled by default, and a plugin can never enable itself or
another plugin. Only `enable_plugin` enables, and only after the user
says yes in the `plugin-consent` window (`routes/plugin-consent`), which
Rust opens. That window never loads plugins (the root layout skips the
app shell for it, as for `audience`), and `answer_plugin_consent` /
`plugin_consent_request` ignore every other window label, which webview
code cannot fake. The editor windows may not create, script or navigate
windows (`core:default` has no such permission; never add one); closing
the consent window counts as no. An in-app overlay would not do: a
plugin could click it. Consent lives in `<data>/plugin-consent.json`,
written only by Rust; the webview has no store or fs permission, so
nothing in it can write that file (never add `store:` or `fs:`
permissions to the `default` capability). Consent records a hash of the
manifest and main file, so changed code is off until confirmed again
(`PluginInfo.fingerprint`; a window reloads a plugin whose hash changed).
Disabling needs no confirmation. Every read-modify-write of the consent file
runs under `CONSENT_LOCK` and writes through a temporary file renamed over the
old one (`common::io::atomic::atomic_replace`), so two commands cannot drop
each other's change and a crash cannot leave half a file.

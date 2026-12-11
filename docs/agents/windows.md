# Windows and presenter

Several editor windows, linked notes and the presenter.

## Windows and linked notes

Any number of editor windows (`main`, then `win-<n>`; `src-tauri/src/windows.rs`,
`WindowRegistry`). A file is registered to the window that has it open;
opening it elsewhere focuses that window (`focus_owner`, which skips the
asking window). Following a link to a page of a file open elsewhere is
`focus_file_window(path, page_id)`, which also sends `GoToPage { path, page_id }`
to that owner only (`emit_to`), with the path the owner registered: lookups match
canonical paths, but a tab compares its path exactly. Its `AppShell` listener
switches to the tab and
page (`goToPage` in `util/notes.svelte.ts`). The owner registers a file only
after it has opened it, and its listeners are attached before `ready()`, so the
event never reaches a window still starting. If the owner has no tab for that
path, the event is dropped and the window is only focused. A tab dragged off the bar or "Move to new window" saves and
reopens it there; the move is refused if the save fails. Window-level calls
(`quit`, `ready`, dialogs) name their window, and `emit_dialog` goes to the
focused one.

**Listen per window.** Tauri's global `listen()` also hears events sent to
other windows. Frontend listeners go through `events.*` / `channel.listen`
in `#lib/platform/index.ts`, which `platform/tauri.ts` scopes with
`getCurrentWebviewWindow().listen`; a global one made every window react to
another's "already open" check.

"Duplicate in new window" opens a **linked** window on the same note
(`state/linkedNotes.svelte.ts`): the owner saves and holds the file; mirrors
(`Tab.linkedOwner`) have their own page, view and undo, and share the
owner's asset session. Edits travel as block diffs (`layerDiff.ts`, tested),
mirror → owner → other mirrors, so two windows drawing at once keep both
strokes. A mirror's Ctrl+S asks the owner to save; Save As and "Save to
library" are blocked while linked. When the owner closes, Rust promotes a
mirror (`promoted`). Study progress (`state.cards`) follows the owner: it sends the
cards to its mirrors after each grade (`cards` message, `state/linkedCards.ts`),
so a promoted mirror saves the last grades, not the copy it opened with. Only
the owner grades. The presenter belongs to the window that started it
(`present.rs`, `PRESENTER`). `minWidth` is 480 so windows can sit side by
side.

## Presenter mode

F5 or the tab-bar button opens an `audience` window (`routes/present`) full
screen on a second display, or as a normal window to share in a video call.
OS *mirroring* cannot show different content on desktop, hence a separate
window on an *extended* display. The audience window renders only the page:
the root layout skips the app shell when the window label is `audience`. The
editor streams messages (`lib/present/protocol.ts`, coalesced per frame):
the page per committed edit (with the asset session, so images load by URL),
view, live in-progress ink, laser. The page goes whole after a start or a
resend; after that it is a `patch` (`lib/present/delta.ts`), which names the
page's blocks by id and carries only the blocks the audience has not seen.
The patch is made at flush time, against the last page sent. Pages and
patches carry a `seq`: the audience ignores a patch older than its last page,
and asks for a resend (`READY_EVENT`, once until the next page) when a patch
does not apply. The audience draws the page once into a cached canvas
(background, paper and committed layers) and draws ink and laser over it each
frame. It redraws the cache on a page or patch, state, size or scale change,
a loaded image, font or formula, or a view move in Follow; a view move in Fit repaints
nothing. The editor copies laser points incrementally (`laserManager.plainStrokes`).
The `tapes` message carries the revealed tape card ids. The audience draws
the tape into the same cached canvas, and a change of the set redraws it;
both wait while the presenter is frozen, like the page.
The cached canvas must stay CPU-backed (`willReadFrequently`): filling a dense
page on a GPU canvas lost the context on Intel graphics, which restarts
WebView2's GPU process and flashes every window.
Fit/Follow, Freeze and Blank live in `PresenterBar`. The laser tool is never
saved. On Wayland the compositor decides where the window opens.
Later: iPad/Android external displays need a native plugin (UIScene external
display role / Android `Presentation`).

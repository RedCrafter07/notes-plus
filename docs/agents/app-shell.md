# App shell

Commands, quick open, shortcuts, slots, the toolbar, settings, notifications, jot notes and known UI issues.

## Commands, quick open and shortcuts

Every keyboard shortcut and Quick Open command is a `CommandDef` in one
registry (`lib/commands/registry.svelte.ts`; the built-in ones in
`builtin.ts`, shortcut parsing in `shortcuts.ts`, tested). `AppShell` has the
only keydown listener and dispatches through it with the scope (editor or
dashboard) and whether a modal is up (overlay, palette, crop dialog,
notification centre). A command fires over a modal only with `allowInModal`
and in a text field only with `allowInInput`; `enabled` guards both firing
and listing. Shortcuts that must keep working over overlays (save, undo/redo
for the page overview, F5, which otherwise reloads the webview, and the
tab and window shortcuts) carry `allowInModal`. `register` returns a
disposer.

Buttons in the host chrome come from **slots** the same way
(`lib/slots/slots.svelte.ts`, built-ins in `slots/builtin.ts`, registered
in `AppShell`): `sidebarItems` is the whole dashboard sidebar except
Collapse (`bottom` items sit at the foot, `badge`, `visible` and `active` are
getters, and `label` and `title` may be `Live<string>` getters; `active` marks the current page, see `style.md`, Sidebar row), and `toolbarItems` are the action buttons after the tools in the
editor's main bar (paste, ruler, finger drawing, study mode). Items sort by `order`
(built-ins in steps of 10, default 1000, `slots/order.ts`, tested); an id
registered again replaces the earlier item. New buttons of that kind go
into a slot, not into the markup.

`lib/palette/`: `QuickOpen.svelte` (mounted in `AppShell`) lists the current
note's pages and sections, open tabs, all notebooks (`FileSystemNavigator.
allFiles`) and the registry's commands for the scope, ranked by `fuzzy.ts`
(tested). Tab switching goes through `switchTab` / `cycleTab` in
`util/notes.svelte.ts`; `tabManager.recentlyClosed` keeps the files of the
last ten closed tabs.

## Replace the radial toolbar with a conventional bar (done)

The radial menu (`lib/editor/Toolbar.svelte` + `PenToolbar.svelte`) is pinned to
`right-0 top-1/2`, which is exactly where a right-handed user's palm rests. It
also has nowhere to put a thickness slider, which is why stroke width and eraser
size currently have **no UI at all**.

The swap is low-risk: both files are self-contained, `<Toolbar />` is mounted in
exactly one place, `toRadian` is used nowhere else, and the toolbar renders
_outside_ the `use:canvasController` element, so there is no pointer-event
plumbing to redo. `ColorEditPopup` is a full-screen overlay and is unaffected.

Carry over when rewriting: tool selection, the swatch list from
`settingsStore.store.colors`, the add-colour button, and `ColorEditPopup`.
Replace the `ondblclick`-to-edit interaction (bad with a stylus) with long-press
or an explicit edit affordance. Add while in there: **thickness, eraser size,
and undo/redo buttons**.

Done: `Toolbar.svelte` + `ViewControls.svelte` (zoom, pages). The toolbar is a
main bar that never changes with the tool (so the tools do not jump) and a
tool options bar beside it (colours, sizes, modes). The toolbar docks
to any edge (`toolbar_dock` setting, drag the grip); it snaps rather than
floating freely on purpose. The tab bar doubles as the window title bar
(`decorations: false`, `data-tauri-drag-region`, `WindowControls.svelte`),
with a `system_title_bar` setting to bring back the OS bar. On Windows the
drag regions are also `app-region: drag` (app.css; wry enables WebView2's
non-client regions), so Windows drags the window for mouse, pen and touch;
Tauri's script-driven `start_dragging` only works with a mouse there. On
Linux, `penWindowDrag.ts` moves the window for pen and touch.
Which bar actions are buttons and which sit in More actions (⋯) is decided
by `planBar` (`components/tabBarLayout.ts`) from the bar's measured width; the
rule and its thresholds are in style.md (Tab bar). Each of those actions also
has a command (Quick Open), so the menu is not the only route.
Do not maintain both shapes. If a radial menu returns later, it belongs as a
long-press context menu at the pen tip, not as a second primary toolbar.

## Settings page

Settings are one scrolling page (`routes/(dashboard)/settings/+page.svelte`),
not a route per category. `SETTINGS_CATEGORIES`
(`library/settingsCategories.ts`) lists the sections in order; each `id` is
the section's anchor (`/settings#pen`), which the sidebar and QuickOpen jump
to (`SETTINGS_JUMP_EVENT` when the hash is already set). The larger sections
are components in `lib/components/settings/`. A search box filters the
settings and dims sections without a match (`library/settingsSearch.ts`,
tested), and the sidebar follows the scroll (`pickActiveCategory`).

## Colour themes

Settings > Appearance (`components/settings/AppearanceSettings.svelte`, the
editor `ThemeEditor.svelte`) chooses the colours of the whole app. The settings
hold `theme` (a built-in id, or the id of a custom theme) and `custom_themes`
(`CustomTheme`: id, name, `scheme` dark or light, and token colours). Rust
(`structs/theme.rs`) keeps them well formed on load and on save: at most 20
themes, names at most 40 characters, ids of letters, digits, `-` and `_`, and
only the 28 tokens of `mocha.css` with `#rrggbb` values. A custom theme may not
take a built-in id (`BUILTIN_THEME_IDS`), so such a theme is dropped. A theme
that fails is dropped alone, and a `theme` that names no theme is Mocha. A test
checks the token list against `mocha.css`, and a test checks `BUILTIN_THEME_IDS`
against the table in `builtinThemes.ts`.

Built-in themes: Mocha (`mocha.css`) and eleven palettes (one a true-black OLED theme) in
`lib/theme/builtinThemes.ts` (Macchiato, Frappé, Nord, Dracula, Gruvbox Dark and
Tokyo Night are dark; Latte, Gruvbox Light, Solarized Light and Rosé Pine Dawn
are light). They are read-only. The Appearance list shows them first, grouped
Dark and Light, then "Your themes". The editor of a built-in theme shows its
colours without controls and offers "Duplicate to edit", which makes a custom
copy with its colours and scheme. Where a palette fails the contrast checks,
its colour is nudged and the comment on that line says so; `builtinThemes.test.ts`
checks every built-in has all tokens, valid hex, no `contrastWarnings`, and
content-1 and content-2 at 4.5:1 on all three surfaces.

`lib/theme/theme.ts` is pure: the token table and its groups, the Mocha table,
`BUILT_IN_THEMES` (Mocha and the built-ins in the shape of a custom theme),
`lookFor` (which looks at the built-ins first), `takenThemeIds` (the ids a new
theme must avoid), `themeStyle` (the variable overrides), `contrastWarnings`
(text on its background below 4.5:1), and the theme file (`.json`, with a format
marker, imported and exported through the platform's `pickFiles` and
`commands.exportFile`).
`appearance.svelte.ts` puts the look on `documentElement` in every app window:
`AppShell` follows it once the settings have loaded (`settleAppearance`), sets
`color-scheme`, and keeps the look in localStorage (`rednotes-plus.look`), which
the inline script in `app.html` applies before the first paint. The editor sets
the store at once, so a colour shows while it is picked, and writes the settings
after a 400 ms pause. The presenter's audience window (`/present`) runs no app
shell and keeps the Mocha colours of `mocha.css`.

## Languages

Interface text comes from a small catalogue in `lib/i18n/`. `en.ts` is the
source: it spreads one file per area from `en/` (`sidebar`, `shell`, `editor`,
`pages`, `settings`, `library`, `exporting`, `common`, `misc`), its keys make
`MessageKey`, and `de.ts` spreads `de/` and is typed as a full record, so a key
without a German line fails the type check. Keys are flat and start with the
area (`sidebar.search`, `pages.settings.margin-label`); `{name}` is filled from
`params`, and a plural is `{ one, other }` picked by `params.n` with the
locale's `Intl.PluralRules`. `translate.ts` is plain TS (no runes, tested): a
key the locale lacks falls back to English, then to the key itself.

`t(key, params)` (`index.svelte.ts`) reads the `language` setting (`system`,
`en` or `de`; system follows `navigator.language`), so a template or
`$derived` that calls it updates when the language changes. It must run at
render or action time, never at import: tables of UI text (tools, sort
orders, cover colours) are getters or functions, and registry labels are
`Live<string>` (`label: () => t("…")`), read with `live()`. Undo labels call
`t()` where the action starts. The settings search matches English and the
current language (`searchTerms.ts`). Native language names (English, Deutsch)
are never translated. German uses "du", and the terms follow the existing
catalogue (Notizbuch, Seite, Ebene, Deckblatt, Abdeckband for tape).

Left in English on purpose: values the code stores or compares (layer ids,
the "Attachments" layer name), link label parts stored in notes, paper names,
the guest name sent to peers, developer errors, plugin-supplied text (importer
warnings) and the 99 math symbol names. Default names such as "Seite 1" are
written in the language of the moment they are created. Dates still use the
OS locale.

A new string goes into the `en/` and `de/` file of its area in the same
change. A new language needs its code in the Rust `Language` enum, a
`Locale`, a catalogue per area and an option in the Language row.

## Notifications

Toasts (`popupManager.add`) are also kept in a history of the last 50
(`state/popupHistory.ts`, tested), shown in the notification centre
(`NotificationCenter.svelte`, bell in the tab bar or in More actions). Destructive and warning
toasts default to `permanent`, the rest to `temporary`; a toast may carry
one `action` button and then stays longer. Hovering a toast pauses its
timer; dismissing it resumes the queue.

## Jot notes

Quick notes (`JotDown.svelte` for Ctrl+J, `jotStore.svelte.ts`,
`commands/jot_down.rs`) with a checkbox, a due date and a link to a page
(`JotPageRef`: path, note id, page id). The dashboard section is
`JotNotes.svelte` (the list, its keys, Delete with Undo in a toast), and each
row is `JotRow.svelte`. The list edits go through `jotList.ts` (pure, tested).
Enter adds a jot, Up and Down move between rows, Delete removes one. Typing
changes the text in the store and saving waits until focus leaves the list.
Every window hears `jot-notes-changed`. The page picker (`JotPagePicker.svelte`,
opened from a row's link button, which gets focus back on closing) shows
notebooks, then the pages of one as thumbnails; arrows move between the
thumbnails (`gridNav.ts`), and Escape goes back to the notebooks before it
closes the picker. A notebook that is not open is read with `peek_note`,
which leaves the recent list alone, and its asset session is closed on leaving.

## UI/UX issues

- **Dark paper:** low-contrast ink is drawn lighter on dark paper, and
  "Dark pages" shows light pages dark on screen only (`inkColor.ts`). Text
  and images are not adapted beyond the text colour; photos stay as they
  are.
- **Thumbnails** render through one queue (`render/thumbQueue.ts`): two at a
  time, when the browser is idle; a render not yet started is dropped once
  its thumbnail leaves the view, and one page with the same content is
  rendered once for the side panel, the overview and the rail. They are
  cached by page and content identity (`PageThumbnail.svelte`). An
  attachment that arrives late re-renders only the thumbnails of pages that
  draw it. An edited page still re-renders its thumbnail (debounced) as a
  whole. Renders draw on CPU canvases (`willReadFrequently`), since a GPU
  canvas once dropped every draw call. A thumbnail or stored preview is
  checked (`render/renderCheck.ts`, through `renderPageChecked`): a blank
  one (transparent, or paper with ink expected but none drawn) is drawn
  again, up to three times in all. If it stays blank, the thumbnail shows it
  but does not cache it, and the stored preview is not written (`null`).

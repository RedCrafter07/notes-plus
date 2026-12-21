# RedNotes Plus style guide

How the app looks, feels and reads, so every part follows one style. It is
for anyone who writes UI here, people and AI assistants alike (`AGENTS.md`
sends every UI change here). When a pattern below does not fit, copy the closest existing
component instead of inventing a new look, and add the new pattern here.

## Principles

- **Stylus and touch first.** The app is used with a pen in class. Every
  control must work with a pen, a finger and a mouse. Nothing may depend on
  hover, double-click or a right button alone.
- **Out of the way of the ink.** UI floats above the canvas in compact bars
  and panels. It never sits where a right-handed palm rests (right edge,
  middle height) unless the user docks it there.
- **Quiet until needed.** Neutral colours at rest; the primary colour marks
  what is selected or active, not decoration.
- **One way to do a thing.** Reuse the components in `lib/components/` and
  the class sets below rather than near-copies.

## Colours

Tailwind v4 semantic tokens from `app.css` (`@theme`), derived from
Catppuccin Mocha. Never hard-code a palette hex in a component.

| Token | Use |
| --- | --- |
| `base-1` | Panels, bars, popups, cards |
| `base-2` | Sections on a page, input fields, inset areas |
| `base-3` | The desk behind pages, wells (thumbnail backgrounds) |
| `content-1` / `-2` / `-3` | Text: main / secondary / hints and idle icons |
| `overlay` | Hover backgrounds (`hover:bg-overlay/30`) |
| `primary` | Selected, active, links, focus rings |
| `info` / `success` / `warning` / `destructive` | Status only, with their `-content` text colours |

Themes: Mocha and eleven built-in palettes (one true black) (dark and light; `lib/theme/builtinThemes.ts`)
are read-only, and the user can copy one and replace any token (Settings > Appearance,
`lib/theme/`). A theme sets the same CSS variables as `mocha.css`, on the document,
so a component's colour is always a token and never a hex, and it must read well on
a light base as well as the dark one. The fixed exceptions are the ones that
must not change with the theme: QR codes stay on `bg-white`, and the page paper
and its ink are not UI (`inkColor.ts`).

A colour is always picked with `ColorPicker` (`ColorSwatch` opens it in a popover; `ColorInput` is a hex field with one), never a native `<input type="color">`.

Tints: `bg-primary/15` for a selected or tagged item, `bg-destructive/10`
for a destructive hover. Borders are `border-content-1/10`; a stronger
`border-2 border-primary` marks focus or an open control.

## Type

- `font-display` (Funnel Display) for dialog and page titles only; body
  text is Funnel Sans (the default).
- Sizes: `text-sm` for most controls and lists, `text-xs` for meta lines
  and section labels, `text-xl font-semibold` for dashboard section headers,
  `text-2xl`/`text-3xl font-display` for overlay titles.
- Small all-caps section labels: `text-xs font-semibold uppercase tracking-wide text-content-3`.
- Numbers that change in place (zoom, timer, page numbers): `tabular-nums`.

## Shape and spacing

- Radius: `rounded-xl` for buttons, fields and sections; `rounded-lg` for
  small icon buttons and chips; `rounded-2xl` for floating bars, `rounded-xl` for their
  popovers; `rounded-full` for dots, badges and swatches.
- Touch targets: 44 px (`w-11 h-11`) in the editor toolbar and view
  controls; at least 36 px (`w-9 h-9`) elsewhere; 32 px (`h-8`) only for
  chips and inline controls inside a larger target.
- Gaps: `gap-1` inside bars, `gap-2`/`gap-3` between controls, `gap-4`
  between sections; sections pad `p-4`.

## Feedback

- Every pressable element scales on press: `active:scale-95` for wide
  buttons, `active:scale-90` for icon buttons and swatches.
- Add `transition-all` (or `transition-colors`) to anything that changes
  state.
- **Motion:** a transition that moves or resizes something (the sidebar's
  width, a label's clip) runs `duration-200` and carries
  `motion-reduce:transition-none`, so a user who asks for reduced motion
  gets the change at once. Colour and opacity changes need no such guard.
  Svelte transitions (`in:fly`, `transition:scale`) take their duration from
  `motionMs()` (`util/motion.ts`), which is 0 under reduced motion. Overlays that
  open and close often (Quick Open) animate in only: closing at once keeps a
  picked result from waiting on the fade. Entrances are 120 to 180 ms with
  `quintOut`, as the context menu's. A route change cross-fades the page area (180 ms, no movement): the old and the new page share one grid cell in `AppShell`, the new
  one fades in above the old, which stays opaque until it ends (`hold` in
  `util/motion.ts`); each page is `isolate`d, so its own z-indexes stay inside it. Dialogs scale in (`Overlay`).
- Disabled: `disabled:opacity-30` (toolbar) or `opacity-45 cursor-not-allowed`
  (forms, see `Switch.svelte`), and `pointer-events-none` where needed.
- Results of an action: a toast via `popupManager.add({ type, message })`.
  Errors from Rust arrive as dialogs (`show_error`). Never `alert()`.
- A toast may offer one follow-up as `action: { label, onClick }` ("Reveal
  in folder"), drawn as a small primary-tinted button
  (`h-8 px-2.5 rounded-lg bg-primary/15 text-primary text-xs font-semibold`).
  Every toast also lands in the notification centre (bell in the tab bar).

## Components and class sets

Use these as written (they appear in the files named).

**Icon button** (`NoteCard.svelte`, `JotRow.svelte`):
`w-9 h-9 grid place-items-center rounded-lg text-content-3 hover:text-content-1 hover:bg-overlay/30 active:scale-90 transition-all`.
In the editor the 44 px version (`ViewControls.svelte` `btn`):
`w-11 h-11 grid place-items-center rounded-xl text-content-2 hover:bg-overlay/30 hover:text-content-1 active:scale-90 transition-all`.
On/active: `bg-primary text-base-1` (toolbar `btnOn`), or `bg-primary/15 text-primary` for a softer toggle.

**Text button**, secondary: `h-10 px-3 rounded-xl text-content-2 hover:bg-overlay/30 hover:text-content-1 active:scale-95 transition-all`.
Primary: `h-10 px-4 rounded-xl bg-primary text-base-1 font-semibold active:scale-95 transition-all`.
Destructive (secondary): swap the hover for `hover:text-destructive hover:bg-destructive/10`.
A toggle that stays on (Jot Down's "Link page"): the secondary button with
`text-sm font-semibold`, on = `bg-primary/15 text-primary`. No borders.

**Chip** (tags, a jot's due date or linked page; `TagInput.svelte`):
`flex items-center gap-1 h-8 pl-2.5 pr-1 rounded-lg bg-primary/15 text-primary text-sm font-semibold`,
with an inner `×` button `w-6 h-6 grid place-items-center rounded-md hover:bg-primary/20`.
Tap the chip's label to open what it names; the `×` removes it. A warning
state swaps `primary` for `warning` (an overdue date).

**Symbol palette** (`MathEditor.svelte`, inside the formula popover): tabs as
status-style chips (`h-8 px-2.5 rounded-lg text-sm font-semibold`, on =
`bg-primary/15 text-primary`, off = `text-content-2 hover:bg-overlay/30`), then
a grid `grid-cols-[repeat(auto-fill,2.75rem)] gap-1` of 44 px buttons
(`w-11 h-11 rounded-xl text-lg text-content-1 hover:bg-overlay/30 active:scale-90`).
Each button has `title` and `aria-label` with its name, and its pointer-down
is prevented, so the textarea keeps focus. The grid scrolls (`min-h-0 overflow-y-auto
touch-pan-y`) when the popover is short, so it never runs under the keyboard.
The popover is `position: fixed` in window pixels at `z-40`, for a block formula
and a text box's formula alike (`editor.md`, Formulas).

**Formula atom** (a formula in a text box, `math/mathAtom.ts`): the picture sits
on the text's baseline at the text's size, in the ink colour (`currentColor`),
with `rounded-sm cursor-pointer`. A selection that covers it shows
`bg-primary/15` (`data-[selected]`), because SVG takes no highlight. While it
typesets it shows its source in mono at half opacity; a failed one shows its
source in mono with a wavy `decoration-destructive` underline and MathJax's
message as its `title`. Its popover is the symbol palette popover above, under
the atom (`position: fixed`), with a preview row above the field and no
Display/Inline switch. The Formula button in the text options bar (after
alignment) is `btn` with `IconMathFunction`, is disabled while no box is open,
and says "Insert formula (Alt+=)" in its `title`.

**Status chip** (a plugin's On / Off / Error, `PluginsSettings.svelte`): not a
button, so no `×`: `h-8 px-2.5 flex items-center rounded-lg text-sm font-semibold`
with `bg-primary/15 text-primary` (on), `bg-overlay/30 text-content-2` (off) or
`bg-destructive/15 text-destructive` (error).

**Segmented control** (`components/SegmentedControl.svelte`, its geometry and keys
in `segmented.ts`): the way to choose one of a few options in a row. The chosen
segment sits on a sliding `bg-overlay/20` highlight, and the segments share the
width equally. The track is `p-1 rounded-xl bg-base-2` by default; pass `class`
for its width and colour (`w-fit bg-base-3`, `w-44 bg-base-1`). `kind="tabs"`
switches a view (`tablist`/`tab`, `aria-selected`); `kind="radio"` picks a
setting (`radiogroup`/`radio`, `aria-checked`). Arrow keys move the focus and
choose; Home and End jump to the ends. A segment takes an icon, a `title` and
`disabled`. `columns` lays a 2 × 2 grid out. Used in the right bar's Pages /
Layers / Links, the export page (What to export, Quick pick, Background,
Resolution, File format) and the PDF import (Where to put the pages, Insert
position). **Any row that chooses one of two to five options uses it.** A row
keeps its own look only when it wraps, its labels differ too much in length to
share equal widths, or it has more than five options. Still on the older
primary-filled chips: the settings rows (`PenSettings.svelte`, the Page switcher
bar and Keep versions in the settings page) and the Guests rows of
`collab/CollabDialog.svelte`; the PDF import's Page size row keeps the
`seg()` look because its labels differ in length. Segments do not scale on press:
the highlight is their feedback.

**Field**: `h-11 px-3 rounded-xl bg-base-2 border-2 border-transparent focus-within:border-primary`
(or `focus-within:ring-2 focus-within:ring-primary`). Labels above fields:
`text-sm font-semibold text-content-2`. Use `Input.svelte`, `TagInput.svelte`,
`DatePicker.svelte`, `Switch.svelte`, `Slider.svelte`, `ColorPicker.svelte`
before writing a new control.

**Floating bar or popover** (toolbar, view controls, ColorEditPopup):
`rounded-2xl bg-base-1/80 backdrop-blur-md shadow-lg border border-content-1/10 p-1.5`.
A popover from a bar: `rounded-xl bg-base-1/85 backdrop-blur-md shadow-lg border border-content-1/10 p-3`.
A slider popover that previews on the selection (the lasso Straighten popover) sits beside the selection rather than over it; while a slider is held, the rest of the popover fades (`opacity-30`, or a transparent panel) if it still covers the ink.

**Dashboard section**: `flex flex-col gap-4 p-4 rounded-xl bg-base-2`,
header `text-xl font-semibold` with a Tabler icon.

**Tab bar** (`Tabs.svelte`, also the title bar): `h-14 py-2`, so every
button in it, the window controls included, is 40 px tall; square icon
buttons are `aspect-square h-full rounded-xl border-2 border-content-1/10
bg-overlay/5`. Every icon in the bar is 20 px (`BAR_ICON`, the notification
bell's size), so their strokes match. The window controls are the exception:
their glyphs look heavy at that size, so minimise and close are 18 px,
restore 16 and maximise 15. Nothing floats alone in the bar: with no tabs
open, items move to the dashboard sidebar (the notification bell does).
A hairline (`border-t border-content-1/10` on the content area in `AppShell`) separates the bar from the page; the dashboard sidebar has the same on its right edge.
The tab strip fades the edge where tabs are hidden (`scrollFade`,
`scroll-fade-x`), and a tab is never wider than the strip. Actions that are
rare or do not fit live in **More actions** (⋯, a context menu below the
bar): Notebook settings and Collaborate always, and Present, the bell and
Export (the last to leave) when the strip would drop below 320 px (`planBar`,
tested). Buttons that show live state stay inline while it is on (Present
while presenting, Collaborate in a live session). When the bell is inside ⋯, ⋯ carries its
unread badge, with the same count and tone. The drag strip is 24 px below
640 px and 56 px above, so there is always a place to grab the window.

**Banner** (update available, external notebook): full-width strip,
`shrink-0 flex items-center gap-3 px-3 py-1.5 bg-info/15 border-b border-info/30 text-sm`,
an icon, one sentence, and its action as `h-8 px-3 rounded-lg font-semibold text-info hover:bg-info/20`.

**Overlay / dialog**: `Overlay.svelte` (title, close button, scrolling
body), opened through `overlayManager` (`setOpen` replaces, `push` stacks)
so Escape closes it. Inside, controls that must not scroll away are
`shrink-0`, or `sticky` at the top of the body. A form that can outgrow the
dialog keeps its buttons in view with a `sticky -bottom-4` footer
(`NotebookDialogs.svelte`). A confirm for something
that cannot be undone is one of these with the question as its title, a
secondary Cancel and a `bg-destructive text-destructive-content` button for
the action (`PluginsSettings.svelte`, like `UnsavedClose.svelte`).

**Expandable list** (`settings/LicencesOverlay.svelte`, a long list in an `Overlay`):
the search box is the Jot page picker's sticky header, with a `text-xs` count
under it. Each row is a `w-full min-h-11` button with `aria-expanded`, `data-cell`
(so Up and Down move between rows through `gridArrowKey`), a name over a
`text-xs` version, and the value at its right with a `ChevronDown` that turns
when open. Its detail sits below the button, not inside it, and is `select-text`:
a `<pre>` in `bg-base-1` for each text, at most `max-h-64`. Heavy data is loaded
when the overlay opens and kept in `$state.raw`.

**Card review** (`study/StudyReview.svelte`, an `Overlay` titled "Review cards"):
a `shrink-0` header with the scope chips (on: `bg-primary/15 text-primary`)
and a `tabular-nums` "3 of 12" counter. The card sits in a `bg-base-3` well
(`CardImage.svelte`), and tapping it shows the answer like "Show answer".
Buttons: "Show answer" primary, then "Again" secondary and "Got it" primary,
and "Go to page" secondary. A blocked button keeps its label and shows the
reason as its `title`. Keys: Space or Enter shows, 1 and 2 grade, Escape
closes. Grading goes through the same `markEdited` path as any note edit.

**Context menu**: `use:contextMenu` (right-click, or a long press with pen
or finger). It is the place for secondary and destructive actions; give a
visible button (⋯) as well where an item has several. A row may carry a count
chip (`MenuItem.badge`, as the bell's unread count does). Escape or a choice
gives focus back to the element that opened the menu.

**Link button** (`editor/LinkBadges.svelte`): one per link group, just outside
the group's top-left corner of ink, in the canvas element with `data-ui="true"`
so the canvas ignores presses on it. The 36 px hit area (`w-9 h-9 grid
place-items-center rounded-lg`) holds a 28 px chip (`w-7 h-7 rounded-lg bg-base-1/80
backdrop-blur-md border border-content-1/10 shadow`) with `IconLink` at 16 px
in `text-primary`. It keeps its size at any zoom; only its place follows the
page (`linkBadges.ts`). A tap or press follows the link. A long press or right
click opens the menu (`use:contextMenu`). While a pen or mouse draws, and for
1.2 s after, the button is faded and `inert` (`opacity-30 pointer-events-none`),
as the page rail is. It is hidden while the text or formula editor is open.
Hover or keyboard focus (`:focus-visible`) draws a faint dashed outline of the
group's bounds, which does not take input. Use this for a control that marks
something on the page and must not take a stroke.

**Tooltip**: `Tooltip.svelte` (mounted once in `AppShell.svelte`) intercepts
native `title` attributes on mouse/pen hover and keyboard `:focus-visible`
(ignored on touch), restoring `title` on leave. Styled as a floating pill
(`rounded-lg bg-base-1/95 backdrop-blur-md text-content-1 text-xs font-medium
px-2.5 py-1.5 shadow-lg border border-content-1/10`), splitting a trailing
keyboard shortcut like `"Save (Ctrl+S)"` into a `<kbd>` badge.

**Thumbnails**: `PageThumbnail.svelte` (pass `assets` for a note that is
not the open one); notebook previews in a `bg-base-3` well with
`aspect-[1/1.41]` or `aspect-[3/4]`.

**Notebook cover** (`components/NotebookCover.svelte`, in `NoteCard`, the
file browser's list row and the jot page picker): it fills a `relative` well
and is drawn only when `hasCover(...)` (`library/cover.ts`); otherwise the well
keeps the first-page preview or the icon. The picture is `object-cover`; a
colour alone fills the well with `bg-cover-<key>`; with both, the colour is a
spine `absolute inset-y-0 left-0 w-2` (`w-1` in a list row). With neither a
colour nor a picture the well is `bg-base-2`. On a card the plate
`absolute inset-x-3 top-12 rounded-lg bg-base-1/85 backdrop-blur-sm px-2 py-1.5
flex flex-col items-center text-center text-content-1`, below the corner
buttons, holds the icon (20 px), the title (`font-display text-sm font-semibold
line-clamp-3`) and the subtitle (`text-xs text-content-2 line-clamp-2`), the
same on every colour. Rows and pickers draw no text: the icon alone, centred
in a `w-9 h-9 rounded-full bg-base-1/85` disc. Cover colours are the eight
tokens `cover-red`, `-peach`, `-yellow`, `-green`, `-teal`, `-blue`, `-mauve`,
`-pink` (`mocha.css`), with `cover-content` (Crust) for text on them; use
them only for covers, through `COVER_BG` / `COVER_TEXT`.

**Cover colour row** (the Cover dialog, `NotebookDialogs.svelte`): nine
swatches, "No colour" first (`IconCircleOff`), then the palette. Each is the
`FillPicker` swatch (`w-10 h-10 rounded-xl`, `active:scale-90`, a
`focus-visible` ring) around a `rounded-full` dot (`w-6 h-6`, and `w-7 h-7` with
`ring-2 ring-primary` when chosen). Each has `title` and `aria-label` with its
name, and `aria-pressed`. Nine options, so not a segmented control. The preview
is `NotebookCover` in a `w-36` 3:4 well, beside the controls from `sm` up and
above them below.

**Cover icon grid** (the Cover dialog): "None" first (`IconCircleOff`), then
the icons of `library/coverIcons.ts`, in `grid-cols-[repeat(auto-fill,2.75rem)]
gap-1 max-h-48 overflow-y-auto touch-pan-y`. Each button is `w-11 h-11
rounded-xl` with `data-cell` (the grid has `gridArrowKey`), `title` and
`aria-label` with its name, and `aria-pressed`; the chosen one is `bg-primary/15
text-primary`. A stored icon this build lacks shows no button as chosen.

**Theme card** (`settings/AppearanceSettings.svelte`, in a `role="radiogroup"`
grid `grid-cols-[repeat(auto-fill,minmax(11rem,1fr))]`): a `role="radio"` button
with `rounded-xl border-2 p-2`, chosen = `border-primary bg-primary/15`, other =
`border-content-1/10 bg-base-1`. Its strip of six colours is a `h-8 rounded-lg`
row of spans whose `background` comes from the theme's data; that is the one
place a colour is set inline, because the colour is user data, not a token.

**Colour row** (`settings/ThemeEditor.svelte`): the colours of one theme, grouped
under `text-xs uppercase` labels in a `bg-base-2` well. Each row is a `min-h-11`
button with a 24 px swatch, the token's name and its hex (`text-xs tabular-nums`),
`aria-expanded`, and `active:scale-95`; a colour that differs from the built-in
one shows a reset (`IconArrowBackUp`, `w-9 h-9`, with `title` and `aria-label`).
The open row shows `ColorPicker` under it. A contrast warning is a `bg-warning/15`
box with `IconAlertTriangle`, one line per failing pair.

**Folder list** (`settings/NotebooksFolderList.svelte`, the notebooks folder): a `role="radiogroup"`
column of rows, each a `rounded-xl border-2` box (chosen = `border-primary bg-primary/15`, other =
`border-content-1/10 bg-base-1`, missing = `opacity-60`). The `role="radio"` button fills the row's
left part: a 20 px ring with a `bg-primary` dot when chosen, the name (`font-semibold truncate`), a
`text-xs text-content-3 truncate` full path beneath, and the count (`text-xs tabular-nums`). Icon
buttons (`w-9 h-9`, Open folder and Remove from list) sit beside it, not inside, so the radio holds
no controls; Remove is not shown for the default or the chosen folder, and its `title` says the files
stay. A missing folder shows `IconAlertTriangle` with "Not found" and cannot be chosen (`aria-disabled`).
Up and Down move the focus; Enter or Space chooses. The arrow keys do not choose, because choosing
starts a change of folder that asks what to do with the notebooks.

**Link row** (the Links panel, `components/LinksPanel.svelte`): a row in a
`bg-base-2` section, `rounded-xl border-2 border-transparent hover:bg-overlay/20`,
with a 56 px thumbnail well (`bg-base-3`, `aspect-[1/1.41]`) and a title over a
`text-xs text-content-3` line. A link whose target is gone reads in `text-warning`
with `IconLinkOff`. Its ⋯ button is the visible form of the row's context menu.

**Sidebar row** (the dashboard sidebar, `(dashboard)/+layout.svelte`, built from
`sidebarItems`): `flex flex-row items-center px-3 py-2 rounded-xl whitespace-nowrap text-content-2 hover:text-content-1 hover:bg-overlay/30 active:scale-95 transition-all`.
The row for the current page is `bg-primary/15 text-primary` with
`aria-current="page"`, as the editor's current tab is (`EditorBar.svelte`). Only
an item with an `active` getter can be current; actions such as Search never
are. A destructive row (Problems) is `text-destructive hover:bg-destructive/10`
until it is the current page. The padding is on every row, so the icons keep
their place when the sidebar collapses. Rows are 4 px apart (`gap-1`). The icon is `shrink-0` and the row's `gap-2` becomes `gap-0` while collapsed, so the icon neither shrinks nor sits off-centre. Its label stays in the DOM, and
collapsing clips it (`max-w-0 opacity-0`), with `aria-label` on the button.

## Interaction rules

- **Pen and touch:** long press (about 350–500 ms) stands in for
  right-click. On Windows a pen's press-and-hold also fires `contextmenu`;
  treat that as the long press, not as a mouse right-click
  (`holdReorder.svelte.ts` shows how).
- **Reordering** in place: hold, then drag (pen, finger) or drag (mouse);
  a hold released without moving opens the item's edit or menu. Use
  `HoldReorder`. Rows that a pen drags must be `touch-none`, with scrolling
  done in code.
- **No double-click** as the only way to do anything.
- **UI over the canvas** carries `data-ui="true"` when it is inside the
  `use:canvasController` element.
- Every button gets an outline ring from `app.css` while the user is tabbing
  (`:root[data-tabbing]`, set by Tab and cleared by any pointer press, in
  `AppShell`), so a plain button needs no focus classes of its own.
- **Keyboard:** every overlay closes on Escape; shortcuts are listed in
  their buttons' `title` ("Save (Ctrl+S)"). Every interactive element shows a
  keyboard focus ring: `focus:outline-none focus-visible:ring-2 focus-visible:ring-primary`
  (`focus-visible`, so a tap or a click shows none). A list of rows moves
  with Up and Down, and a grid of thumbnails or days with the arrow keys
  (`lib/util/gridNav.ts`). Escape backs out one level inside a picker that
  has levels (a notebook's pages, then the notebooks) before it closes.
- **Destructive actions** go through a confirm dialog or are undoable;
  prefer undoable. A removed row is put back from its toast's "Undo".

## Icons

`@tabler/icons-svelte` only. Sizes: 20–24 in the editor bars, 18 for
buttons in lists, 14–16 inside chips and small text. Idle icons are
`text-content-3`; an icon beside text inherits its colour.

## Words

- Sentence case for labels and titles ("Save to library…", not "Save To
  Library").
- An ellipsis (…) when the action opens a dialog before doing anything.
- Plain, short and specific: say what happened and what to do
  ("The notebook could not be saved, so it stays in this window.").
  No "Oops", no exclamation marks except the "saved" toast.
- A little dry wit is fine in empty states and placeholders ("All quiet.",
  "Very important"). Buttons, errors, warnings and anything about data,
  privacy or plugins stay plain. Helper text says what a thing does, with
  no sales pitch.
- British/American: follow the surrounding file; UI text so far says
  "colour".
- `title` and `aria-label` on every icon-only button.

## CSS

- Tailwind classes in the markup. No `<style>` blocks in components (see
  the comment in `app.css`); shared CSS goes in `app.css` under `@theme`
  or `@layer components`.
- Repeated class sets: a `const` in the component's script (as `btn`,
  `chip`), not a new global class, unless several components share it.
- Dark paper, "Dark pages" and the light/dark theme are handled by the
  tokens and `inkColor.ts`; do not special-case colours per theme.

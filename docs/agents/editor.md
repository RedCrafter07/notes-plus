# Editor internals

Frontend state, history, rendering, caches, ink and pointer input.

## Frontend state (`app/src/lib/state/`)

Singleton classes using Svelte 5 runes:

- `tabManager` — open tabs; each `Tab` owns its `NoteData` and a `HistoryManager`.
- `contentManager` — a **view onto the active tab's note** (`get #note() { return tabManager.note }`).
- `canvasManager` (`lib/editor/state/`) — tool, colour, per-tool sizes, view
  (pan/zoom, `fitPage`, `clampPan`) and painting the layer canvases.
- `historyManager` — per-tab undo/redo; gesture-scoped. Records before/after
  block arrays per layer, and before/after `pages` arrays for structural edits
  (add/delete/move page, page setup, layers). Capped at 100 entries. Each
  commit, undo and redo is reported (`onCommit`) as a `HistoryChange` of
  block-level diffs (`layerDiff.ts`), which linked windows send each other;
  undo applies its patch with `rebaseBlocks`, and a pages step with
  `rebasePages` (`pageDiff.ts`); both work by id, so edits and pages another
  window added since survive. Undo and redo find their page by id. Each
  change also carries the page list as it now is. In dev builds it remembers the note as it left it and
  warns (`[history] … changed outside an undo step`) at the next gesture
  if blocks or pages changed in between (`historyGuard.ts`, tested): such
  a change cannot be undone and never reaches linked windows. Changes
  made outside history on purpose call `history.forget()` (another
  window's edit does).
- `lassoManager`, `textEditor`, `mathEditor`, `overlayManager`, `popupManager`,
  `settingsStore` (`updateSettings(patch)`; the object itself lives in `state/settingsState.svelte.ts`, which modules that only read settings import so they need no platform backend), `fsStore`.

**Immutability rule:** blocks, pages and layer lists are never edited in place.
A change assigns a new object/array (a changed block gets a new id). History
diffs by identity, the renderer watches identity, and the geometry caches are
keyed by block id — all three rely on this.

## Rendering

One `<canvas>` per drawing layer, stacked over `Paper.svelte part="base"`
(paper colour, shadow, page date). The PDF and Background layers are
`Paper part="pdf"` / `part="pattern"` (SVG in content space) at their place
in the stack, so the ruling can sit above images or a PDF; a page without
those layers gets them from the base part. Every renderer follows the layer
order the same way (`render/page.ts`, `render/svg.ts`, the presenter):
`drawPaperBase`, then `drawPaperPdf` / `drawPaperPattern` where their layers
are. While a lasso selection is up, ink and the PDF fade (`dimmed`) but the
ruling does not. Painting is reactive: `canvasManager.watch()`
runs in one `$effect`, and any change schedules a single repaint through
`render/scheduler.ts` (one rAF loop, dirty flag). Blocks outside the viewport
are culled using cached bounds (`blocks.ts`). The in-progress stroke is an SVG
`<path>` overlay, committed on pointer-up. Its points are a plain array behind
a version that moves once a frame, and `canvasManager.livePaths` outlines it once
for every view, however fast the pen reports. The lasso selection is drawn on its
own canvas above the layers (same `drawBlocks`), which a drag only moves with
a CSS transform; the frame and the lasso loop stay SVG. Gestures that change
many blocks (eraser, lasso drop) work outside the note's deep `$state` and
assign once at the end; per-move writes into it were the cause of their lag.

Hot paths never read blocks through the note's proxies (about 40 times
slower): `plainBlocks` / `plainBlock` (`editor/plain.svelte.ts`) keep plain
copies by block id, which painting, the lasso, the eraser and saves
(`snapshotNote`) use. An opened note gets no copies: `Tab` calls `seedPlain`
while the note is still plain, so the loaded block objects serve as them.
Reading blocks through the proxy instead (a `$state.snapshot` of a page or a
note) makes Svelte build a proxy for every point, about 720 bytes each, so use
`plainPage` or `snapshotNote`. Each layer canvas and the selection canvas copy a
bitmap of their ink (`render/inkCache.ts`, a CPU canvas: the GPU rasters
thousands of strokes 3-4 times slower) that covers the view plus a
margin: panning moves the picture instead of having the GPU draw every
stroke again (65-375 ms a frame on a 7000-stroke page). Appended strokes and
the eraser's area are drawn into it in place; during a zoom it is shown
scaled and drawn sharp once the zoom rests. A layer with no ink in reach, and
the selection canvas while nothing is selected, keep no bitmap and only clear. Anything that changes how the
same blocks draw without a state change (an image or font loading) calls
`invalidateInk()`.

Tape (`editor/tape.ts`) lies above all the ink of its page. Layer drawing
(`drawBlocks`, `drawLayer`) never draws it, and a hidden layer hides its tape.
The live page draws it in `TapeOverlay.svelte`, an SVG between the layer
canvases and the selection canvas. Every other page render draws it last with
`drawTapes`, with a `TapeMode`: thumbnails, the stored preview and scroll
pages cover it, the zoom strip follows the tab's reveal, and export leaves it
out unless asked. The lasso selection draws a selected tape covered. Reveal is
per tab and never saved (`lib/study/tapeView.svelte.ts`). The tape tool
(`tools/tapeHandlers.ts`) drags a strip or box, previewed in `TapeOverlay`; a
tap on a tape toggles its reveal, and a lasso's "Cover with tape" covers the
selection in one step (`lassoManager.coverWithTape`). Study mode
(`tools/studyHandlers.ts`, `TOOLS.study`: transient and `hidden`, so it is not
a toolbar tool button) draws nothing: a tap reveals or covers the tape under
it, a drag pans, and its options bar reveals or covers every tape in the
notebook (`lib/study/notebookTape.ts`). Study mode is entered from its toolbar
slot button or the Quick Open command, and is not remembered as the startup
tool. Reveal is pure view logic in `lib/study/reveal.ts`. A view-only guest
may use only study mode, since it changes nothing; the tape tool never starts
for a view-only tab.

Flashcard review (`lib/study/`): every tape is a card. `deck.ts` picks the
cards of a scope (page, section run or notebook) in review order and gives
each its card area; `grading.ts` writes `state.cards` and marks the tab edited
(no undo step, no `meta.edited_at`). `StudyReview.svelte` is the overlay and
`cardPicture.ts` renders each side on a CPU canvas. A linked mirror or a
view-only guest cannot grade (`gradeBlockedBy`).

Page renders (`render/page.ts`) draw `plainBlocks` too. Images come from an
`ImageSet` (`render/images.ts`): the full-size cache, which the editor,
export and presenter use, or, for thumbnails only, bitmaps decoded at about
their drawn size (`smallImages`, a 64 MiB LRU keyed by URL and size bucket).
Cropped images always use full size. Thumbnail and scroll pages depend only
on the revisions of their own attachments (`pageAssetRevs`,
`editor/pageAssets.ts`); the live canvas still reads `assetEpoch()`.

Ink: stored points are the input as recorded. At render time `denoise`
(`lib/editor/denoise.ts`) applies corner-aware Gaussian smoothing to remove
the device-pixel staircase WebView2 puts into pen positions while preserving
sharp corners, then `lib/editor/svg.ts` resamples along arc length with a centripetal Catmull-Rom
spline (a uniform one kinks beside the long jumps a Linux stylus delivers between clusters
of points) and builds
a variable-width ribbon outline with smooth central normals, round outer joins
and clamped inner miters (`centerLine` for the eraser goes through the same
steps, so cuts match the ink). The centre line is sampled every fraction of
a unit; the eraser thins it out with `simplifyLine` (Douglas-Peucker, width
included) before cutting, because its pieces are stored and would otherwise
multiply the points of every stroke they touch.

Raw ink is stored as its centre line before it is rotated, by Level, the
rotate handle or two fingers (`editor/straighten/bake.ts`:
`bakeForRotation`, which calls `bakeStroke`, `simplifyLine(centerLine(...))`
with `smoothed: true` and a new id, as the eraser stores its pieces).
`denoise` measures the input grid from the smallest coordinate step, and a
rotation of a few degrees makes that step tiny (0.667 becomes 0.035 at
3°), so the smoothing would almost stop and the pixel staircase would come
back. A pure move keeps the grid, so it never bakes. The cost: a baked
stroke keeps its look but loses its raw input, so a later retuning of
`denoise` no longer reaches it.

`render/draw.ts` holds pure draw functions shared by the live canvas, page
thumbnails and export (`render/page.ts`), so what you see is what you export.
Block-type logic lives behind exhaustive switches in `lib/editor/blocks.ts`.

Input is handled in `lib/editor/canvasController.svelte.ts`: pointer events with
`getCoalescedEvents()` for pen, one-finger pan, two-finger pinch-zoom, two-/three-
finger tap for undo/redo, touch ignored while the pen is down, wheel zoom/pan.
The page itself never zooms: `html, body` allow only pan-x/pan-y, and the
inline script in `app.html` cancels Safari gesture events, ctrl+wheel and
splash pinches from the first paint (`lib/util/pageZoomGuard.ts` installs
its own copy only when that is missing, and the root layout undoes an
applied zoom with `resetPageZoom`), so only the note's own zoom changes the view.
On Windows, wry ties WebView2's `IsPinchZoomEnabled` to `zoomHotkeysEnabled`
(off), which swallows a touchpad pinch before the page sees it;
`util/pinch.rs` turns it back on per window, so a pinch arrives as a cancelable
ctrl+wheel that `onWheel` zooms with. On Linux, WebKitGTK would zoom the whole page on
a touchpad pinch and gives the page no event to cancel, so `util/pinch.rs` takes the
GDK pinch before WebKit sees it and sends `PinchZoom`, which `editor/pinchWheel.ts`
dispatches as that same ctrl+wheel. A touchscreen is different: WebKitGTK zooms the page
on two fingers and turns a one-finger drag into wheel events (with momentum after the
lift), which would pan on top of the pointer pan, unless the page handled the touch
(`touch-action` reaches it too late). So `canvasController` cancels every `touchstart`
outside `data-ui` elements; WebKit keeps "handled" for the whole gesture. Cancelling the
moves too made panning stutter, as WebKit waits for a reply to each. Pointer events, and
so the editor's own pan and pinch, are unaffected.
On Linux, WebKitGTK builds pointer events from GTK mouse events: a stylus is
`pointerType: "mouse"` with constant pressure 0.5, the eraser end looks like the tip
and the barrel button is a middle-button press (a `pointerdown` of its own when
pressed in the air, and no `pointerdown` at all for a tip that lands with it held).
`util/stylus.rs` watches each webview's GDK events, where the source device
and tool are known, and sends the window `StylusState` (`active`, `eraser`, `barrel`,
`tip`, `pressure` from the GDK axis, rounded to 1%) on every change; `editor/stylus.ts`
(`penInfo`, `pressureOf`) turns it back into pen `buttons` and pressure, and the
pointer handlers in `canvasController` use that instead of `pointerType`. GDK sees an
event before the DOM event it causes and both reach the page in order, so the state is
current when the matching pointer event arrives. `stylus.rs` also turns off GDK motion
event compression on each webview, so a busy main loop does not drop pen points.
GTK3 has no fractional scaling: at 125% the webview is drawn at 2x and the compositor
shrinks it, which lags (see the README).
A quick one-finger tap with `touch_draw` off reveals the tape under it in any
tool (`isRevealTap`: it moves at most 12 px and lifts within 300 ms), unless
the touch moved the ruler or a selection.
With `touch_draw` (hand button in the toolbar) one finger uses the tool like
the pen; a second finger within `FINGER_JOIN_MS` cancels that stroke through
the tool's `cancel` handler and becomes a pan, pinch or tap, and a pen landing
cancels it too.
Tools are defined once in `lib/editor/tools/registry.ts`.

Tape and formulas (`Block::Tape`, `Block::Math`) are rectangles for bounds,
hit tests and transforms, like images; a formula's font follows its box when
the box scales evenly. A tape's `card_id` is its study identity: moves,
recolours and edits keep it, while a copy (duplicate, copy-paste, page
duplicate) gets a new one (`cloneBlock`, `freshCopy`). A cut tape keeps its
card when it is pasted into a note with no tape holding that card
(`pasteBlock`), so cut and paste keep the study progress; the first paste of
cut pages does the same for their tapes. Shares and embeds start with no
`state.cards`. The lasso's type filter (`lassoFilter.ts`, the toolbar chips)
treats a saved filter of exactly Stroke, Text and Image as all types, since
it predates tape and formulas.

### Performance choices that were measured

In WebKitGTK 2.54 on an Intel laptop, with a page of 3000 strokes of 50 points:

- Canvas outlines are built straight into a `Path2D` (`strokeToPath2D`), not as
  SVG text that is parsed again: 160 ms instead of 430. Both come from one tracer
  (`traceOutline`), and both round to 0.01, so canvas and export match.
- Thumbnails draw strokes as plain polylines (`strokeRough`, `roughInk` in
  `RenderOptions`): under 10 ms a page instead of 85, which froze the page overview.
  Thin lines come out paler than filled outlines, so they are widened a little.
  The stored preview, scroll pages and export keep the full ink.
- WebKitGTK has no `requestIdleCallback`; `whenIdle` waits for a painted frame
  instead, so queued thumbnails do not run back to back.
- When a pan leaves the ink bitmap, `InkCache` keeps the overlap and draws only the
  new strips: 45 to 70 ms instead of 120 to 160 on a dense page. Strokes that cross
  the join differ from a full redraw in a few edge pixels (about 1 in 30,000 by more
  than 8 of 255); it does not add up over many pans, and any full redraw removes it.
- Outlining or drawing thumbnails in a worker was not worth it: sending the page's
  blocks takes 65 ms of the main thread, a `Path2D` cannot be sent back, and
  the worker would outline every stroke a second time, which costs more energy.
- Thinning the centre line before outlining changes the ink visibly and saves
  little.
- A canvas for the live stroke uses more than twice the GPU time of the SVG path.
- Backdrop blur costs about 0.4 ms of GPU time a frame; each stacked full-size
  canvas that is copied costs 1.5 to 2 ms.

## Straightening (`editor/straighten/`)

Pure functions (no runes), tested with vitest; `lassoManager` only applies
them. `robust.ts` holds the deterministic statistics: `median`,
`percentile`, a Theil–Sen line fit, projection-profile deskew
(`sharpestAngle`) and `nearestAxis`, which turns a tie at 45° back to 0.

**Level** (`level.ts`; the lasso menu's Straighten popover, and Quick
Open's "Level selection", which has no shortcut): one tap turns
the selection about the centre of its changeable blocks so its main
direction lines up with the nearest multiple of 90°, as one undo step
"Level". `levelTurn` takes the direction from the first of: exactly one
block with a frame (text, image, formula, tape: its own rotation), lines of
writing (below), the edges of the ink (segments of each stroke's simplified
centre line, angles folded modulo 90° voting by length in 1° bins; null
below 35 % agreement, so a circle, a scribble or dots have no direction), or
the tilt several framed blocks share. `levelBlock` bakes raw ink first (see Rendering) and stores a
frame that lands on an axis exactly on it. Below `LEVEL_MIN_TURN` (0.05°)
the button says "Already level". Blocks on locked or hidden layers (a
selection by id can hold them) are measured out and left as they are, with
a warning toast. `lassoManager.levelTurn` is `$derived`, so the menu reads
it only while the popover is open and does not measure again per render.

**Lines of writing** (`writing.ts`, `planWriting`): pure analysis in a
frame centred on the strokes (coordinates reach 1e5 on an infinite page).
Filled strokes take no part; highlighters may only ride a line. The x-height
`h` is the median stroke height among strokes no larger than 3× the median
(re-measured across the lines after the deskew; all dots: 8× the pen width),
and every threshold is a ratio of it. Roles: **long** (straight and at least
20 pen widths, whatever `h` is, so a table's edges never pass as letters;
taller and wider than 3h; or longer than 12h or wider than 8h unless it
turns back 6 times or more like a cursive word), **satellite** (under 0.4h:
dots, accents) and **body**. The body ink is deskewed by the sharpest
projection profile over [−20°, 20°] and [70°, 110°] (writing that runs down
the page levels to vertical), split into columns at gaps over 3h (each
re-deskewed within 5°), and cut into bands at the valleys of a smoothed
profile; a stroke joins the band of its median y′, and a band splits into
lines at gaps over 4h. Each line's baseline is a Theil–Sen fit, refitted
without residuals over 0.35h, through the low points of its letters: the
valleys of each stroke's lower contour (an o's bottom, a stick's foot, a
cursive cusp), each read as the 85th percentile of the ink near it. Fixed
bins along the line beat against letter widths and gave cursive words ~1°
of error. A line counts only with 6 or more samples over at least 4h, 2
body strokes (or one with 8 samples), and a tilt within 20° of its axis;
steeper is deliberate. Words split at gaps over max(0.45h, 2× the median
gap); dots, accents and short straight strokes join the nearest word, and an
underline or highlight rides its line. A diagram (boxes, a table, arrows,
axes) has no body ink, so no line. With lines found, Level turns by their
median tilt, weighted by body strokes.

`writingTransforms(plan, strength, snap)` turns each line about its pivot
by `strength` of its tilt and, with `snap`, moves each word across the line
by `strength` of its offset from the fitted baseline: one rigid
`Similarity` per word, so letters never change shape, dots stay on their
i and descenders are never pulled up on their own. Riders turn and never
shift. At strength 0 the map is empty. It is pure; the Straighten popover
calls it through `session.ts`.

**Smooth lines** (`smooth.ts`, part 2): the wobbly strokes of the selection
are smoothed between their corners, each piece going to its chord or to a
fixed-order cubic chain. The letters of a line that writing found are left out
by `session.ts`; a lone word is smoothed too. A loop (its ends within the
larger of 2 pen widths and a tenth of its length) is read cyclically, so a
corner by its seam is found, and the seam is pinned like an end. A loop with no
corner is one chain, a quarter turn per segment (4 for a circle), pinned only at
its seam and C1 at its joints and seam (`fitCubicChain(pts, k, true)`: each
first handle mirrors the last before it). Without the C1 the free joints drop
onto a 7-lobe wobble of 3 on r 80 (to −3.6); with it the circle comes out within
1 (about 0.8). Corners are turns over a window of 3 pen widths or 3 % of the length,
whichever is larger, so a tail shorter than that window merges with the corner
beside the start and rounds it: a 12-unit tail on a 200 × 100 box is
3.3 off its edges (a 30-unit tail, longer than the window, is 1.1). A plan that moves a point farther
than the larger of 3 pen widths and a tenth of the length from the drawn line is
dropped: the only size guard. `planSmoothing(strokes)` keys the plans by id, and
a stroke none of whose pieces moves a point by more than 0.05 pen widths is not
planned, so an already straight line gets no row. The "Smooth lines" row shows
whenever the plan is not empty. `smoothStroke(s, plan, k)` blends source and
target per index and stores a new stroke with `smoothed: true`.

**Straighten popover** (`session.ts`, `lassoManager.straighten`): opening
the popover plans once on the selection as it is (the base): the writing
lines and the smoothing plans. A slider drag (writing or "Smooth lines") only
sets `straightenDrag`: `canvasManager.#paintStraightenPreview` draws each base
block, a smoothed stroke as its `previewStraighten` shape (uncached, its id is
new), then moved rigidly by its writing transform on the selection canvas. The
note is not touched until release, so Escape or a cancelled pointer
(`Slider`'s `oncancel`) writes nothing. The order is the one `straightener`
commits: smooth first, then move. Raw ink that turns is baked first (above),
so the commit matches the drawn preview. Each release is one undo step
("Straighten writing" or "Smooth lines") computed from the base, so the
sliders are absolute: 50 % and then 80 % is 80 %, and 0 puts the base blocks
back with their ids (`releasedBlock`). `straightenShown` maps the selection to
the release that left it, so undo and redo walk the sliders back; any other
selection (a move, Level, an edit from elsewhere) starts the session again.
`reset()` keeps the session, because undo resets before it restores the
selection. The snap toggle ("Move words onto the line") is remembered in
`workspace.ts`.

## Formulas (`editor/math/`, `render/math.ts`)

LaTeX becomes a vector shape off the main thread. `math/typeset.ts` runs
MathJax 4.1.3 on its lite adaptor (no DOM), in `math/math.worker.ts`, a module
worker that Vite emits as `_app/immutable/workers/math.worker-*.js` (`worker:
{ format: "es" }` in `vite.config.ts`). MathJax's glyph files are imported
statically in `glyphFiles.ts`, after `mathFonts.ts` (the order matters).
MathJax never fetches a glyph file the app does not
bundle: it retries the load until the stack overflows, which `typesetLatex`
reports as "too deeply nested, or needs a glyph set the app does not include"
(Devanagari is one such set). The typesetter survives that and typesets the
next formula. Adding a glyph file means importing it in `glyphFiles.ts`.

The shape (`math/mathShape.ts`) is in 1/1000 em in MathJax's SVG viewBox frame:
origin at the left end of the baseline, y down. `width`, `ascent` and
`descent` are the layout box and drive inline line heights; `bounds` adds any
ink outside it, for culling only. Path data is absolute M/L/Q/C/Z. Rules and
strokes (`\cancel`, `\boxed`, fraction bars) are filled polygons wound
counter-clockwise like the glyph outlines, so nonzero fill merges them.
Characters with no glyph (CJK) come back as `texts`, to draw in a system font,
in order. MathJax may split a run into one item per character, and which way
it splits depends on the characters it has already loaded in that realm, so
do not assume one item per run. Open: the source (vitest) and the bundle split
`\text{日本}` differently on first use, and the cause is not yet known.

`render/math.ts` caches shapes by `inline` and source in a byte LRU.
`getMathShape(latex, inline)` returns `ready`, `pending` or `failed` (with
MathJax's message) and never waits. A miss queues the work and reads
`mathEpoch()` (`render/mathEpoch.svelte.ts`), which, like `invalidateInk()`,
runs when a shape lands; a ready hit reads nothing reactive. `loadMath(blocks)`
resolves once a set is settled, for export. One request is in flight: the
2 s limit starts when the worker reports ready (10 s for its first start,
which imports MathJax). On a timeout the worker is terminated, the formula
fails with "Took too long", and the queue goes to a fresh worker. Sources over
10,000 characters fail before reaching the worker.

Constraints that the typesetter enforces, which the editor must not work
around: one MathJax instance per realm (a second overflows the stack on
`\mathbb`); inline output with the line breaker off (one `<svg>`); no
`\newcommand`, `\def`, `\href` (MathJax refuses them, so a formula can't depend
on what was typeset before it). `typeset.test.ts` is the only test file that
builds the typesetter. A failed formula stays failed for the session, its
message included (also a timeout or a worker crash), until the LRU evicts it.

Drawing: `drawBlock` places a ready shape with `mathPlacement` (`math/mathShape.ts`):
the ink is centred in the box at `font_size` per em, shrunk when the box is
smaller than the ink, then turned about the box centre. `shapePaths` keeps one
`Path2D` per part. A pending formula draws nothing; a failed one draws its
source in the error colour (`MATH_ERROR_COLOR`) in a dashed box. The editor and
the lasso preview repaint through `invalidateInk()`, the zoom box through
`mathEpoch()`. One-off renders await `loadMath`: `renderArea` (so thumbnails,
previews, card pictures and raster export), the SVG exports and
`buildVectorPdfPage`. SVG writes `<path>` under a `matrix()`. Vector PDF writes
path operators under a `cm`; a shape with text items, and a failed formula,
take the raster picture that Text uses. The web build precaches the worker
chunk: `service-worker.ts` imports it with `?worker&url`.

### Inline formulas in text (`TextRun.math`)

A text run with `math: true` is a formula: its `text` is the LaTeX source, and
only `color` and `font_size` apply (`normalizeRuns` drops the rest). It never
merges with a neighbour (`sameRunStyle`), is never trimmed (`trimRunsEnd`) and
is never split: `layoutRichText` lays it out as one atomic piece, not split on
spaces or newlines, sized by the shape's advance at the run's size.
`INLINE_MATH_SCALE` (1) scales formulas against the text; tune it by eye.

A formula still typesetting is an estimate (`estimateMathEm`, about 0.55 em per
token) with 0.8 em above and 0.25 em below the baseline, drawn as a faint box. A
failed one is its source in the mono font, as text that never wraps. A line
keeps the text's height (1.35 em) and baseline (0.995 em) unless a formula is
taller (`RichLine.baseline`); all of a line's segments sit on that baseline.
`layout.width` widens only for a line with a formula. A layout with a pending
formula is `provisional`: `richCache` does not keep it, and `blockBounds` does
not keep the block's bounds, so both follow the shape when it arrives.

Exports and page renders wait for these formulas too: `mathSourcesOfPage` lists
the text runs with the Math blocks. A text block with a formula takes the raster
path in vector PDF (at `layout.width`), as rich text does.

A formula in a text box is an atom (`math/mathAtom.ts`): a non-editable span
whose `data-latex` is its source, with a picture drawn from the shape by DOM calls
(never innerHTML). The parse side (`richDom.ts` `domToRichText`) reads only
`data-latex`, so a damaged picture cannot change the source; its children are not
walked. `cleanInlineLatex` (`math/inlineMath.ts`) is applied on hydrate, on parse,
to the popover's preview and to `mathSourcesOfPage`: it drops zero-width spaces,
drops the comment of a line that is followed by another (`%` not escaped by `\`),
joins the lines with spaces, and keeps a trailing `\ ` (a lone `\` would not
typeset). A clean source is unchanged, and applying it twice gives the same result.
The atom also holds a hidden copy of its source (`sr-only`), which a plain copy takes.
Each atom at a line's edge gets a `​` beside it (`guardAtom`), so the caret
can sit beside it. The picture is sized from the layout box at `INLINE_MATH_SCALE`,
as the canvas lays it out, and `rehydrateAtoms` redraws it when `mathEpoch` moves.

Inserting (the Formula button after the alignment button, or Alt+=, which the
overlay handles itself because the global dispatcher skips typing targets) opens
the formula popover at the caret or the selection. Tapping an atom opens it at
that atom. Both set `mathEditor.inline` (an `InlineMathEdit`, a separate target
from the block draft, which stays as it was; the popover body is shared, as the
block editor's is). Done or Enter stores the formula with `insertHTML`, so Ctrl+Z
takes it back, then draws its picture. A failed or too long source keeps the
popover open, unless the box is closing. Escape cancels only the formula, and the
caret and focus return to the box. While the popover holds focus the box's
`onblur` returns early. If focus goes into the box, the formula is stored and the
popover closes. Anywhere else, the formula is stored and the box closes. A new
formula made from a selection (Alt+= or the button) that a tap outside stores
unchanged from the selected text is cancelled instead (`decideInlineApply`, its
`initial`), so a mistakenly selected paragraph stays text. Done stores it.
`textEditor.commit` stores an open formula first, through the bridge's
`settleInline`, so every route that closes a box does so too.

Typing a closing `$` after `$…$` makes the formula (`math/dollarMath.ts`, Pandoc's
rule). The first unescaped `$` after an opener that is followed by a non-space
closes it when it follows a non-space and is not followed by a digit; otherwise
the opener is text, so prices ("$5 and $10") stay text. `\$` is content, `$$`
never delimits, and a formula stays on one line and at most 2000 characters.
`findDollarMath(before, next)` answers for the caret (the match that ends there),
and the box converts with one insertHTML, so a single Ctrl+Z gives back the
literal text. Paste uses `splitDollarMath` on the same scanner: formulas become
atoms and the rest is escaped text, in one insertHTML. Text with no formula is
pasted as plain text, as before.

Copy and cut of a selection that holds a formula, or whose plain text a paste
would turn into a formula (a literal `$x$` the author kept), write `text/plain`
with each formula as `$latex$` (`runsToDollarText`, so Markdown and Obsidian read
it) and the selection's HTML. They also write the custom type
`application/x-rednotes-math` (`math/mathClipboard.ts`): JSON runs
`[{ text, math? }]`. Paste reads that type first and rebuilds the atoms from its
runs, so `$x$2`, `$a$$b$` and a bare `$` come back exactly; a payload that does not
parse falls back to the plain text. Cut is an `execCommand("delete")` on the
copied range, so undo takes it back. A selection's ends are moved out of an atom
first (`keepAtomsWhole`, `math/mathAtom.ts`), so a copy never takes half a formula.

A tap on a formula on the canvas, with the text tool, opens the box and that
formula's popover. `hitMathRun` (`text.ts`) returns the formula's index among
the block's formulas. Layout and the box count the same formulas: a formula
whose source is empty once cleaned takes no index in either. The box reads the
index from `TextDraft.mathOrdinal` once it is hydrated, and opens the popover
inside `untrack`. Shared with `hitTest`: `blockLocalPoint`, which maps a canvas
point into a rotated block's own frame.

### Editing a formula (`state/mathEditor.svelte.ts`, `MathEditor.svelte`)

The Formula tool (`tools/mathHandlers.ts`) mirrors the text tool: a tap on a
formula edits it, a tap on empty space starts one, and a tap while a draft is
open commits it. The draft is a popover over the canvas. Its preview is an
SVG built from the typeset shape (never MathJax markup), and the edited
formula is hidden from the canvas meanwhile (`hiddenId`). Enter commits,
Shift+Enter adds a line, Escape cancels. Ctrl+Z and Ctrl+Y stop at the
popover, and undo and redo do nothing while a draft is open.

The symbol palette (`math/mathSnippets.ts`: the tabs and their LaTeX, the
insertion and the Tab slots, tested) is for pen and touch. Its buttons keep
focus in the textarea (they cancel the press), so the on-screen keyboard
stays up, and a tap inserts at the caret. Tab and Shift+Tab move between the
empty `{}` of a template, and with none left they move focus as usual. The
popover is placed so its top part fits above the keyboard, and its palette
scrolls in the rest (`maxHeight`). Both popovers are `position: fixed`, in
window pixels, at `z-40`, so they stay above the zoom writing box strip and
are not clipped by the canvas. A block formula's position is canvas-relative,
so `MathEditor` adds the canvas's window origin, read from a zero-size anchor at
its top left (the canvas starts below the tab bar). `blockPopoverPlacement`
(`math/mathEdit.ts`, tested) does that sum and then the clamp.

Other entry points: "Insert formula" (`editor.insert-formula`, Quick Open,
Alt+= or Alt+Shift+= for German layouts) starts one at the centre of the view.
The lasso menu, for a selection of exactly one formula, has "Edit formula"
(not for a view-only guest) and "Copy LaTeX".

The commit is decided by `math/mathEdit.ts` (`decideMathCommit`, tested). An
unchanged edit writes nothing. An emptied formula is deleted, and an empty new
one creates nothing. The box stored is the shape's ink at the font size
(`mathBlockSize`), so placement fits at exactly one. A source that is still
typesetting makes the commit wait for its shape. A source that fails stays in
the popover with its message. The leave routes (tool switch, page change, tab
switch, tab close, open notes, save, quit, move to window) pass `leaving`, so the failure
is stored, drawn as its source, and nothing typed is lost. Routes that change
note or page use `mathEditor.leaveThen(fn)`, because history records against
the active note. Quit and the updater await `settled()`. A commit writes one
history step under "Add formula" or "Edit formula", with a new block id.

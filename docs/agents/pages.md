# Pages, layers and scrolling

Page formats, layers, rotation, crop and scroll mode.

## Pages

A note is a list of pages. Each page has a format (A4 default; A5, Letter,
16:9, 4:3, Square, Endless, or Infinite) recognised from its width/height
(`lib/editor/pageFormats.ts`). Fixed pages (`width > 0, height > 0`) are drawn
as a sheet on a desk, ink is clipped to the sheet, and panning is clamped so
the sheet cannot be lost. Endless pages (`width > 0, height = -1`, OneNote
style) have a fixed portrait or landscape width and grow downward as content
is added; Infinite pages (`-1 × -1`) grow in every direction.

## Layers, rotation and crop

`lib/editor/layers.ts` has the kind helpers (`isContentLayer`, ...). A new
page gets a Background layer below "Layer 1", an imported PDF page a PDF
layer below that. The layer panel moves, hides and renames them like any
layer, but they cannot be locked, deleted or made active:
`contentManager.activeLayer` only ever names a drawing layer and falls back
to the first one. Code that picks a layer to put blocks on must skip the
special ones (`movePage.ts` does). With the `attachments_own_layer` setting,
inserted images and PDF-as-images go onto an "Attachments" drawing layer
just below Background (`contentManager.ensureAttachmentsLayer`, created in
the same undo step).

Text and images rotate around their box centre (`rotatedCorners` gives the
outline for bounds and the lasso); `transformBlock` adds the turn to
`rotation`, and `mirrorBlock` negates it and, for images, toggles a flip
(text stays readable). A crop is non-destructive (`crop.ts`): changing it
keeps the visible pixels where they are on the page (`applyImageCrop`); a
PDF page's crop (`applyPagePdfCrop`) resizes the page to the cropped part
and moves its blocks and regions along. `CropDialog.svelte` (state in
`cropDialog.svelte.ts`) opens from the lasso menu for one selected image and
from Page setup for a PDF page; Escape closes it, and undo/redo wait while
it is open. A request with `aspect` (width/height in picture pixels) locks the
ratio: every handle keeps it, and the start and Reset go to the largest such
crop, centred (`resizeCropKeepingAspect`, `largestCenteredCrop` in `crop.ts`).

Which layer a page shows is kept per note in `State.active_layers`, by page
and layer id, not in the page: choosing a layer is view state, so it is no
undo step and no edit (like a folded section), and it never reaches a
collaborator's page data. `contentManager.activeLayer` resolves it for the
current page (`resolveActiveLayer` in `lib/editor/activeLayer.ts`: the chosen
layer if it is still a drawing layer, else the first drawing layer); the
setter records the choice with `withActiveLayer`. `normalize` prunes entries
for pages or layers that are gone, and fills in the page it was saved on from
the old `current_layer` index for files from before the map. Copies for
someone else leave the map out: shared copies (`shareCopy`), embedded
notebooks (`embeddedNote`) and the peer-to-peer notebook share
(`withoutActiveLayers`). The `current_layer` index is still written, so older
versions open on the same layer.

## Scroll mode

Per note (`State.scroll`, button by the page counter). The pages form a
centred column (`scrollLayout.ts`). Everything still works on **one current
page** in its own coordinates; the others are shown as rendered images at
their offset (`ScrollPages.svelte`, LRU cache in `render/pageImages.ts`).
`canvasManager.clampPan` clamps to the whole column and, when another page
reaches the middle of the view, `switchToPage` makes it current and shifts
the pan by its offset, so the view does not move; `scrolledTo` tells the
editor's page-change effect not to refit. A pen landing on another page
switches first (`canvasController`). A note with an infinite page cannot
scroll. Touches are captured by the editor element and lifts are also
noticed window-wide: a page switch replaces the layer canvases, and a lift
lost with one left a phantom finger that turned drags into pinches.

A page rail (`PageRail.svelte`) is off by default. The `page_rail` setting
(Settings → Pages) puts it on a hand's edge: `left_hand` on the right edge,
`right_hand` on the left. A toolbar docked on that edge moves the rail to the
other one (`pageRailSide` in `lib/editor/pageRail.ts`, tested). With the rail
off, the page counter, the page overview and scrolling change pages. The rail
previews the page under the pointer and opens it on release; it works in both
modes. It fades out and ignores input during a canvas gesture and for 1.2 s
after, so ink near the edge cannot switch pages.

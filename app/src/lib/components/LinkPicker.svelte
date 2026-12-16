<script module lang="ts">
  /** Its `overlayManager` name: the page picker for a link, not the jot's. */
  export const LINK_PAGE_PICKER = "linkPagePicker";
</script>

<script lang="ts">
  import { lassoManager } from "#lib/editor/state/lassoManager.svelte.ts";
  import { linkTargetFor } from "#lib/editor/links.ts";
  import { tabManager } from "#lib/state/tabManager.svelte.ts";
  import { t } from "#lib/i18n/index.svelte.ts";
  import type { JotPageRef } from "#lib/tauri/bindings.ts";
  import JotPagePicker from "./JotPagePicker.svelte";

  /*
   * Picks what the lassoed selection links to (the lasso menu's "Link…"). It
   * is mounted outside the canvas, so its pointer events never reach it.
   */

  const here = () => tabManager.tab?.note.meta.id ?? "";

  function linkPage(ref: JotPageRef) {
    lassoManager.linkSelection(
      linkTargetFor(
        { noteId: ref.note_id, title: ref.note_title, pageId: ref.page_id, pageNumber: ref.page_number },
        here(),
      ),
    );
  }

  function linkNote(note: { note_id: string; note_title: string }) {
    lassoManager.linkSelection(linkTargetFor({ noteId: note.note_id, title: note.note_title }, here()));
  }
</script>

<JotPagePicker heading={t("common.link-picker.heading")} here overlay={LINK_PAGE_PICKER} onPick={linkPage} onPickNote={linkNote} />

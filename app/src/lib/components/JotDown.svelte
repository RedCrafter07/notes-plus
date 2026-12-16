<script lang="ts">
  import { page } from "$app/state";
  import { t } from "#lib/i18n/index.svelte.ts";
  import { overlayManager } from "#lib/state/overlayManager.svelte.ts";
  import { IconLink, IconPencil } from "@tabler/icons-svelte";
  import Input from "./Input.svelte";
  import Overlay from "./Overlay.svelte";
  import DatePicker from "./DatePicker.svelte";
  import { jotStore } from "#lib/state/jotStore.svelte.ts";
  import { tabManager } from "#lib/state/tabManager.svelte.ts";
  import { contentManager } from "#lib/state/contentManager.svelte.ts";
  import type { JotPageRef } from "#lib/tauri/bindings.ts";

  /*
   * Jot down (Ctrl+J): a quick note from anywhere. Enter adds it, Escape
   * closes the dialog (or, in the date calendar, just the calendar).
   */

  let visible = $derived(overlayManager.open === "jotDown");
  // Text buttons that toggle: on = primary tint, like a selected tag.
  const toggle =
    "flex flex-row items-center gap-2 px-3 h-10 rounded-xl text-sm font-semibold transition-all active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary";
  const toggleOn = "bg-primary/15 text-primary";
  const toggleOff = "text-content-2 hover:bg-overlay/30 hover:text-content-1";
  let note = $state("");
  let input = $state<HTMLInputElement>();
  /** Opt-in: off by default; Alt+L or the toggle button links the current editor page. */
  let linkPage = $state(false);
  let dueAt = $state<number | null>(null);
  let calendar = $state(false);

  const activeTab = $derived(tabManager.tab);
  /** The page in view, offered only over the editor (not from the dashboard). */
  const currentRef = $derived.by((): JotPageRef | null => {
    if (!activeTab || !page.route.id?.startsWith("/edit")) return null;
    return {
      path: activeTab.path ?? "",
      note_id: activeTab.note.meta.id,
      note_title: activeTab.note.meta.title || "Untitled",
      page_id: contentManager.page.id,
      page_number: contentManager.currentPage + 1,
    };
  });

  $effect(() => {
    if (!visible) return;
    linkPage = false;
    dueAt = null;
    calendar = false;
    input?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === "l" && currentRef) {
        e.preventDefault();
        linkPage = !linkPage;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const closeCb = () => {
    overlayManager.close();
  };

  async function submit(text: string) {
    if (!text.trim()) return;
    await jotStore.add(text, {
      due_at: dueAt,
      page_ref: linkPage && currentRef ? currentRef : null,
    });
    note = "";
    linkPage = false;
    dueAt = null;
    overlayManager.close();
  }
</script>

<Overlay title={t("shell.jot-down.title")} {closeCb} {visible} minHeight>
  <form
    class="flex flex-col gap-3"
    onsubmit={async (e) => {
      e.preventDefault();
      await submit(note);
    }}
  >
    <Input bind:component={input} bind:value={note} id="note" placeholder={t("shell.jot-down.placeholder")}>
      <button
        type="submit"
        class="w-9 h-9 shrink-0 grid place-items-center rounded-lg bg-primary text-base-1 active:scale-90 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        title={t("shell.jot-down.add-title")}
        aria-label={t("shell.jot-down.add-aria")}
      >
        <IconPencil size={18} />
      </button>
    </Input>

    {#if currentRef}
      <div class="flex flex-row flex-wrap items-center gap-2">
        <button
          type="button"
          class={[toggle, linkPage ? toggleOn : toggleOff]}
          onclick={() => (linkPage = !linkPage)}
          aria-pressed={linkPage}
          title={t("shell.jot-down.link-title")}
        >
          <IconLink size={18} />
          <span class="truncate max-w-52">
            {t("shell.jot-down.page-chip", { title: currentRef.note_title, page: currentRef.page_number })}
          </span>
        </button>
      </div>
    {/if}

    <DatePicker label={t("shell.jot-down.due-label")} value={dueAt} bind:open={calendar} onChange={(ms) => (dueAt = ms)} />

    <p class="text-xs text-content-3">
      {currentRef ? t("shell.jot-down.hint-link") : t("shell.jot-down.hint")}
    </p>
  </form>
</Overlay>

<script lang="ts">
  import { tick } from "svelte";
  import { IconPencil, IconPlus, IconTrash } from "@tabler/icons-svelte";
  import JotPagePicker, { JOT_PAGE_PICKER } from "./JotPagePicker.svelte";
  import JotRow from "./JotRow.svelte";
  import { t } from "#lib/i18n/index.svelte.ts";
  import { jotStore } from "#lib/state/jotStore.svelte.ts";
  import { overlayManager } from "#lib/state/overlayManager.svelte.ts";
  import { popupManager } from "#lib/state/popupManager.svelte.ts";
  import { listTarget } from "#lib/util/gridNav.ts";

  /*
   * The Jot Notes section of the dashboard. The jots themselves live in
   * `jotStore`; this lists them and handles the keys between the rows. A
   * deleted jot can be put back from the toast that follows.
   */

  let list = $state<HTMLElement>();
  /** The jot whose page the picker is choosing. */
  let linkingJot = $state<string>();
  const linkingRef = $derived(jotStore.store.find((j) => j.id === linkingJot)?.page_ref);
  const hasCompletedJots = $derived(jotStore.store.some((j) => j.done));

  /** For overdue dates; refreshed each minute. */
  let now = $state(Date.now());
  $effect(() => {
    const timer = setInterval(() => (now = Date.now()), 60_000);
    return () => clearInterval(timer);
  });

  function focusText(id: string, atEnd = false) {
    const el = list?.querySelector<HTMLInputElement>(`[data-jot-text="${id}"]`);
    el?.focus();
    if (el && atEnd) el.setSelectionRange(el.value.length, el.value.length);
  }

  /** Enter in a jot: a new blank jot below it, typed into at once. */
  async function addBelow(id: string) {
    const index = jotStore.store.findIndex((j) => j.id === id);
    const next = jotStore.insertAt(index + 1);
    await tick();
    focusText(next);
  }

  /** Up and Down move between the jots' text fields. */
  function listKey(e: KeyboardEvent) {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    const fields = [...(list?.querySelectorAll<HTMLInputElement>("[data-jot-text]") ?? [])];
    const i = fields.indexOf(e.target as HTMLInputElement);
    if (i < 0) return;
    e.preventDefault();
    focusText(fields[listTarget(fields.length, i, e.key)].dataset.jotText ?? "", true);
  }

  /**
   * Removes a jot and offers Undo. Focus moves to the jot that takes its
   * place only for the keyboard, since focusing a text field on a touch
   * screen opens the on-screen keyboard.
   */
  async function remove(id: string, fromKeyboard: boolean) {
    const at = jotStore.store.findIndex((j) => j.id === id);
    const gone = await jotStore.remove(id);
    if (!gone) return;
    if (fromKeyboard) {
      const takes = jotStore.store[Math.min(at, jotStore.store.length - 1)];
      if (takes) {
        await tick();
        focusText(takes.id, true);
      }
    }
    if (gone.jot.text.trim()) {
      popupManager.add({
        type: "info",
        message: t("shell.jot-notes.deleted"),
        action: { label: t("shell.jot-notes.undo"), onClick: () => jotStore.restore(gone.jot, gone.index) },
      });
    }
  }

  function link(id: string) {
    linkingJot = id;
    overlayManager.push(JOT_PAGE_PICKER);
  }
</script>

<div class="flex flex-col gap-4 bg-base-2 p-4 rounded-xl">
  <div class="flex flex-row items-center gap-2">
    <h3 class="flex flex-row gap-2 items-center font-semibold text-xl flex-1">
      <IconPencil />
      {t("shell.jot-notes.title")}
    </h3>
    {#if hasCompletedJots}
      <button
        type="button"
        class="flex flex-row gap-1 items-center h-10 px-3 rounded-xl text-content-2 hover:text-destructive hover:bg-destructive/10 active:scale-95 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        onclick={() => jotStore.clearCompleted()}
        title={t("shell.jot-notes.clear-completed-title")}
      >
        <IconTrash size={16} /> {t("shell.jot-notes.clear-completed")}
      </button>
    {/if}
    <button
      type="button"
      class="flex flex-row gap-1 items-center h-10 px-3 rounded-xl text-content-2 hover:bg-overlay/30 hover:text-content-1 active:scale-95 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      onclick={() => overlayManager.setOpen("jotDown")}
      title={t("shell.jot-notes.jot-down-title")}
    >
      <IconPlus size={18} /> {t("shell.jot-notes.jot-down")}
    </button>
  </div>

  {#if jotStore.store.length > 0}
    <!-- Keys between the rows; and focus leaving the list saves what was typed. -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      bind:this={list}
      class="flex flex-col gap-2"
      onkeydown={listKey}
      onfocusout={async (e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          await jotStore.save();
        }
      }}
    >
      {#each jotStore.store as jot (jot.id)}
        <JotRow
          {jot}
          {now}
          onenter={() => addBelow(jot.id)}
          onremove={(fromKeyboard) => remove(jot.id, fromKeyboard)}
          onlink={() => link(jot.id)}
        />
      {/each}
    </div>
  {/if}

  <JotPagePicker
    current={linkingRef}
    onPick={(ref) => {
      if (linkingJot) jotStore.update(linkingJot, (j) => (j.page_ref = ref));
    }}
  />

  <p class="text-xs text-content-3">
    {t("shell.jot-notes.hint")}
  </p>
</div>

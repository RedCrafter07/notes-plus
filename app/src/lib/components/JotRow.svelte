<script lang="ts">
  import { IconCalendar, IconCheck, IconLink, IconX } from "@tabler/icons-svelte";
  import { t } from "#lib/i18n/index.svelte.ts";
  import { pageDateLabel } from "#lib/editor/pageDate.ts";
  import { jotStore } from "#lib/state/jotStore.svelte.ts";
  import type { JotNote } from "#lib/tauri/bindings.ts";
  import { openJotRef } from "#lib/util/notes.svelte.ts";
  import DatePicker from "./DatePicker.svelte";

  /*
   * One jot note in the dashboard list (`JotNotes.svelte`). Keys: Enter adds
   * a jot below; Delete removes this one (Backspace too, when the text is
   * empty). The list handles Up and Down between rows. Tab visits the
   * checkbox, the text, the due date, the link and the delete button, in
   * that order.
   */
  let { jot, now, onenter, onremove, onlink }: {
    jot: JotNote;
    /** For overdue dates; the list refreshes it each minute. */
    now: number;
    onenter: () => void;
    /** `fromKeyboard` is true for Delete and Backspace, so focus may move on. */
    onremove: (fromKeyboard: boolean) => void;
    onlink: () => void;
  } = $props();

  // The app's icon-button, chip and toggle styles (docs/agents/style.md).
  const action =
    "w-9 h-9 shrink-0 grid place-items-center rounded-lg active:scale-90 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary";
  const idle = "text-content-3 hover:text-content-1 hover:bg-overlay/30";
  const on = "text-primary bg-primary/15";
  const chip = "flex flex-row items-center gap-1 h-8 pl-2.5 pr-1 rounded-lg text-sm font-semibold";
  const chipLabel =
    "flex flex-row items-center gap-1 min-w-0 rounded-md hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary";
  const chipX =
    "w-6 h-6 shrink-0 grid place-items-center rounded-md active:scale-90 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary";

  let textEl = $state<HTMLInputElement>();
  /** The due date panel (the field) and its calendar, which opens with it. */
  let dueOpen = $state(false);
  let calendarOpen = $state(false);

  const overdue = $derived(!jot.done && jot.due_at != null && jot.due_at < now);

  function formatDueDate(ms: number): string {
    return pageDateLabel({ created_at: ms } as Parameters<typeof pageDateLabel>[0]) ?? new Date(ms).toLocaleDateString();
  }

  function toggleDue() {
    dueOpen = !dueOpen;
    calendarOpen = dueOpen;
  }

  function textKey(e: KeyboardEvent) {
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      onenter();
    }
  }

  function barKey(e: KeyboardEvent) {
    const inText = e.target === textEl;
    const empty = jot.text.length === 0;
    if (e.key === "Delete" && (!inText || empty)) {
      e.preventDefault();
      onremove(true);
    } else if (e.key === "Backspace" && inText && empty) {
      e.preventDefault();
      onremove(true);
    }
  }
</script>

<div class="flex flex-col gap-1 rounded-xl px-2 py-1 hover:bg-overlay/30 transition-colors">
  <!-- Keys from every control in the bar reach it: Delete removes the row. -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="flex flex-row items-center gap-2" onkeydown={barKey}>
    <button
      type="button"
      class="w-9 h-9 shrink-0 grid place-items-center rounded-lg active:scale-90 transition-all hover:bg-overlay/30 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      onclick={() => jotStore.toggleDone(jot.id)}
      aria-label={t("shell.jot-row.completed")}
      aria-pressed={jot.done}
      title={jot.done ? t("shell.jot-row.mark-open") : t("shell.jot-row.mark-done")}
    >
      <span
        class={[
          "w-5 h-5 rounded-md border-2 grid place-items-center transition-colors",
          jot.done ? "bg-primary border-primary text-base-1" : "border-content-3",
        ]}
      >
        {#if jot.done}<IconCheck size={14} stroke={3} />{/if}
      </span>
    </button>

    <input
      bind:this={textEl}
      data-jot-text={jot.id}
      aria-label={t("shell.jot-row.text-aria")}
      value={jot.text}
      oninput={(e) => jotStore.edit(jot.id, e.currentTarget.value)}
      onkeydown={textKey}
      class={[
        "flex-1 min-w-0 h-9 px-2 rounded-lg bg-transparent text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-primary",
        jot.done && "line-through opacity-50",
      ]}
    />

    <div class="flex flex-row items-center shrink-0">
      <button
        type="button"
        class={[action, dueOpen || jot.due_at != null ? on : idle]}
        onclick={toggleDue}
        aria-label={jot.due_at != null ? t("shell.jot-row.due-change") : t("shell.jot-row.due-set")}
        aria-expanded={dueOpen}
        title={jot.due_at != null ? t("shell.jot-row.due-change") : t("shell.jot-row.due-set")}
      >
        <IconCalendar size={18} />
      </button>
      <button
        type="button"
        class={[action, idle]}
        onclick={onlink}
        aria-label={jot.page_ref ? t("shell.jot-row.page-change") : t("shell.jot-row.page-link")}
        title={jot.page_ref ? t("shell.jot-row.page-change") : t("shell.jot-row.page-link-title")}
      >
        <IconLink size={18} />
      </button>
      <button
        type="button"
        class={[action, "text-content-3 hover:text-destructive hover:bg-destructive/10"]}
        onclick={() => onremove(false)}
        aria-label={t("shell.jot-row.delete")}
        title={t("shell.jot-row.delete-title")}
      >
        <IconX size={18} />
      </button>
    </div>
  </div>

  <!-- Chips as tags are elsewhere (TagInput): tap opens, × removes. -->
  {#if jot.page_ref || jot.due_at != null}
    <div class="flex flex-row flex-wrap items-center gap-1.5 pl-11">
      {#if jot.page_ref}
        {@const ref = jot.page_ref}
        <span class={[chip, "bg-primary/15 text-primary"]}>
          <button
            type="button"
            class={chipLabel}
            onclick={() => openJotRef(ref)}
            title={t("shell.jot-row.open-page", { title: ref.note_title, page: ref.page_number })}
          >
            <IconLink size={14} class="shrink-0" />
            <span class="truncate max-w-52">{t("shell.jot-row.page-chip", { title: ref.note_title, page: ref.page_number })}</span>
          </button>
          <button
            type="button"
            class={[chipX, "hover:bg-primary/20"]}
            onclick={() => jotStore.update(jot.id, (j) => (j.page_ref = null))}
            title={t("shell.jot-row.page-remove")}
            aria-label={t("shell.jot-row.page-remove")}
          >
            <IconX size={14} />
          </button>
        </span>
      {/if}
      {#if jot.due_at != null}
        {@const due = jot.due_at}
        <span class={[chip, overdue ? "bg-warning/15 text-warning" : "bg-primary/15 text-primary"]}>
          <button
            type="button"
            class={chipLabel}
            onclick={toggleDue}
            aria-expanded={dueOpen}
            title={overdue ? t("shell.jot-row.due-overdue") : t("shell.jot-row.due-change")}
          >
            <IconCalendar size={14} class="shrink-0" />
            <span>{formatDueDate(due)}</span>
          </button>
          <button
            type="button"
            class={[chipX, overdue ? "hover:bg-warning/20" : "hover:bg-primary/20"]}
            onclick={() => jotStore.update(jot.id, (j) => (j.due_at = null))}
            title={t("shell.jot-row.due-remove")}
            aria-label={t("shell.jot-row.due-remove")}
          >
            <IconX size={14} />
          </button>
        </span>
      {/if}
    </div>
  {/if}

  {#if dueOpen}
    <div class="pl-11 pt-1 max-w-sm">
      <DatePicker
        label={t("shell.jot-row.due-label")}
        value={jot.due_at}
        bind:open={calendarOpen}
        onChange={(ms) => jotStore.update(jot.id, (j) => (j.due_at = ms))}
      />
    </div>
  {/if}
</div>

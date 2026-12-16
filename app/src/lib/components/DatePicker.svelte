<script lang="ts">
  import {
    IconCalendar,
    IconChevronDown,
    IconChevronLeft,
    IconChevronRight,
    IconX,
  } from "@tabler/icons-svelte";
  import { tick } from "svelte";
  import { slide } from "svelte/transition";
  import {
    firstWeekday,
    isSameDay,
    monthGrid,
    pageDateLabel,
    weekdayNames,
    withDay,
    withTime,
  } from "#lib/editor/pageDate.ts";
  import { gridArrowKey } from "#lib/util/gridNav.ts";
  import { t } from "#lib/i18n/index.svelte.ts";

  /*
   * A date and time picker in the app's own style. The webview's
   * `<input type="datetime-local">` looks different on every platform
   * (WebKitGTK shows no calendar at all) and its tiny segments are fiddly
   * with a pen. The calendar folds out below the field instead of floating,
   * so the dialog it sits in can never clip it. Each pick calls `onChange`
   * once, which the caller makes one undo step.
   */
  let {
    value,
    onChange,
    label = t("pages.date-picker.label"),
    open = $bindable(false),
  }: {
    /** Milliseconds since the epoch, or null/undefined for no date. */
    value: number | null | undefined;
    onChange: (ms: number | null) => void;
    label?: string;
    /** The calendar is folded out; a caller may open it straight away. */
    open?: boolean;
  } = $props();

  const id = $props.id();
  let toggle = $state<HTMLButtonElement>();
  let calendarEl = $state<HTMLDivElement>();

  /**
   * Folds the calendar out or in. Opened from the keyboard, focus goes to the
   * selected day, so the arrow keys work at once.
   */
  async function toggleOpen() {
    const fromKeyboard = toggle?.matches(":focus-visible") ?? false;
    open = !open;
    if (!open || !fromKeyboard) return;
    await tick();
    (calendarEl?.querySelector<HTMLElement>('[aria-pressed="true"]') ??
      calendarEl?.querySelector<HTMLElement>("[data-today]") ??
      calendarEl?.querySelector<HTMLElement>("[data-cell]"))?.focus();
  }

  /** Escape folds the calendar away and keeps the dialog around it open. */
  function calendarKey(e: KeyboardEvent) {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    open = false;
    toggle?.focus();
  }

  const weekStart = firstWeekday();
  const weekdays = weekdayNames(weekStart);
  const monthFormat = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" });
  const pad = (n: number) => String(n).padStart(2, "0");

  // The month on show follows the value; the arrows browse away from it.
  let year = $state(0);
  let month = $state(0);
  $effect.pre(() => {
    const d = value != null ? new Date(value) : new Date();
    year = d.getFullYear();
    month = d.getMonth();
  });
  const days = $derived(monthGrid(year, month, weekStart));
  const today = $derived(open ? Date.now() : 0);

  function shiftMonth(by: number) {
    const d = new Date(year, month + by, 1);
    year = d.getFullYear();
    month = d.getMonth();
  }

  // Time fields are drafts, applied on Enter or when the field is left.
  let hours = $state("");
  let minutes = $state("");
  function syncTime() {
    const d = value != null ? new Date(value) : null;
    hours = d ? pad(d.getHours()) : "";
    minutes = d ? pad(d.getMinutes()) : "";
  }
  $effect.pre(syncTime);

  function commitTime() {
    const h = Number(hours.trim());
    const m = Number(minutes.trim());
    if (value == null || !hours.trim() || !minutes.trim() || !Number.isFinite(h) || !Number.isFinite(m)) {
      syncTime();
      return;
    }
    const next = withTime(value, h, m);
    if (next !== value) onChange(next);
    // Unchanged (or clamped to the same value): the effect does not rerun,
    // so tidy "7" back to "07" here.
    else syncTime();
  }

  /** Enter applies, arrows step the draft (wrapping within `max`). */
  function timeKey(e: KeyboardEvent, which: "h" | "m") {
    if (e.key === "Enter") {
      // Inside a form (the jot dialog) Enter must not submit it.
      e.preventDefault();
      commitTime();
      return;
    }
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    const max = which === "h" ? 24 : 60;
    const cur = Number(which === "h" ? hours : minutes) || 0;
    const next = pad((cur + (e.key === "ArrowUp" ? 1 : -1) + max) % max);
    if (which === "h") hours = next;
    else minutes = next;
  }

  const field =
    "w-12 h-10 rounded-lg bg-base-3 text-center text-content-1 tabular-nums select-text focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-40";
  const iconBtn =
    "h-10 w-10 grid place-items-center rounded-lg text-content-2 hover:bg-overlay/30 hover:text-content-1 active:scale-90 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary";
</script>

<div class="flex flex-col gap-2">
  <div class="flex flex-row items-center gap-2">
    <button
      bind:this={toggle}
      type="button"
      class={[
        "flex-1 min-w-0 flex flex-row items-center gap-2 h-11 px-3 rounded-xl bg-base-2 border-2 transition-all active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary",
        open ? "border-primary" : "border-content-1/10 hover:bg-overlay/30",
      ]}
      aria-expanded={open}
      aria-controls="{id}-calendar"
      onclick={toggleOpen}
    >
      <IconCalendar size={18} class="shrink-0 text-content-3" />
      <span class="text-sm text-content-2 shrink-0">{label}</span>
      <span
        class={[
          "flex-1 min-w-0 truncate text-left text-sm tabular-nums",
          value != null ? "text-content-1" : "text-content-3",
        ]}
      >
        {pageDateLabel({ created_at: value ?? null }) ?? t("pages.date-picker.none")}
      </span>
      <IconChevronDown size={18} class="shrink-0 text-content-3 transition-transform {open ? 'rotate-180' : ''}" />
    </button>
    <button
      type="button"
      class="h-11 w-11 shrink-0 grid place-items-center rounded-xl border-2 border-content-1/10 bg-base-2 text-content-3 hover:text-content-1 hover:bg-overlay/30 active:scale-95 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-30 disabled:pointer-events-none"
      disabled={value == null}
      onclick={() => onChange(null)}
      title={t("pages.date-picker.remove")}
      aria-label={t("pages.date-picker.remove")}
    >
      <IconX size={18} />
    </button>
  </div>

  {#if open}
    <!-- Escape and the arrow keys are handled here; the controls are buttons, which need no key handler of their own. -->
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div
      bind:this={calendarEl}
      id="{id}-calendar"
      role="group"
      aria-label={t("pages.date-picker.calendar", { label })}
      transition:slide={{ duration: 150 }}
      class="flex flex-col gap-3 p-3 rounded-xl bg-base-2 border-2 border-content-1/10"
      onkeydown={calendarKey}
    >
      <div class="flex flex-row items-center justify-between">
        <button type="button" class={iconBtn} onclick={() => shiftMonth(-1)} title={t("pages.date-picker.previous-month")} aria-label={t("pages.date-picker.previous-month")}>
          <IconChevronLeft size={20} />
        </button>
        <span class="font-semibold text-content-1" aria-live="polite">
          {monthFormat.format(new Date(year, month, 1))}
        </span>
        <button type="button" class={iconBtn} onclick={() => shiftMonth(1)} title={t("pages.date-picker.next-month")} aria-label={t("pages.date-picker.next-month")}>
          <IconChevronRight size={20} />
        </button>
      </div>

      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="grid grid-cols-7 gap-1 text-center" onkeydown={gridArrowKey}>
        {#each weekdays as w (w)}
          <span class="text-xs font-semibold text-content-3 pb-1">{w}</span>
        {/each}
        {#each days as d (`${d.year}-${d.month}-${d.day}`)}
          {@const selected = isSameDay(value, d)}
          {@const isToday = isSameDay(today, d)}
          <button
            type="button"
            data-cell
            data-today={isToday ? "" : undefined}
            class={[
              "h-10 rounded-lg text-sm tabular-nums transition-all active:scale-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary",
              selected
                ? "bg-primary text-base-1 font-semibold"
                : d.inMonth
                  ? "text-content-1 hover:bg-overlay/30"
                  : "text-content-3/60 hover:bg-overlay/20",
              !selected && isToday && "ring-2 ring-inset ring-primary/60",
            ]}
            aria-pressed={selected}
            aria-label={new Date(d.year, d.month, d.day).toLocaleDateString(undefined, { dateStyle: "full" })}
            onclick={() => onChange(withDay(value, d.year, d.month, d.day))}
          >
            {d.day}
          </button>
        {/each}
      </div>

      <div class="flex flex-row items-center gap-2 pt-2 border-t-2 border-content-1/10">
        <span class="text-sm text-content-2">{t("pages.date-picker.time")}</span>
        <input
          class={field}
          inputmode="numeric"
          maxlength="2"
          aria-label={t("pages.date-picker.hours")}
          disabled={value == null}
          bind:value={hours}
          onblur={commitTime}
          onkeydown={(e) => timeKey(e, "h")}
        />
        <span class="text-content-3 font-semibold">:</span>
        <input
          class={field}
          inputmode="numeric"
          maxlength="2"
          aria-label={t("pages.date-picker.minutes")}
          disabled={value == null}
          bind:value={minutes}
          onblur={commitTime}
          onkeydown={(e) => timeKey(e, "m")}
        />
        <button
          type="button"
          class="ml-auto h-10 px-3 rounded-lg border-2 border-content-1/10 text-sm font-semibold text-content-2 hover:bg-overlay/30 hover:text-content-1 active:scale-95 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          onclick={() => onChange(Date.now())}
          title={t("pages.date-picker.now-title")}
        >
          {t("pages.date-picker.now")}
        </button>
      </div>
    </div>
  {/if}
</div>

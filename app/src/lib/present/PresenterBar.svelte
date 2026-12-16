<script lang="ts">
  import {
    IconBulb,
    IconClock,
    IconEyeOff,
    IconFocusCentered,
    IconPlayerStop,
    IconSnowflake,
    IconViewfinder,
  } from "@tabler/icons-svelte";
  import { t } from "#lib/i18n/index.svelte.ts";
  import { presenter } from "./presenter.svelte";

  /*
   * Shown in the editor while presenting, so it is always obvious that
   * people are watching, with the controls a presenter reaches for:
   * timer, Fit/Follow, Spotlight, Freeze, Blank, Stop.
   */
  const btn = (on: boolean) =>
    `w-10 h-10 rounded-xl grid place-items-center transition-all active:scale-95 ${
      on ? "bg-primary text-base-1" : "text-content-2 hover:bg-overlay/30 hover:text-content-1"
    }`;

  const timerText = $derived.by(() => {
    const s = presenter.elapsed;
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = s % 60;
    const pad = (v: number) => String(v).padStart(2, "0");
    return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
  });
</script>

{#if presenter.active}
  <div
    class="pointer-events-auto flex flex-row items-center gap-1 p-1 rounded-2xl bg-base-1/80 backdrop-blur-md shadow-lg border border-content-1/10"
    role="toolbar"
    aria-label={t("editor.presenter.controls")}
  >
    <span class="flex flex-row items-center gap-2 px-2 text-sm font-semibold">
      <span
        class={["w-2.5 h-2.5 rounded-full", presenter.blank || presenter.frozen ? "bg-warning" : "bg-destructive animate-pulse"]}
      ></span>
      {presenter.blank
        ? t("editor.presenter.status.blank")
        : presenter.frozen
          ? t("editor.presenter.status.frozen")
          : t("editor.presenter.status.live")}
      <span class="text-content-3 font-normal max-w-28 truncate" title={presenter.display}>{presenter.display}</span>
    </span>
    <button
      class={[
        "h-10 px-2.5 rounded-xl flex flex-row items-center gap-1.5 text-sm font-semibold tabular-nums transition-all active:scale-95",
        presenter.timerPaused
          ? "text-warning bg-warning/15"
          : "text-content-2 hover:bg-overlay/30 hover:text-content-1",
      ]}
      onclick={() => presenter.toggleTimer()}
      ondblclick={() => presenter.resetTimer()}
      oncontextmenu={(e) => {
        e.preventDefault();
        presenter.resetTimer();
      }}
      title={t("editor.presenter.timer.title")}
      aria-label={presenter.timerPaused
        ? t("editor.presenter.timer.paused", { time: timerText })
        : t("editor.presenter.timer", { time: timerText })}
    >
      <IconClock size={16} />
      <span>{timerText}</span>
    </button>
    <button
      class={btn(presenter.mode === "fit")}
      onclick={() => (presenter.mode = "fit")}
      title={t("editor.presenter.fit.title")}
      aria-label={t("editor.presenter.fit")}
      aria-pressed={presenter.mode === "fit"}
    >
      <IconFocusCentered size={18} />
    </button>
    <button
      class={btn(presenter.mode === "follow")}
      onclick={() => (presenter.mode = "follow")}
      title={t("editor.presenter.follow.title")}
      aria-label={t("editor.presenter.follow")}
      aria-pressed={presenter.mode === "follow"}
    >
      <IconViewfinder size={18} />
    </button>
    <button
      class={btn(presenter.spotlight)}
      onclick={() => (presenter.spotlight = !presenter.spotlight)}
      title={t("editor.presenter.spotlight.title")}
      aria-label={t("editor.presenter.spotlight")}
      aria-pressed={presenter.spotlight}
    >
      <IconBulb size={18} />
    </button>
    <button
      class={btn(presenter.frozen)}
      onclick={() => (presenter.frozen = !presenter.frozen)}
      title={t("editor.presenter.freeze.title")}
      aria-label={t("editor.presenter.freeze")}
      aria-pressed={presenter.frozen}
    >
      <IconSnowflake size={18} />
    </button>
    <button
      class={btn(presenter.blank)}
      onclick={() => (presenter.blank = !presenter.blank)}
      title={t("editor.presenter.blank.title")}
      aria-label={t("editor.presenter.blank")}
      aria-pressed={presenter.blank}
    >
      <IconEyeOff size={18} />
    </button>
    <button
      class="w-10 h-10 rounded-xl grid place-items-center text-destructive hover:bg-destructive hover:text-destructive-content transition-all active:scale-95"
      onclick={() => presenter.stop()}
      title={t("editor.presenter.stop.title")}
      aria-label={t("editor.presenter.stop")}
    >
      <IconPlayerStop size={18} />
    </button>
  </div>
{/if}

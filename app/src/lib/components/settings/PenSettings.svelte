<script lang="ts">
  import { IconPencil } from "@tabler/icons-svelte";
  import Switch from "#lib/components/Switch.svelte";
  import type { MessageKey } from "#lib/i18n/en.ts";
  import { searchTerms } from "#lib/i18n/searchTerms.ts";
  import { t } from "#lib/i18n/index.svelte.ts";
  import { matchesSetting } from "#lib/library/settingsSearch.ts";
  import { settingsStore, updateSettings } from "#lib/state/settingsStore.svelte.ts";
  import { PRESSURE_THINNING, pressurePreview } from "#lib/editor/pressure.ts";
  import { inputToPath } from "#lib/editor/svg.ts";
  import { twoToolsPair } from "#lib/editor/penButtons.ts";
  import { SWITCHABLE_TOOLS, toolDef, type Tool } from "#lib/editor/tools/registry.ts";
  import type { BarrelButton, BarrelDoublePress, PenPressure } from "#lib/tauri/bindings.ts";

  let {
    query = "",
    hasMatch = $bindable(true),
  }: {
    query?: string;
    hasMatch?: boolean;
  } = $props();

  // The options hold catalogue keys, read with `t` where they are shown.
  const PRESSURE_OPTIONS: { id: PenPressure; label: MessageKey }[] = [
    { id: "off", label: "settings.option.off" },
    { id: "light", label: "settings.option.light" },
    { id: "strong", label: "settings.option.strong" },
  ];
  const BARREL_OPTIONS: { id: BarrelButton; label: MessageKey; hint: MessageKey }[] = [
    { id: "lasso", label: "settings.pen.side-button.lasso", hint: "settings.pen.side-button.lasso.hint" },
    { id: "eraser", label: "settings.pen.side-button.eraser", hint: "settings.pen.side-button.eraser.hint" },
    {
      id: "highlighter",
      label: "settings.pen.side-button.highlighter",
      hint: "settings.pen.side-button.highlighter.hint",
    },
  ];
  const BARREL_DOUBLE_OPTIONS: { id: BarrelDoublePress; label: MessageKey; hint: MessageKey }[] = [
    { id: "last_tool", label: "settings.pen.double.last-tool", hint: "settings.pen.double.last-tool.hint" },
    { id: "two_tools", label: "settings.pen.double.two-tools", hint: "settings.pen.double.two-tools.hint" },
    { id: "cycle_presets", label: "settings.pen.double.cycle", hint: "settings.pen.double.cycle.hint" },
    { id: "undo", label: "settings.pen.double.undo", hint: "settings.pen.double.undo.hint" },
    { id: "focus_mode", label: "settings.pen.double.focus", hint: "settings.pen.double.focus.hint" },
    { id: "off", label: "settings.pen.double.off", hint: "settings.pen.double.off.hint" },
  ];
  /** The two pickers of the "Two tools" double-press; each writes its own setting. */
  const TWO_TOOL_PICKERS: { label: MessageKey; value: () => string; set: (id: Tool) => void }[] = [
    {
      label: "settings.pen.two-tools.first",
      value: () => settingsStore.store.barrel_tool_a,
      set: (id) => updateSettings({ barrel_tool_a: id }),
    },
    {
      label: "settings.pen.two-tools.second",
      value: () => settingsStore.store.barrel_tool_b,
      set: (id) => updateSettings({ barrel_tool_b: id }),
    },
  ];

  /** The hint of the option with this id, or "" for an id no option has. */
  function hintFor(options: { id: string; hint: MessageKey }[], id: string): string {
    const hint = options.find((o) => o.id === id)?.hint;
    return hint ? t(hint) : "";
  }

  // The same tool twice, after the fallback an unknown id gets: a double-press then does nothing.
  const sameTwoTools = $derived.by(() => {
    const [first, second] = twoToolsPair(
      settingsStore.store.barrel_tool_a,
      settingsStore.store.barrel_tool_b,
      SWITCHABLE_TOOLS,
    );
    return first === second;
  });
  const PREVIEW_W = 240;
  const PREVIEW_H = 48;
  const previewPoints = pressurePreview(PREVIEW_W, PREVIEW_H);

  // Search matches the English and the current-language text (`searchTerms`).
  const showStylus = $derived(
    matchesSetting(
      query,
      ...searchTerms("settings.category.pen", "settings.pen.stylus.label", "settings.pen.stylus.description"),
      ...searchTerms("settings.pen.side-button"),
      ...BARREL_OPTIONS.flatMap((o) => searchTerms(o.label, o.hint)),
      ...searchTerms("settings.pen.double.label"),
      ...BARREL_DOUBLE_OPTIONS.flatMap((o) => searchTerms(o.label, o.hint)),
    ),
  );
  const showPressure = $derived(
    matchesSetting(
      query,
      ...searchTerms("settings.category.pen", "settings.pen.pressure.label", "settings.pen.pressure.description"),
      ...PRESSURE_OPTIONS.flatMap((o) => searchTerms(o.label)),
    ),
  );
  const showTouchDraw = $derived(
    matchesSetting(
      query,
      ...searchTerms("settings.category.pen", "settings.pen.touch.label", "settings.pen.touch.description"),
    ),
  );
  const showShiftScroll = $derived(
    matchesSetting(
      query,
      ...searchTerms("settings.category.pen", "settings.pen.shift.label", "settings.pen.shift.description"),
    ),
  );

  const visible = $derived(showStylus || showPressure || showTouchDraw || showShiftScroll);
  $effect(() => {
    hasMatch = visible;
  });
</script>

{#if visible}
  <section id="pen" class="scroll-mt-4 flex flex-col gap-4 p-4 rounded-xl bg-base-2">
    <h3 class="text-xl flex flex-row gap-2 items-center font-semibold">
      <IconPencil /> {t("settings.category.pen")}
    </h3>
    <div class="flex gap-4 flex-col">
      {#if showStylus}
        <Switch
          id="stylus-tool-switch"
          label={t("settings.pen.stylus.label")}
          description={t("settings.pen.stylus.description")}
          checked={!settingsStore.store.disable_tool_switch}
          onChange={(v) => updateSettings({ disable_tool_switch: !v })}
        />
        <div
          class={[
            "flex flex-col gap-2 pl-14 transition-opacity",
            settingsStore.store.disable_tool_switch && "opacity-40 pointer-events-none",
          ]}
        >
          <span class="text-sm text-content-2">{t("settings.pen.side-button")}</span>
          <div class="flex flex-row flex-wrap gap-1 p-1 rounded-xl bg-base-3 w-fit" role="radiogroup" aria-label={t("settings.pen.side-button")}>
            {#each BARREL_OPTIONS as o (o.id)}
              {@const active = settingsStore.store.barrel_button === o.id}
              <button
                class={[
                  "px-4 h-10 rounded-lg font-semibold transition-all active:scale-95",
                  active ? "bg-primary text-base-1" : "text-content-2 hover:bg-overlay/30 hover:text-content-1",
                ]}
                role="radio"
                aria-checked={active}
                title={t(o.hint)}
                onclick={() => updateSettings({ barrel_button: o.id })}
              >
                {t(o.label)}
              </button>
            {/each}
          </div>
          <span class="text-sm text-content-3">
            {hintFor(BARREL_OPTIONS, settingsStore.store.barrel_button)}
          </span>
          <span class="text-sm text-content-2 mt-2">{t("settings.pen.double.label")}</span>
          <span class="text-xs text-content-3">
            {t("settings.pen.double.hint")}
          </span>
          <div class="flex flex-row flex-wrap gap-1 p-1 rounded-xl bg-base-3 w-fit" role="radiogroup" aria-label={t("settings.pen.double.label")}>
            {#each BARREL_DOUBLE_OPTIONS as o (o.id)}
              {@const active = settingsStore.store.barrel_double_press === o.id}
              <button
                class={[
                  "px-3.5 h-10 rounded-lg font-semibold transition-all active:scale-95",
                  active ? "bg-primary text-base-1" : "text-content-2 hover:bg-overlay/30 hover:text-content-1",
                ]}
                role="radio"
                aria-checked={active}
                title={t(o.hint)}
                onclick={() => updateSettings({ barrel_double_press: o.id })}
              >
                {t(o.label)}
              </button>
            {/each}
          </div>
          <span class="text-sm text-content-3">
            {hintFor(BARREL_DOUBLE_OPTIONS, settingsStore.store.barrel_double_press)}
          </span>
          {#if settingsStore.store.barrel_double_press === "two_tools"}
            {#each TWO_TOOL_PICKERS as picker (picker.label)}
              <span class="text-sm text-content-2 mt-2">{t(picker.label)}</span>
              <div
                class="flex flex-row flex-wrap gap-1 p-1 rounded-xl bg-base-3 w-fit"
                role="radiogroup"
                aria-label={t(picker.label)}
              >
                {#each SWITCHABLE_TOOLS as id (id)}
                  {@const def = toolDef(id)}
                  {@const Icon = def.icon}
                  {@const active = picker.value() === id}
                  <button
                    class={[
                      "flex flex-row items-center gap-1.5 px-3 h-10 rounded-lg font-semibold transition-all active:scale-95",
                      active ? "bg-primary text-base-1" : "text-content-2 hover:bg-overlay/30 hover:text-content-1",
                    ]}
                    role="radio"
                    aria-checked={active}
                    onclick={() => picker.set(id)}
                  >
                    <Icon size={18} />
                    {def.label}
                  </button>
                {/each}
              </div>
            {/each}
            <span class="text-xs text-content-3">
              {#if sameTwoTools}
                {t("settings.pen.two-tools.same")}
              {:else}
                {t("settings.pen.two-tools.swap")}
              {/if}
            </span>
          {/if}
        </div>
      {/if}
      {#if showPressure}
        <div class="flex flex-col gap-2">
          <div class="flex flex-col">
            <span class="font-semibold">{t("settings.pen.pressure.label")}</span>
            <span class="text-sm text-content-2">
              {t("settings.pen.pressure.description")}
            </span>
          </div>
          <div class="flex flex-row flex-wrap items-center gap-3">
            <div class="flex flex-row gap-1 p-1 rounded-xl bg-base-3" role="radiogroup" aria-label={t("settings.pen.pressure.label")}>
              {#each PRESSURE_OPTIONS as o (o.id)}
                {@const active = settingsStore.store.pen_pressure === o.id}
                <button
                  class={[
                    "px-4 h-10 rounded-lg font-semibold transition-all active:scale-95",
                    active ? "bg-primary text-base-1" : "text-content-2 hover:bg-overlay/30 hover:text-content-1",
                  ]}
                  role="radio"
                  aria-checked={active}
                  onclick={() => updateSettings({ pen_pressure: o.id })}
                >
                  {t(o.label)}
                </button>
              {/each}
            </div>
            <svg
              viewBox="0 0 {PREVIEW_W} {PREVIEW_H}"
              class="h-12 w-60 rounded-lg bg-content-1 text-base-3"
              aria-label={t("settings.pen.pressure.preview")}
              role="img"
            >
              <path
                d={inputToPath(previewPoints, 6, false, PRESSURE_THINNING[settingsStore.store.pen_pressure])}
                fill="currentColor"
              />
            </svg>
          </div>
        </div>
      {/if}
      {#if showTouchDraw}
        <Switch
          id="touch-draw"
          label={t("settings.pen.touch.label")}
          description={t("settings.pen.touch.description")}
          checked={settingsStore.store.touch_draw}
          onChange={(v) => updateSettings({ touch_draw: v })}
        />
      {/if}
      {#if showShiftScroll}
        <Switch
          id="shift-swaps-scroll-axes"
          label={t("settings.pen.shift.label")}
          description={t("settings.pen.shift.description")}
          checked={settingsStore.store.shift_swaps_scroll_axes}
          onChange={(v) => updateSettings({ shift_swaps_scroll_axes: v })}
        />
      {/if}
    </div>
  </section>
{/if}

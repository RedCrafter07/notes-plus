<script lang="ts">
  import { events, type Unlisten } from "#lib/platform/index.ts";
  import { importers } from "#lib/plugins/importers.svelte.ts";
  import { t } from "#lib/i18n/index.svelte.ts";
  import { cubicOut } from "svelte/easing";
  import { fade, scale } from "svelte/transition";

  import { page } from "$app/state";

  let notebooks = $state(0);
  let attachments = $state(0);
  let others = $state(0);
  const count = $derived(notebooks + attachments + others);
  const inEditor = $derived(page.route.id?.startsWith("/edit") ?? false);
  /** What dropping will do, e.g. "Drop to add 2 images or PDFs and open 1 notebook". */
  const label = $derived.by(() => {
    const parts = [];
    if (attachments)
      parts.push(inEditor ? t("shell.drop.add", { n: attachments }) : t("shell.drop.add-needs-notebook"));
    if (notebooks) parts.push(t("shell.drop.open", { n: notebooks }));
    // Files of other apps, which a plugin's importer may open (`importers`).
    if (others) parts.push(t("shell.drop.import", { n: others }));
    return t("shell.drop.label", { what: parts.join(t("shell.drop.join")) });
  });

  $effect(() => {
    let unlisten: Unlisten;

    (async () => {
      unlisten = await events.dragDropFileEvent((payload) => {
        notebooks = payload.notebooks;
        attachments = payload.attachments;
        // Without an importer there is nothing to offer for them.
        others = importers.items.length ? payload.others : 0;
      });
    })();

    return () => {
      unlisten?.();
    };
  });
</script>

{#if count > 0}
  <div
    transition:fade={{ duration: 150 }}
    class="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-base-3/70 backdrop-blur-sm"
  >
    <svg
      class="absolute inset-0 h-full w-full"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
    >
      <rect
        x="0"
        y="0"
        width="100"
        height="100"
        fill="none"
        stroke="var(--color-primary)"
        stroke-width="8"
        stroke-dasharray="12 12"
        vector-effect="non-scaling-stroke"
        class="animate-ants"
      />
    </svg>
    <p
      class="text-2xl font-bold"
      in:scale={{ duration: 200, start: 0.9, easing: cubicOut }}
    >
      {label}
    </p>
  </div>
{/if}

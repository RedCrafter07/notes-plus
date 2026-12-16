<script lang="ts">
  import { collabManager } from "#lib/collab/collabManager.svelte.ts";
  import { contentManager } from "#lib/state/contentManager.svelte.ts";
  import { contextMenu } from "#lib/state/contextMenu.svelte.ts";
  import { tabManager } from "#lib/state/tabManager.svelte.ts";
  import { followLink, linkContext } from "#lib/util/notes.svelte.ts";
  import { IconLink } from "@tabler/icons-svelte";
  import { t } from "#lib/i18n/index.svelte.ts";
  import { canvasManager } from "./state/canvasManager.svelte";
  import { mathEditor } from "./state/mathEditor.svelte";
  import { textEditor } from "./state/textEditor.svelte";
  import { plainPage } from "./plain.svelte";
  import { editableBlockIds, linkGroups, linkTitle, type LinkGroup } from "./links";
  import { badgeBox, badgeMenu, badgeMode, INK_COOLDOWN_MS, onView, outlineBox } from "./linkBadges";
  import { linkGroupItems } from "./linkActions";

  /*
   * One button per link group, just outside the group's top-left corner, so a
   * pen can follow a link without drawing. It sits in the canvas element with
   * `data-ui`, so the canvas ignores presses on it. Positions and the menu's
   * choices are in linkBadges.ts; the editor route mounts this.
   */

  const viewOnly = $derived(collabManager.isViewOnlyTab(tabManager.tab));
  const groups = $derived(linkGroups(plainPage(contentManager.page).layers));
  const toScreen = (p: { x: number; y: number }) => canvasManager.translateToAbsolute(p);

  // Only the buttons on the screen are mounted: a page can carry hundreds of links.
  const badges = $derived(
    groups
      .map((group) => ({ group, box: badgeBox(group.bounds, toScreen) }))
      .filter(({ box }) => onView(box, canvasManager.width, canvasManager.height)),
  );

  // Like PageRail: the buttons fade while a pen or mouse draws, and for a
  // moment after, so a stroke that starts near one cannot press it.
  let cooling = $state(false);
  $effect(() => {
    if (canvasManager.gesture) {
      cooling = true;
      return;
    }
    if (!cooling) return;
    const timer = setTimeout(() => {
      cooling = false;
    }, INK_COOLDOWN_MS);
    return () => clearTimeout(timer);
  });
  const mode = $derived(
    badgeMode({
      editing: !!textEditor.draft || !!mathEditor.draft,
      gesture: canvasManager.gesture,
      cooling,
    }),
  );

  /** The group whose button is hovered (a pen or mouse) or keyboard-focused; its bounds are outlined. */
  let active = $state<string>();
  $effect(() => {
    if (mode !== "active") active = undefined;
  });

  // The current titles of the targets, so a renamed note shows its new name.
  const ctx = $derived(linkContext());
  const titleOf = (g: LinkGroup) => linkTitle(g.link, ctx);

  const menuFor = (g: LinkGroup) => ({
    items: linkGroupItems(g, badgeMenu(viewOnly, editableBlockIds(g).length > 0)),
    title: titleOf(g),
  });
</script>

{#if mode !== "hidden"}
  <div data-ui="true" class="absolute top-0 left-0 w-full h-full pointer-events-none">
    {#each badges as { group: g, box } (g.id)}
      {#if mode === "active" && active === g.id}
        {@const o = outlineBox(g.bounds, toScreen)}
        <div
          class="absolute border border-dashed border-content-2/50 rounded-lg pointer-events-none"
          style="left: {o.left}px; top: {o.top}px; width: {o.width}px; height: {o.height}px;"
        ></div>
      {/if}
      <button
        type="button"
        inert={mode === "inert"}
        class={[
          "absolute w-9 h-9 grid place-items-center rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-all active:scale-90",
          mode === "inert" ? "opacity-30 pointer-events-none" : "pointer-events-auto",
        ]}
        style="left: {box.left}px; top: {box.top}px;"
        onclick={() => followLink(g.link)}
        onpointerenter={(e) => {
          if (e.pointerType !== "touch") active = g.id;
        }}
        onpointerleave={() => {
          if (active === g.id) active = undefined;
        }}
        onfocus={(e) => {
          if (e.currentTarget.matches(":focus-visible")) active = g.id;
        }}
        onblur={() => {
          if (active === g.id) active = undefined;
        }}
        use:contextMenu={() => menuFor(g)}
        aria-label={t("editor.link-badge.open", { title: titleOf(g) })}
        title={t("editor.link-badge.open", { title: titleOf(g) })}
      >
        <span
          class="w-7 h-7 grid place-items-center rounded-lg bg-base-1/80 backdrop-blur-md border border-content-1/10 shadow text-primary"
        >
          <IconLink size={16} />
        </span>
      </button>
    {/each}
  </div>
{/if}

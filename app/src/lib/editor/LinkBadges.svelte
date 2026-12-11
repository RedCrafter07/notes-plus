<script lang="ts">
  import { LINK_PAGE_PICKER } from "#lib/components/LinkPicker.svelte";
  import { collabManager } from "#lib/collab/collabManager.svelte.ts";
  import { contentManager } from "#lib/state/contentManager.svelte.ts";
  import { contextMenu, type MenuItem } from "#lib/state/contextMenu.svelte.ts";
  import { overlayManager } from "#lib/state/overlayManager.svelte.ts";
  import { tabManager } from "#lib/state/tabManager.svelte.ts";
  import { followLink, removeLinkGroup } from "#lib/util/notes.svelte.ts";
  import { IconExternalLink, IconLasso, IconLink, IconLinkOff } from "@tabler/icons-svelte";
  import { canvasManager } from "./state/canvasManager.svelte";
  import { lassoManager } from "./state/lassoManager.svelte";
  import { mathEditor } from "./state/mathEditor.svelte";
  import { textEditor } from "./state/textEditor.svelte";
  import { plainPage } from "./plain.svelte";
  import { linkGroups, type LinkGroup } from "./links";
  import { badgeBox, badgeMenu, badgeMode, INK_COOLDOWN_MS, onView, outlineBox, type BadgeAction } from "./linkBadges";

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

  /** Selects a group's ink with the lasso, so its menu can act on it. */
  function selectGroup(g: LinkGroup) {
    canvasManager.tool = "lasso";
    lassoManager.selectBlocks(g.blocks.map((b) => b.blockId));
  }

  const ITEMS: Record<BadgeAction, (g: LinkGroup) => MenuItem> = {
    open: (g) => ({ label: "Open", icon: IconExternalLink, onSelect: () => followLink(g.link) }),
    change: (g) => ({
      label: "Change link…",
      icon: IconLink,
      onSelect: () => {
        selectGroup(g);
        overlayManager.push(LINK_PAGE_PICKER);
      },
    }),
    select: (g) => ({ label: "Select ink", icon: IconLasso, onSelect: () => selectGroup(g) }),
    remove: (g) => ({ label: "Remove link", icon: IconLinkOff, onSelect: () => removeLinkGroup(g.id) }),
  };

  const menuFor = (g: LinkGroup) => ({
    items: badgeMenu(viewOnly).map((action) => ITEMS[action](g)),
    title: g.link.label,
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
        aria-label="Open link: {g.link.label}"
        title="Open link: {g.link.label}"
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

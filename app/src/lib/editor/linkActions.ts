import { LINK_PAGE_PICKER } from "#lib/components/LinkPicker.svelte";
import type { MenuItem } from "#lib/state/contextMenu.svelte.ts";
import { overlayManager } from "#lib/state/overlayManager.svelte.ts";
import { followLink, removeLinkGroup } from "#lib/util/notes.svelte.ts";
import { IconExternalLink, IconLasso, IconLink, IconLinkOff } from "@tabler/icons-svelte";
import { canvasManager } from "./state/canvasManager.svelte";
import { lassoManager } from "./state/lassoManager.svelte";
import { editableBlockIds, type LinkGroup } from "./links";
import type { BadgeAction } from "./linkBadges";

/*
 * The menu actions of a link group, shared by the link buttons on the page
 * (LinkBadges.svelte) and the Links panel, so both offer the same choices in
 * the same words.
 */

/**
 * Selects a group's ink with the lasso, so the group's menu can act on it.
 * Ink on locked layers stays out of the selection.
 */
export function selectLinkGroup(g: LinkGroup) {
  canvasManager.tool = "lasso";
  lassoManager.selectBlocks(editableBlockIds(g));
}

const ITEMS: Record<BadgeAction, (g: LinkGroup) => MenuItem> = {
  open: (g) => ({ label: "Open", icon: IconExternalLink, onSelect: () => followLink(g.link) }),
  change: (g) => ({
    label: "Change link…",
    icon: IconLink,
    onSelect: () => {
      selectLinkGroup(g);
      overlayManager.push(LINK_PAGE_PICKER);
    },
  }),
  select: (g) => ({ label: "Select ink", icon: IconLasso, onSelect: () => selectLinkGroup(g) }),
  remove: (g) => ({ label: "Remove link", icon: IconLinkOff, onSelect: () => removeLinkGroup(g.id) }),
};

/** The menu items for group `g`, for `actions` in the order given. */
export function linkGroupItems(g: LinkGroup, actions: BadgeAction[]): MenuItem[] {
  return actions.map((a) => ITEMS[a](g));
}

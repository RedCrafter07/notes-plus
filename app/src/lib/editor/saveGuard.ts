import type { Page } from "#lib/tauri/bindings.ts";
import { uniqueIds } from "./savedPages";

/*
 * Dev-time check on incremental saves. The change detector (`savedPages.ts`)
 * decides which pages a save may copy from the old file; a page it reports
 * unchanged that now serializes differently would be lost silently. So this
 * keeps each saved page's full JSON, blocks included, and reports a page that
 * was not marked dirty but differs from that JSON. Unlike the detector, it
 * also sees a block changed in place.
 *
 * Callers pass the snapshot that a save sends (plain data): JSON through the
 * live proxies is slow. A page id that is repeated is skipped, because the
 * detector always writes those.
 */

export interface SaveGuard {
  /** Remembers `pages` as the saved state, the baseline the next `check` compares with. */
  record(pages: readonly Page[]): void;
  /**
   * The ids of pages not in `dirtyIds` whose JSON differs from the baseline.
   * A page with no baseline entry is not reported.
   */
  check(pages: readonly Page[], dirtyIds: ReadonlySet<string>): string[];
}

export function createSaveGuard(baseline: readonly Page[] = []): SaveGuard {
  let saved = new Map<string, string>();
  const record = (pages: readonly Page[]) => {
    saved = jsonOf(pages, uniqueIds(pages));
  };
  record(baseline);

  return {
    record,
    check(pages, dirtyIds) {
      const unique = uniqueIds(pages);
      const out: string[] = [];
      for (const page of pages) {
        if (!unique.has(page.id) || dirtyIds.has(page.id)) continue;
        const was = saved.get(page.id);
        if (was !== undefined && was !== JSON.stringify(page)) out.push(page.id);
      }
      return out;
    },
  };
}

function jsonOf(pages: readonly Page[], unique: ReadonlySet<string>): Map<string, string> {
  const out = new Map<string, string>();
  for (const page of pages) if (unique.has(page.id)) out.set(page.id, JSON.stringify(page));
  return out;
}

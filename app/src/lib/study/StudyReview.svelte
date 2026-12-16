<script lang="ts">
  import { untrack } from "svelte";
  import Overlay from "../components/Overlay.svelte";
  import { plainPage } from "#lib/editor/plain.svelte.ts";
  import { contentManager } from "#lib/state/contentManager.svelte.ts";
  import { overlayManager } from "#lib/state/overlayManager.svelte.ts";
  import { tabManager } from "#lib/state/tabManager.svelte.ts";
  import CardImage from "./CardImage.svelte";
  import { cardPicture } from "./cardPicture";
  import { cardArea, collectCards, dueCards, type DeckCard, type DeckScope } from "./deck";
  import { gradeBlockedBy, gradeCard } from "./grading";
  import { formatDue, nextDue, type Answer } from "./leitner";
  import { STUDY_REVIEW } from "./notebookTape";
  import { t } from "#lib/i18n/index.svelte.ts";
  import type { MessageKey } from "#lib/i18n/en.ts";

  /*
   * Reviews the notebook's flashcards (every tape is one): show the answer,
   * then grade it. Keys: Space or Enter shows, 1 is Again, 2 is Got it.
   * Escape closes it through the global command. Progress is kept in the
   * note's state (see `grading.ts`), so the window that owns the note saves it.
   */

  const SCOPES: [DeckScope, MessageKey][] = [
    ["page", "pages.study.scope.page"],
    ["section", "pages.study.scope.section"],
    ["notebook", "pages.study.scope.notebook"],
  ];

  const primary =
    "h-10 px-4 rounded-xl bg-primary text-base-1 font-semibold active:scale-95 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-45 disabled:cursor-not-allowed";
  const secondary =
    "h-10 px-3 rounded-xl text-content-2 hover:bg-overlay/30 hover:text-content-1 active:scale-95 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-45 disabled:cursor-not-allowed";

  const visible = $derived(overlayManager.open === STUDY_REVIEW);
  let scope = $state<DeckScope>("notebook");

  // The deck as the pages are now, read when the review opens or its scope changes.
  // No tab (it closed while the review was open): no cards, rather than a read of a missing note.
  const deck = $derived(
    visible && tabManager.tab ? collectCards(contentManager.pages.map(plainPage), scope, contentManager.currentPage) : [],
  );

  // This session: the due cards in deck order, a card again at the end once when "Again".
  let queue = $state.raw<DeckCard[]>([]);
  let at = $state(0);
  let shown = $state(false);
  let now = $state(0);
  let requeued = new Set<string>();

  $effect(() => {
    if (!visible) return;
    const cards = deck;
    untrack(() => {
      now = Date.now();
      queue = dueCards(cards, tabManager.tab?.note.state.cards, now);
      at = 0;
      shown = false;
      requeued = new Set();
    });
  });

  const card = $derived(queue[at]);
  const blocked = $derived(gradeBlockedBy(tabManager.tab));
  const position = $derived(queue.length === 0 ? "" : t("pages.study.position", { current: Math.min(at + 1, queue.length), total: queue.length }));
  const area = $derived(card ? cardArea(card.page, card.tape) : undefined);

  /** When the next card is due, for the "all caught up" line. Re-read after each grade. */
  const nextText = $derived.by(() => {
    const progress = tabManager.tab?.note.state.cards;
    const clock = Date.now();
    const due = nextDue(
      deck.map((c) => progress?.[c.cardId]),
      clock,
    );
    return due === null ? "" : formatDue(due, clock);
  });

  // The next card's front and this card's back are drawn ahead, so the reveal is at once.
  $effect(() => {
    if (!visible || !card) return;
    const next = queue[at + 1];
    void cardPicture(card, "back", contentManager.assets);
    if (next) void cardPicture(next, "front", contentManager.assets);
  });

  function show() {
    if (card && !shown) shown = true;
  }

  function answer(a: Answer) {
    const tab = tabManager.tab;
    if (!card || !shown || !tab) return;
    if (!gradeCard(tab, card.cardId, a, Date.now())) return;
    if (a === "again" && !requeued.has(card.cardId)) {
      requeued.add(card.cardId);
      queue = [...queue, card];
    }
    at++;
    shown = false;
  }

  function goToPage() {
    if (!card) return;
    contentManager.currentPage = card.pageIndex;
    close();
  }

  function close() {
    if (overlayManager.open === STUDY_REVIEW) overlayManager.close();
  }

  function onKey(e: KeyboardEvent) {
    if (!visible) return;
    const target = e.target as HTMLElement | null;
    // Typing, and the buttons (Enter and Space already click them), keep their keys.
    if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "BUTTON")) return;
    if ((e.key === " " || e.key === "Enter") && card && !shown) {
      e.preventDefault();
      e.stopPropagation();
      show();
    } else if (shown && (e.key === "1" || e.key === "2")) {
      e.preventDefault();
      e.stopPropagation();
      answer(e.key === "1" ? "again" : "got-it");
    }
  }
</script>

<svelte:window onkeydowncapture={onKey} />

<Overlay title={t("pages.study.title")} closeCb={close} {visible}>
  <div class="shrink-0 flex flex-wrap items-center gap-2">
    <div class="flex gap-1" role="group" aria-label={t("pages.study.scope-label")}>
      {#each SCOPES as [value, label] (value)}
        <button
          class={[
            "h-8 px-2.5 rounded-lg text-sm font-semibold transition-all active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary",
            scope === value ? "bg-primary/15 text-primary" : "text-content-2 hover:bg-overlay/30 hover:text-content-1",
          ]}
          aria-pressed={scope === value}
          onclick={() => (scope = value)}
        >
          {t(label)}
        </button>
      {/each}
    </div>
    <span class="ml-auto text-sm text-content-2 tabular-nums">{position}</span>
  </div>

  {#if blocked}
    <p class="shrink-0 text-sm text-content-2">{blocked}</p>
  {/if}

  {#if deck.length === 0}
    <p class="text-sm text-content-2">
      {t("pages.study.empty")}
    </p>
  {:else if !card || !area}
    <p class="text-sm text-content-2">{t("pages.study.caught-up")}{nextText ? ` ${t("pages.study.next-due", { when: nextText })}` : ""}</p>
  {:else}
    <!-- The card takes the dialog's spare height (at most 55vh), so the grading buttons stay in view. -->
    <button
      type="button"
      class="flex-1 min-h-0 max-h-[55vh] w-full rounded-xl bg-base-3 p-2 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      onclick={show}
      disabled={shown}
      aria-label={shown ? t("pages.study.answer-label") : t("pages.study.show")}
    >
      <div class="flex h-full w-full items-center justify-center [container-type:size]">
        <CardImage {card} side={shown ? "back" : "front"} />
      </div>
    </button>

    <div class="shrink-0 flex flex-wrap items-center gap-2">
      {#if shown}
        <button class={secondary} onclick={() => answer("again")} disabled={!!blocked} title={blocked ?? t("pages.study.again-title")}>
          {t("pages.study.again")}
        </button>
        <button class={primary} onclick={() => answer("got-it")} disabled={!!blocked} title={blocked ?? t("pages.study.got-it-title")}>
          {t("pages.study.got-it")}
        </button>
      {:else}
        <button class={primary} onclick={show} title={t("pages.study.show-title")}>{t("pages.study.show")}</button>
      {/if}
      <button class={secondary} onclick={goToPage} title={t("pages.study.go-title")}>{t("pages.study.go")}</button>
    </div>
  {/if}
</Overlay>

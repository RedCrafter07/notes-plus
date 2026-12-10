/*
 * Leitner flashcard scheduling: five boxes, and each box is reviewed less
 * often than the one before. Pure on purpose: the caller passes the clock
 * (epoch ms) and stores what comes back.
 *
 * A card is due on a calendar day. `due` is local midnight of that day, so a
 * day with a DST change is still one day, not 23 or 25 hours of ms.
 */

/** What one card's progress holds. Stored per card by the caller. */
export interface CardProgress {
  /** Box 1 to 5: 1 is reviewed tomorrow, 5 every 30 days. */
  level: number;
  /** Epoch ms of local midnight on the day the card is next due. */
  due: number;
}

export type Answer = "again" | "got-it";

/** Days until the next review, by box (index = level - 1). */
export const INTERVAL_DAYS: readonly number[] = [1, 3, 7, 14, 30];

const MAX_LEVEL = INTERVAL_DAYS.length;
const DAY_MS = 86_400_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Local midnight at the start of the day `ms` falls on. */
export function startOfDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/**
 * `n` calendar days after `ms`, at the same local time. Adding `n * DAY_MS`
 * would land an hour off on the day the clocks change.
 */
export function addDays(ms: number, n: number): number {
  const d = new Date(ms);
  d.setDate(d.getDate() + n);
  return d.getTime();
}

/**
 * The progress if it is usable. Anything else (a missing box, a box outside
 * 1 to 5, a NaN due) counts as a new card, so a damaged record is relearned
 * rather than thrown.
 */
function usable(progress: CardProgress | undefined): CardProgress | undefined {
  if (!progress) return undefined;
  const { level, due } = progress;
  if (!Number.isInteger(level) || level < 1 || level > MAX_LEVEL) return undefined;
  if (!Number.isFinite(due)) return undefined;
  return progress;
}

/** A new card is due at once. A card is due from its due midnight on, not after it. */
export function isDue(progress: CardProgress | undefined, now: number): boolean {
  const p = usable(progress);
  return p === undefined || p.due <= now;
}

/**
 * Next box after an answer. "again" drops to box 1 and is due today, so it
 * comes back in this session. "got-it" moves up one box, capped at 5.
 */
export function grade(progress: CardProgress | undefined, answer: Answer, now: number): CardProgress {
  const today = startOfDay(now);
  if (answer === "again") return { level: 1, due: today };
  const level = Math.min(MAX_LEVEL, (usable(progress)?.level ?? 0) + 1);
  return { level, due: addDays(today, INTERVAL_DAYS[level - 1]) };
}

/** The earliest due time after `now` among these cards, or null if none is later. */
export function nextDue(progresses: readonly (CardProgress | undefined)[], now: number): number | null {
  let next: number | null = null;
  for (const progress of progresses) {
    const p = usable(progress);
    if (p && p.due > now && (next === null || p.due < next)) next = p.due;
  }
  return next;
}

/** Whole calendar days from the local date of `ms`, so DST days count as one. */
function dayNumber(ms: number): number {
  const d = new Date(ms);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS;
}

/**
 * "today", "tomorrow", "in 5 days", or a short date past 30 days. A card
 * already overdue reads "today", since it is due now. An unusable `due`
 * gives an empty string, not "NaN undefined".
 */
export function formatDue(due: number, now: number): string {
  if (!Number.isFinite(due) || !Number.isFinite(now)) return "";
  const days = dayNumber(due) - dayNumber(now);
  if (days <= 0) return "today";
  if (days === 1) return "tomorrow";
  if (days <= 30) return `in ${days} days`;
  const d = new Date(due);
  const year = d.getFullYear() === new Date(now).getFullYear() ? "" : ` ${d.getFullYear()}`;
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${year}`;
}

/** The progress with one card graded. Returns a new map: `cards` is not edited. */
export function gradedCards(
  cards: Partial<Record<string, CardProgress>> | undefined,
  cardId: string,
  answer: Answer,
  now: number,
): Partial<Record<string, CardProgress>> {
  return { ...cards, [cardId]: grade(cards?.[cardId], answer, now) };
}

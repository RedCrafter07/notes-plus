import { t } from "#lib/i18n/index.svelte.ts";

/** A version's time, as the list shows it: "Today, 14:30", "Mon 30 Nov, 09:10" (the day words follow the language). */
export function versionTime(savedAt: number, now = new Date()): string {
  const saved = new Date(savedAt);
  const time = saved.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(now) - day(saved)) / 86_400_000);
  if (days === 0) return t("library.time.today", { time });
  if (days === 1) return t("library.time.yesterday", { time });
  const date = saved.toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(saved.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
  return `${date}, ${time}`;
}

import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { addDays, formatDue, grade, INTERVAL_DAYS, isDue, nextDue, startOfDay, type CardProgress } from "./leitner";

const HOUR = 3_600_000;

// The DST cases need a zone with the March and October changes, and a CI
// runner is usually UTC. Pin Berlin for this file and put the zone back after.
const savedTz = process.env.TZ;
beforeAll(() => {
  process.env.TZ = "Europe/Berlin";
});
afterAll(() => {
  if (savedTz === undefined) delete process.env.TZ;
  else process.env.TZ = savedTz;
});

/** Local time, months counted from 0 as in `new Date`. */
const at = (y: number, m: number, d: number, h = 0, min = 0, s = 0, ms = 0) =>
  new Date(y, m, d, h, min, s, ms).getTime();

describe("leitner", () => {
  test("the zone these tests run in has the March and October changes", () => {
    expect(at(2026, 2, 30) - at(2026, 2, 29)).toBe(23 * HOUR);
    expect(at(2026, 9, 26) - at(2026, 9, 25)).toBe(25 * HOUR);
  });

  test("boxes are reviewed after 1, 3, 7, 14 and 30 days", () => {
    expect(INTERVAL_DAYS).toEqual([1, 3, 7, 14, 30]);
  });

  describe("calendar days", () => {
    test("startOfDay is local midnight whatever the time", () => {
      expect(startOfDay(at(2026, 10, 30, 14, 35))).toBe(at(2026, 10, 30));
      expect(startOfDay(at(2026, 10, 30))).toBe(at(2026, 10, 30));
      expect(startOfDay(at(2026, 10, 30, 23, 59, 59))).toBe(at(2026, 10, 30));
    });

    test("addDays counts calendar days over month, year and leap-day ends", () => {
      expect(addDays(at(2026, 0, 31), 1)).toBe(at(2026, 1, 1));
      expect(addDays(at(2026, 11, 31), 1)).toBe(at(2027, 0, 1));
      expect(addDays(at(2028, 1, 28), 1)).toBe(at(2028, 1, 29));
      expect(addDays(at(2028, 1, 29), 1)).toBe(at(2028, 2, 1));
      expect(addDays(at(2026, 2, 1), -1)).toBe(at(2026, 1, 28));
    });

    test("addDays keeps local midnight across the spring change (29 March 2026)", () => {
      // Day of the change is 23 hours long: adding 24 h to midnight lands at 01:00.
      expect(addDays(at(2026, 2, 29), 1)).toBe(at(2026, 2, 30));
      expect(addDays(at(2026, 2, 28), 1)).toBe(at(2026, 2, 29));
      expect(addDays(at(2026, 2, 27), 3)).toBe(at(2026, 2, 30));
      expect(new Date(addDays(at(2026, 2, 29), 1)).getHours()).toBe(0);
    });

    test("addDays keeps local midnight across the autumn change (25 October 2026)", () => {
      // Day of the change is 25 hours long: 24 h after midnight is 23:00 the same day.
      expect(addDays(at(2026, 9, 25), 1)).toBe(at(2026, 9, 26));
      expect(addDays(at(2026, 9, 24), 2)).toBe(at(2026, 9, 26));
      expect(new Date(addDays(at(2026, 9, 25), 1)).getDate()).toBe(26);
    });
  });

  describe("isDue", () => {
    const now = at(2026, 4, 10, 12);

    test("a new card is due", () => {
      expect(isDue(undefined, now)).toBe(true);
    });

    test("a card is due at its due time and after", () => {
      expect(isDue({ level: 2, due: now }, now)).toBe(true);
      expect(isDue({ level: 2, due: now - 1 }, now)).toBe(true);
      expect(isDue({ level: 2, due: now - 5 * 86_400_000 }, now)).toBe(true);
    });

    test("a card is not due before its due time", () => {
      expect(isDue({ level: 2, due: now + 1 }, now)).toBe(false);
      expect(isDue({ level: 2, due: at(2026, 4, 11) }, now)).toBe(false);
    });

    test("due is local midnight: due at exactly 00:00 counts, the instant before does not", () => {
      const midnight = at(2026, 4, 11);
      expect(isDue({ level: 1, due: midnight }, midnight)).toBe(true);
      expect(isDue({ level: 1, due: midnight }, midnight - 1)).toBe(false);
    });

    test("a damaged record counts as a new card, so it is due", () => {
      const later = now + 100 * 86_400_000;
      expect(isDue({ level: 0, due: later }, now)).toBe(true);
      expect(isDue({ level: 6, due: later }, now)).toBe(true);
      expect(isDue({ level: 1.5, due: later }, now)).toBe(true);
      expect(isDue({ level: Number.NaN, due: later }, now)).toBe(true);
      expect(isDue({ level: 2, due: Number.NaN }, now)).toBe(true);
      expect(isDue({ level: 2, due: Number.POSITIVE_INFINITY }, now)).toBe(true);
    });
  });

  describe("grade", () => {
    const now = at(2026, 4, 10, 15, 30);

    test("a new card got right goes to box 1, due tomorrow at midnight", () => {
      expect(grade(undefined, "got-it", now)).toEqual({ level: 1, due: at(2026, 4, 11) });
    });

    test("a new card answered again is in box 1, due today so it comes back", () => {
      const next = grade(undefined, "again", now);
      expect(next).toEqual({ level: 1, due: at(2026, 4, 10) });
      expect(isDue(next, now)).toBe(true);
    });

    test("again after box 4 resets to box 1", () => {
      expect(grade({ level: 4, due: at(2026, 4, 20) }, "again", now)).toEqual({
        level: 1,
        due: at(2026, 4, 10),
      });
    });

    test("again after box 5 resets to box 1", () => {
      expect(grade({ level: 5, due: at(2026, 6, 9) }, "again", now).level).toBe(1);
    });

    test.each([
      [1, 2, 3],
      [2, 3, 7],
      [3, 4, 14],
      [4, 5, 30],
    ])("got-it from box %i moves to box %i, due %i days later", (from, to, days) => {
      const next = grade({ level: from, due: at(2026, 4, 1) }, "got-it", now);
      expect(next).toEqual({ level: to, due: addDays(at(2026, 4, 10), days) });
      expect(next.due).toBe(at(2026, 4, 10 + days));
    });

    test("got-it in box 5 stays in box 5 and is due in 30 days", () => {
      expect(grade({ level: 5, due: at(2026, 4, 1) }, "got-it", now)).toEqual({
        level: 5,
        due: at(2026, 5, 9),
      });
    });

    test("a late answer is due the next calendar day, not 24 hours on", () => {
      const lateNight = at(2026, 4, 10, 23, 59, 59);
      expect(grade(undefined, "got-it", lateNight).due).toBe(at(2026, 4, 11));
    });

    test("an interval that crosses the spring change counts calendar days", () => {
      // Box 2 from 27 March: 3 days, over the 29 March change, lands on midnight of 30 March.
      expect(grade({ level: 1, due: 0 }, "got-it", at(2026, 2, 27))).toEqual({
        level: 2,
        due: at(2026, 2, 30),
      });
    });

    test("an interval that crosses the autumn change counts calendar days", () => {
      expect(grade({ level: 1, due: 0 }, "got-it", at(2026, 9, 23))).toEqual({
        level: 2,
        due: at(2026, 9, 26),
      });
    });

    test("a damaged record is treated as a new card, not as its box", () => {
      expect(grade({ level: Number.NaN, due: 1 }, "got-it", now).level).toBe(1);
      expect(grade({ level: 0, due: 1 }, "got-it", now).level).toBe(1);
      expect(grade({ level: 9, due: 1 }, "got-it", now).level).toBe(1);
      // Valid box, NaN due: a damaged record, so it restarts at box 1.
      expect(grade({ level: 3, due: Number.NaN }, "got-it", now).level).toBe(1);
    });

    test("does not change the progress it is given", () => {
      const progress: CardProgress = { level: 2, due: at(2026, 4, 1) };
      grade(progress, "got-it", now);
      grade(progress, "again", now);
      expect(progress).toEqual({ level: 2, due: at(2026, 4, 1) });
    });
  });

  describe("nextDue", () => {
    const now = at(2026, 4, 10, 12);

    test("is null with no cards", () => {
      expect(nextDue([], now)).toBeNull();
    });

    test("is null when no card is due later than now", () => {
      expect(nextDue([undefined, { level: 1, due: now }, { level: 2, due: now - 5 }], now)).toBeNull();
    });

    test("is the earliest due time after now", () => {
      const soon = at(2026, 4, 11);
      expect(
        nextDue([{ level: 3, due: at(2026, 4, 17) }, undefined, { level: 1, due: soon }, { level: 1, due: now - 1 }], now),
      ).toBe(soon);
    });

    test("ignores damaged records", () => {
      const later = at(2026, 4, 20);
      expect(
        nextDue([{ level: 0, due: now + 1 }, { level: 2, due: Number.NaN }, { level: 3, due: later }], now),
      ).toBe(later);
    });
  });

  describe("formatDue", () => {
    const now = at(2026, 4, 10, 12);

    test("today for a card due today, and for one overdue", () => {
      expect(formatDue(startOfDay(now), now)).toBe("today");
      expect(formatDue(now, now)).toBe("today");
      expect(formatDue(at(2026, 4, 7), now)).toBe("today");
    });

    test("tomorrow for the next calendar day", () => {
      expect(formatDue(at(2026, 4, 11), at(2026, 4, 10, 22))).toBe("tomorrow");
    });

    test("in N days up to 30", () => {
      expect(formatDue(addDays(startOfDay(now), 2), now)).toBe("in 2 days");
      expect(formatDue(addDays(startOfDay(now), 5), now)).toBe("in 5 days");
      expect(formatDue(addDays(startOfDay(now), 30), now)).toBe("in 30 days");
    });

    test("counts calendar days across the spring change, not 24 hour periods", () => {
      // Two calendar days, but only 35 hours pass on the clock.
      expect(formatDue(at(2026, 2, 30), at(2026, 2, 28, 12))).toBe("in 2 days");
    });

    test("counts calendar days across the autumn change", () => {
      expect(formatDue(at(2026, 9, 26), at(2026, 9, 24, 23))).toBe("in 2 days");
    });

    test("a short date past 30 days, no year in the current year", () => {
      expect(formatDue(addDays(startOfDay(now), 31), now)).toBe("10 Jun");
    });

    test("a short date with the year when it is not this year", () => {
      const december = at(2026, 11, 20);
      expect(formatDue(addDays(startOfDay(december), 60), december)).toBe("18 Feb 2027");
    });

    test("an empty string for a due or now that is not a time", () => {
      expect(formatDue(Number.NaN, now)).toBe("");
      expect(formatDue(Number.POSITIVE_INFINITY, now)).toBe("");
      expect(formatDue(now, Number.NaN)).toBe("");
    });
  });
});

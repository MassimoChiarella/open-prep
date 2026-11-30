import { describe, expect, it } from "vitest";

import { localDateKey, shiftLocalDateKey } from "@/features/progress/localCalendar";
import { createProgressSummary } from "@/features/progress/progressAggregation";
import { completedSession } from "@/tests/fixtures/completedSession";

describe("local calendar year boundaries", () => {
  it.each(["-000001", "0000", "0001", "0099", "0100", "0999", "1000", "2026", "+010000"])(
    "keeps consecutive days and personal streaks in year %s", (year) => {
      const firstDate = `${year}-11-01T12:00:00.000Z`;
      const secondDate = `${year}-11-02T12:00:00.000Z`;
      expect(localDateKey(firstDate, "UTC")).toBe(`${year}-11-01`);
      expect(shiftLocalDateKey(`${year}-11-01`, 1)).toBe(`${year}-11-02`);
      expect(shiftLocalDateKey(`${year}-11-02`, -1)).toBe(`${year}-11-01`);

      const sessions = [firstDate, secondDate].map((date, index) => {
        const { session, questions } = completedSession(`calendar-${index}`, date);
        return { ...session, questions, updatedAt: session.endedAt! };
      });
      const summary = createProgressSummary({ sessions, now: secondDate, timeZone: "UTC" });
      expect(summary.dashboard.currentStreakDays).toBe(2);
      expect(summary.personalBests?.filter((best) => best.metric === "streak").map((best) => best.value)).toEqual([2]);
    }
  );

  it.each([
    ["-000001-12-31", "0000-01-01"], ["0000-12-31", "0001-01-01"],
    ["0099-12-31", "0100-01-01"], ["0999-12-31", "1000-01-01"],
    ["9999-12-31", "+010000-01-01"]
  ])("keeps a streak across %s to %s regardless of input order", (first, second) => {
    expect(shiftLocalDateKey(first, 1)).toBe(second);
    expect(shiftLocalDateKey(second, -1)).toBe(first);
    const sessions = [second, first].map((date, index) => {
      const { session, questions } = completedSession(`transition-${index}`, `${date}T12:00:00.000Z`);
      return { ...session, questions, updatedAt: session.endedAt! };
    });
    const summary = createProgressSummary({ sessions, now: `${second}T12:00:00.000Z`, timeZone: "UTC" });
    expect(summary.dashboard.currentStreakDays).toBe(2);
    expect(summary.personalBests?.find((best) => best.metric === "streak")?.value).toBe(2);
  });

  it("preserves local-day timezone boundaries and rejects invalid keys", () => {
    expect(localDateKey("2026-11-02T01:00:00Z", "America/Toronto")).toBe("2026-11-01");
    expect(localDateKey("invalid", "UTC")).toBeUndefined();
    expect(localDateKey("2026-11-02", "invalid/zone")).toBeUndefined();
    for (const key of ["2026-02-30", "2026-13-01", "999-01-01", "-000000-01-01"]) {
      expect(shiftLocalDateKey(key, 1)).toBeUndefined();
    }
    expect(shiftLocalDateKey("+275760-09-13", 1)).toBeUndefined();
  });
});

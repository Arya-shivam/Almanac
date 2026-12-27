import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import {
  buildChecklistSnapshot,
  DEFAULT_DAILY_ITEMS,
  defaultDailyChecklistStore,
  isoWeekKeyFromDayKey,
  monthKeyFromDayKey,
  quarterKeyFromDayKey,
} from "./daily-checklist";

describe("daily-checklist", () => {
  it("seeds the deduplicated 5 daily blocks (7.5 hrs), 5 weekly targets, and 3 monthly/quarterly milestones", () => {
    const store = defaultDailyChecklistStore("2026-12-28");
    const snap = buildChecklistSnapshot(store, "2026-12-28");

    expect(snap.sprintDay).toBe(1);
    expect(snap.sprintDays).toBe(90);
    expect(snap.masteryDay).toBe(1);
    expect(snap.masteryDays).toBe(365);
    expect(snap.totalDailyCount).toBe(5);
    expect(snap.totalHours).toBe(7.5);
    expect(snap.completedHours).toBe(0);
    expect(snap.dailyItems.map((i) => `${i.targetLabel} ${i.title}`)).toEqual([
      "2 hrs LeetCode / DSA",
      "2 hrs System Design (HLD + LLD) & Internals",
      "2 hrs Go + Backend Project building",
      "1 hr Job applications & outreach",
      "30m Engineering blog",
    ]);
    expect(snap.weeklyItems.map((w) => `${w.targetCount} ${w.title}`)).toEqual([
      "3 OA practices",
      "2 Mock interviews",
      "1 Go source code deep dive",
      "1 Write about what you learn",
      "1 Sunday progress review",
    ]);
    expect(snap.milestoneItems.map((m) => `${m.cadence}:${m.title}`)).toEqual([
      "monthly:Ship & deploy 1 backend project",
      "monthly:Open-source contribution",
      "quarterly:Distributed systems project",
    ]);
    expect(snap.history7d).toHaveLength(7);
  });

  it("computes consecutive streaks, sprint/mastery day, weekly rollover, and monthly/quarterly milestones", () => {
    const allIds = DEFAULT_DAILY_ITEMS.map((i) => i.id);
    const store = defaultDailyChecklistStore("2026-12-25");
    store.dailyLogs = {
      "2026-12-25": allIds,
      "2026-12-26": allIds,
      "2026-12-27": allIds,
    };
    const prevWeek = isoWeekKeyFromDayKey("2026-12-27"); // Sunday
    const nextWeek = isoWeekKeyFromDayKey("2026-12-28"); // Monday
    expect(prevWeek).not.toBe(nextWeek);
    store.weeklyLogs = {
      [prevWeek]: { "oa-practices": 3, "mock-interviews": 2 },
      [nextWeek]: { "oa-practices": 1 },
    };
    const monthKey = monthKeyFromDayKey("2026-12-28");
    const quarterKey = quarterKeyFromDayKey("2026-12-28");
    expect(monthKey).toBe("2026-12");
    expect(quarterKey).toBe("2026-Q4");
    store.milestoneLogs = {
      [monthKey]: { "monthly-backend-project": 1 },
      [quarterKey]: { "quarterly-dist-sys": 1 },
    };

    const morning = buildChecklistSnapshot(store, "2026-12-28");
    expect(morning.sprintDay).toBe(4);
    expect(morning.masteryDay).toBe(4);
    expect(morning.streakDays).toBe(3);
    expect(morning.completedDailyCount).toBe(0);
    expect(morning.weeklyItems.find((w) => w.id === "oa-practices")?.count).toBe(1);
    expect(morning.weeklyItems.find((w) => w.id === "mock-interviews")?.count).toBe(0);
    expect(morning.milestoneItems.find((m) => m.id === "monthly-backend-project")?.count).toBe(1);
    expect(morning.milestoneItems.find((m) => m.id === "quarterly-dist-sys")?.count).toBe(1);

    // Once today's 5 items are checked off, streak increments to 4 and dailyLogs exposes all 4 days for Calendar
    store.dailyLogs["2026-12-28"] = allIds;
    const evening = buildChecklistSnapshot(store, "2026-12-28");
    expect(evening.streakDays).toBe(4);
    expect(evening.completedHours).toBe(7.5);
    expect(Object.keys(evening.dailyLogs)).toHaveLength(4);
    expect(evening.history7d.at(-1)?.complete).toBe(true);
  });
});
